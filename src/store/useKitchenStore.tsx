import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DISHES } from '../data/menu';
import {
  decodeKitchenInviteCode,
  extractInviteFromLocation,
} from '../engine/notifyService';
import {
  applyKitchenUpdate,
  checkKitchenUpdateSilent,
  KITCHEN_APP_VERSION,
  readClipboardTextSafe,
  type KitchenDownloadProgress,
  type KitchenVersionManifest,
} from '../engine/otaService';
import {
  cleanToken,
  DEFAULT_ORDER_REPO,
  fetchKitchenCloudState,
  mergeCloudStates,
  pushKitchenCloudState,
  verifyKitchenRepoAccess,
} from '../engine/syncService';
import type {
  AppPreferences,
  CartItem,
  CloudSyncConfig,
  Dish,
  DishCategory,
  KitchenCloudState,
  KitchenOrder,
  OrderDishSnapshot,
  OrderStatus,
  PushResult,
} from '../types';

const LS_KEYS = {
  CLOUD_STATE: 'bbk_cloud_state_v1',
  CART: 'bbk_cart_v1',
  SYNC_CFG: 'bbk_sync_cfg_v1',
  PREFS: 'bbk_prefs_v1',
};

const EMPTY_STATE: KitchenCloudState = {
  version: 1,
  updatedAt: 0,
  orders: [],
  soldOutIds: [],
  customDishes: [],
};

const DEFAULT_PREFS: AppPreferences = {
  role: 'diner',
  dinerName: '老丢丢',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore quota
  }
}

interface KitchenContextValue {
  dishes: Dish[];
  soldOutSet: Set<string>;
  orders: KitchenOrder[];
  cart: CartItem[];
  cartCount: number;
  prefs: AppPreferences;
  syncConfig: CloudSyncConfig | null;
  syncing: boolean;
  lastSyncedAt: number | null;
  toastMessage: string;
  showToast: (msg: string) => void;
  updatePrefs: (patch: Partial<AppPreferences>) => void;
  addToCart: (dishId: string, delta?: number) => void;
  setCartItems: (items: CartItem[]) => void;
  clearCart: () => void;
  editingOrder: KitchenOrder | null;
  startEditingOrder: (order: KitchenOrder) => void;
  cancelEditingOrder: () => void;
  submitOrder: (params: {
    dinerName: string;
    mealTime: string;
    flavorTags: string[];
    note: string;
  }) => Promise<{ order: KitchenOrder; results: PushResult[] }>;
  editOrder: (
    orderId: string,
    patch: {
      mealTime: string;
      items: OrderDishSnapshot[];
      flavorTags: string[];
      note: string;
    }
  ) => Promise<void>;
  cancelOrder: (orderId: string) => Promise<void>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  toggleSoldOut: (dishId: string) => Promise<void>;
  addCustomDish: (dish: { name: string; category: DishCategory; desc: string; spicy: 0 | 1 | 2 }) => Promise<void>;
  removeCustomDish: (dishId: string) => Promise<void>;
  saveSyncConfig: (cfg: CloudSyncConfig | null) => Promise<void>;
  syncNow: (manual?: boolean) => Promise<void>;
  reorderFromOrder: (order: KitchenOrder) => void;
  availableUpdate: KitchenVersionManifest | null;
  showUpdateBanner: boolean;
  checkingUpdate: boolean;
  updatingApp: boolean;
  updateProgress: KitchenDownloadProgress | null;
  checkForUpdate: (manual?: boolean) => Promise<void>;
  applyUpdateNow: () => Promise<void>;
  dismissUpdateBanner: () => void;
}

const KitchenContext = createContext<KitchenContextValue | null>(null);

export const KitchenProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cloudState, setCloudState] = useState<KitchenCloudState>(() =>
    readJson<KitchenCloudState>(LS_KEYS.CLOUD_STATE, EMPTY_STATE)
  );
  const [cart, setCart] = useState<CartItem[]>(() => readJson<CartItem[]>(LS_KEYS.CART, []));
  const [prefs, setPrefs] = useState<AppPreferences>(() =>
    readJson<AppPreferences>(LS_KEYS.PREFS, DEFAULT_PREFS)
  );
  const [syncConfig, setSyncConfig] = useState<CloudSyncConfig | null>(() =>
    readJson<CloudSyncConfig | null>(LS_KEYS.SYNC_CFG, null)
  );
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [toastMessage, setToastMessage] = useState('');
  const [availableUpdate, setAvailableUpdate] = useState<KitchenVersionManifest | null>(null);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<KitchenDownloadProgress | null>(null);

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const savedCartBeforeEditRef = useRef<CartItem[] | null>(null);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  const dismissedUpdateVerRef = useRef<string>('');
  const lastUpdateCheckRef = useRef<number>(0);
  const checkingUpdateRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);
  const cloudStateRef = useRef(cloudState);
  cloudStateRef.current = cloudState;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(''), 2800);
  }, []);

  // 自动识别 #setup=BBK1:... 邀请激活链接（零手动配置绑定云订单与微信推送）
  useEffect(() => {
    const invite = extractInviteFromLocation();
    if (!invite) return;
    if (invite.sync?.token) {
      const cfg = { repo: invite.sync.repo || DEFAULT_ORDER_REPO, token: cleanToken(invite.sync.token) };
      setSyncConfig(cfg);
      writeJson(LS_KEYS.SYNC_CFG, cfg);
    }
    if (invite.dinerName) {
      setPrefs((prev) => {
        const next = { ...prev, dinerName: invite.dinerName! };
        writeJson(LS_KEYS.PREFS, next);
        return next;
      });
    }
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore
    }
    showToast('已自动激活云同步与 Hermes 微信通知！');
  }, [showToast]);

  // 首次在未配置状态打开（如刚从带配置的下载页装完 APK）：优先通过原生剪贴板静默读取 BBK1:... 自动激活
  useEffect(() => {
    if (syncConfig?.token) return;
    let cancelled = false;
    const tryClipboard = async () => {
      try {
        const txt = await readClipboardTextSafe();
        if (cancelled || !txt) return;
        if (!txt.includes('BBK1:') && !txt.includes('setup=')) return;
        const raw = txt.trim();
        const code = raw.includes('setup=') ? decodeURIComponent(raw.split('setup=')[1].split('&')[0]) : raw;
        const payload = decodeKitchenInviteCode(code);
        if (!payload?.sync?.token) return;
        const cfg = { repo: payload.sync.repo || DEFAULT_ORDER_REPO, token: cleanToken(payload.sync.token) };
        setSyncConfig(cfg);
        writeJson(LS_KEYS.SYNC_CFG, cfg);
        if (payload.dinerName) {
          setPrefs((prev) => {
            const next = { ...prev, dinerName: payload.dinerName! };
            writeJson(LS_KEYS.PREFS, next);
            return next;
          });
        }
        showToast('已自动识别家庭配置，免填 Token 激活成功！');
      } catch {
        // ignore permission denied on silent read
      }
    };
    const t0 = window.setTimeout(() => {
      void tryClipboard();
    }, 450);
    const onResumeTry = () => {
      if (!syncConfig?.token && document.visibilityState !== 'hidden') {
        window.setTimeout(() => void tryClipboard(), 250);
      }
    };
    window.addEventListener('focus', onResumeTry);
    window.addEventListener('bbk-app-resume', onResumeTry);
    document.addEventListener('visibilitychange', onResumeTry);
    return () => {
      cancelled = true;
      window.clearTimeout(t0);
      window.removeEventListener('focus', onResumeTry);
      window.removeEventListener('bbk-app-resume', onResumeTry);
      document.removeEventListener('visibilitychange', onResumeTry);
    };
  }, [syncConfig, showToast]);

  const persistState = useCallback((next: KitchenCloudState) => {
    setCloudState(next);
    cloudStateRef.current = next;
    writeJson(LS_KEYS.CLOUD_STATE, next);
  }, []);

  const syncNow = useCallback(
    async (manual = false) => {
      if (!syncConfig?.token) {
        if (manual) showToast('请先在「设置」绑定 GitHub 云订单仓');
        return;
      }
      setSyncing(true);
      try {
        const { state: remote } = await fetchKitchenCloudState(syncConfig);
        const merged = mergeCloudStates(cloudStateRef.current, remote);
        persistState(merged);
        setLastSyncedAt(Date.now());
        if (manual) showToast('云端订单与菜单已同步');
      } catch (err) {
        if (manual) showToast(err instanceof Error ? err.message : '同步失败');
      } finally {
        setSyncing(false);
      }
    },
    [syncConfig, persistState, showToast]
  );

  // 打开页面与每 45 秒自动同步云端接单状态
  useEffect(() => {
    if (!syncConfig?.token) return;
    void syncNow(false);
    const timer = window.setInterval(() => {
      void syncNow(false);
    }, 45_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void syncNow(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [syncConfig, syncNow]);

  const pushStateToCloud = useCallback(
    async (nextState: KitchenCloudState, commitMsg: string): Promise<PushResult> => {
      if (!syncConfig?.token) {
        return { channel: '云端订单仓', ok: false, detail: '未绑定 GitHub 云订单仓（仅本地保存）' };
      }
      setSyncing(true);
      try {
        const merged = await pushKitchenCloudState(syncConfig, nextState, commitMsg);
        persistState(merged);
        setLastSyncedAt(Date.now());
        return {
          channel: '云端订单 + Hermes 桥接',
          ok: true,
          detail: '已同步云端（电脑开着 Hermes 将自动发微信）',
        };
      } catch (err) {
        return {
          channel: '云端订单仓',
          ok: false,
          detail: err instanceof Error ? err.message : '上传失败',
        };
      } finally {
        setSyncing(false);
      }
    },
    [syncConfig, persistState]
  );

  const dishes = useMemo(
    () => [...DEFAULT_DISHES, ...(cloudState.customDishes ?? [])],
    [cloudState.customDishes]
  );

  const soldOutSet = useMemo(() => new Set(cloudState.soldOutIds ?? []), [cloudState.soldOutIds]);

  const cartCount = useMemo(() => cart.reduce((sum, x) => sum + x.qty, 0), [cart]);

  const updatePrefs = useCallback((patch: Partial<AppPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writeJson(LS_KEYS.PREFS, next);
      return next;
    });
  }, []);

  const addToCart = useCallback((dishId: string, delta = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.dishId === dishId);
      let next: CartItem[];
      if (idx === -1) {
        next = delta > 0 ? [...prev, { dishId, qty: delta }] : prev;
      } else {
        const newQty = prev[idx].qty + delta;
        if (newQty <= 0) {
          next = prev.filter((x) => x.dishId !== dishId);
        } else {
          next = prev.map((x, i) => (i === idx ? { ...x, qty: newQty } : x));
        }
      }
      writeJson(LS_KEYS.CART, next);
      return next;
    });
  }, []);

  const setCartItems = useCallback((items: CartItem[]) => {
    setCart(items);
    writeJson(LS_KEYS.CART, items);
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    writeJson(LS_KEYS.CART, []);
  }, []);

  const submitOrder = useCallback(
    async (params: { dinerName: string; mealTime: string; flavorTags: string[]; note: string }) => {
      const dishMap = new Map(dishes.map((d) => [d.id, d]));
      const now = Date.now();
      const order: KitchenOrder = {
        id: `ord-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now,
        updatedAt: now,
        dinerName: params.dinerName.trim() || '老丢丢',
        mealTime: params.mealTime.trim() || '今晚吃',
        items: cart
          .map((ci) => {
            const d = dishMap.get(ci.dishId);
            if (!d) return null;
            return {
              dishId: d.id,
              name: d.name,
              category: d.category,
              cover: d.cover,
              qty: ci.qty,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x)),
        flavorTags: params.flavorTags,
        note: params.note.trim(),
        status: 'pending',
      };

      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: [order, ...(cloudStateRef.current.orders ?? [])].slice(0, 120),
      };
      persistState(nextState);
      clearCart();
      updatePrefs({ dinerName: order.dinerName });

      // 同步云订单仓，由本机 Hermes 微信桥接自动发送微信通知
      const cloudRes = await pushStateToCloud(
        nextState,
        `order: ${order.dinerName} 点了 ${order.items.length} 道菜`
      );

      return { order, results: [cloudRes] };
    },
    [dishes, cart, persistState, clearCart, updatePrefs, pushStateToCloud]
  );

  const checkForUpdate = useCallback(
    async (manual = false) => {
      if (checkingUpdateRef.current) return;
      checkingUpdateRef.current = true;
      setCheckingUpdate(true);
      try {
        const res = await checkKitchenUpdateSilent();
        lastUpdateCheckRef.current = Date.now();
        if (res.hasUpdate && res.manifest) {
          setAvailableUpdate(res.manifest);
          if (manual || dismissedUpdateVerRef.current !== res.remoteVersion) {
            setShowUpdateBanner(true);
          }
          if (manual) {
            showToast(`发现新版本 v${res.remoteVersion}，点顶部弹窗一键更新`);
          }
        } else if (manual) {
          showToast(
            res.manifest
              ? `当前已是最新版本 v${KITCHEN_APP_VERSION}`
              : '暂未连上更新源，请检查网络后重试'
          );
        }
      } finally {
        checkingUpdateRef.current = false;
        setCheckingUpdate(false);
      }
    },
    [showToast]
  );

  const applyUpdateNow = useCallback(async () => {
    if (!availableUpdate || updatingApp) return;
    setUpdatingApp(true);
    setUpdateProgress(null);
    try {
      const res = await applyKitchenUpdate(availableUpdate, (p) => setUpdateProgress(p));
      showToast(res.message);
      if (res.updated) {
        window.setTimeout(() => window.location.reload(), 900);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失败，请稍后重试');
    } finally {
      setUpdatingApp(false);
    }
  }, [availableUpdate, updatingApp, showToast]);

  const dismissUpdateBanner = useCallback(() => {
    if (availableUpdate) {
      dismissedUpdateVerRef.current = availableUpdate.bundleVersion || availableUpdate.appVersion;
    }
    setShowUpdateBanner(false);
  }, [availableUpdate]);

  // 对齐「老丢丢背诵」：启动 1.2 秒检查 + 每 60 秒后台轮询 + 切回前台立即检查（仅 5 秒防抖）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForUpdate(false);
    }, 1200);
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void checkForUpdate(false);
      }
    }, 60_000);
    const onForeground = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastUpdateCheckRef.current > 5_000) {
        void checkForUpdate(false);
      }
    };
    document.addEventListener('visibilitychange', onForeground);
    document.addEventListener('resume', onForeground);
    window.addEventListener('focus', onForeground);
    window.addEventListener('bbk-app-resume', onForeground);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onForeground);
      document.removeEventListener('resume', onForeground);
      window.removeEventListener('focus', onForeground);
      window.removeEventListener('bbk-app-resume', onForeground);
    };
  }, [checkForUpdate]);

  const editingOrder = useMemo(
    () => (editingOrderId ? (cloudState.orders ?? []).find((o) => o.id === editingOrderId) ?? null : null),
    [editingOrderId, cloudState.orders]
  );

  const startEditingOrder = useCallback((order: KitchenOrder) => {
    if (!editingOrderId) {
      savedCartBeforeEditRef.current = cartRef.current;
    }
    const nextCart: CartItem[] = order.items.map((i) => ({ dishId: i.dishId, qty: i.qty }));
    setCart(nextCart);
    writeJson(LS_KEYS.CART, nextCart);
    setEditingOrderId(order.id);
    showToast(`正在编辑「${order.dinerName}的点单」，直接加减菜即可`);
  }, [editingOrderId, showToast]);

  const cancelEditingOrder = useCallback(() => {
    setEditingOrderId(null);
    const restored = savedCartBeforeEditRef.current ?? [];
    savedCartBeforeEditRef.current = null;
    setCart(restored);
    writeJson(LS_KEYS.CART, restored);
    showToast('已退出订单编辑');
  }, [showToast]);

  const editOrder = useCallback(
    async (
      orderId: string,
      patch: {
        mealTime: string;
        items: OrderDishSnapshot[];
        flavorTags: string[];
        note: string;
      }
    ) => {
      const target = (cloudStateRef.current.orders ?? []).find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled' || patch.items.length === 0) return;
      const now = Date.now();
      const updatedOrder: KitchenOrder = {
        ...target,
        mealTime: patch.mealTime.trim() || target.mealTime,
        items: patch.items,
        flavorTags: patch.flavorTags,
        note: patch.note.trim(),
        editedAt: now,
        editedBy: prefs.dinerName?.trim() || '家人',
        updatedAt: now,
      };
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: (cloudStateRef.current.orders ?? []).map((o) =>
          o.id === orderId ? updatedOrder : o
        ),
      };
      persistState(nextState);
      setEditingOrderId(null);
      const restored = savedCartBeforeEditRef.current ?? [];
      savedCartBeforeEditRef.current = null;
      setCart(restored);
      writeJson(LS_KEYS.CART, restored);

      const cloudRes = await pushStateToCloud(
        nextState,
        `order-edit: ${updatedOrder.editedBy} 修改了点单`
      );

      if (cloudRes.ok) {
        showToast('订单已修改并同步，Hermes 将通知饼饼！');
      } else {
        showToast('订单已在本地修改（未连接云同步）');
      }
    },
    [prefs.dinerName, persistState, pushStateToCloud, showToast]
  );

  const cancelOrder = useCallback(
    async (orderId: string) => {
      const target = (cloudStateRef.current.orders ?? []).find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled') return;
      const now = Date.now();
      const cancelledOrder: KitchenOrder = {
        ...target,
        status: 'cancelled',
        cancelledAt: now,
        updatedAt: now,
      };
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: (cloudStateRef.current.orders ?? []).map((o) =>
          o.id === orderId ? cancelledOrder : o
        ),
      };
      persistState(nextState);

      const cloudRes = await pushStateToCloud(
        nextState,
        `order-cancel: ${cancelledOrder.dinerName} 取消了点单`
      );

      if (cloudRes.ok) {
        showToast('订单已取消并同步，Hermes 将通知饼饼！');
      } else {
        showToast('订单已在本地取消（未连接云同步）');
      }
    },
    [persistState, pushStateToCloud, showToast]
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus) => {
      const now = Date.now();
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: (cloudStateRef.current.orders ?? []).map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: now } : o
        ),
      };
      persistState(nextState);
      const res = await pushStateToCloud(nextState, `order-status: ${orderId} -> ${status}`);
      showToast(res.ok ? '订单状态已更新并同步云端' : '状态已在本地更新');
    },
    [persistState, pushStateToCloud, showToast]
  );

  const toggleSoldOut = useCallback(
    async (dishId: string) => {
      const now = Date.now();
      const cur = new Set(cloudStateRef.current.soldOutIds ?? []);
      if (cur.has(dishId)) cur.delete(dishId);
      else cur.add(dishId);
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        soldOutIds: Array.from(cur),
      };
      persistState(nextState);
      await pushStateToCloud(nextState, `menu: toggle sold-out ${dishId}`);
    },
    [persistState, pushStateToCloud]
  );

  const addCustomDish = useCallback(
    async (dish: { name: string; category: DishCategory; desc: string; spicy: 0 | 1 | 2 }) => {
      const now = Date.now();
      // 根据分类借用一张同分类温暖手绘封面作为默认封面，保证视觉始终统一美观
      const fallbackByCat: Record<DishCategory, string> = {
        大荤: './dishes/d04.webp',
        小荤: './dishes/d13.webp',
        素: './dishes/d36.webp',
        汤: './dishes/d47.webp',
      };
      const newDish: Dish = {
        id: `custom-${now.toString(36)}`,
        name: dish.name.trim(),
        category: dish.category,
        cover: fallbackByCat[dish.category],
        desc: dish.desc.trim() || '饼饼大厨私房新品，现点现做',
        tags: ['新品'],
        spicy: dish.spicy,
        isCustom: true,
      };
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        customDishes: [...(cloudStateRef.current.customDishes ?? []), newDish],
      };
      persistState(nextState);
      await pushStateToCloud(nextState, `menu: add custom dish ${newDish.name}`);
      showToast(`已上架新品「${newDish.name}」`);
    },
    [persistState, pushStateToCloud, showToast]
  );

  const removeCustomDish = useCallback(
    async (dishId: string) => {
      const now = Date.now();
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        customDishes: (cloudStateRef.current.customDishes ?? []).filter((d) => d.id !== dishId),
      };
      persistState(nextState);
      await pushStateToCloud(nextState, `menu: remove custom dish ${dishId}`);
      showToast('已删除自定义菜品');
    },
    [persistState, pushStateToCloud, showToast]
  );

  const saveSyncConfig = useCallback(
    async (cfg: CloudSyncConfig | null) => {
      if (!cfg) {
        setSyncConfig(null);
        writeJson(LS_KEYS.SYNC_CFG, null);
        showToast('已解绑云订单仓库');
        return;
      }
      const verifiedRepo = await verifyKitchenRepoAccess(cfg);
      const next = { repo: verifiedRepo, token: cleanToken(cfg.token) };
      setSyncConfig(next);
      writeJson(LS_KEYS.SYNC_CFG, next);
      const { state: remote } = await fetchKitchenCloudState(next);
      const merged = mergeCloudStates(cloudStateRef.current, remote);
      persistState(merged);
      setLastSyncedAt(Date.now());
      showToast(`已连接云订单仓 ${verifiedRepo}`);
    },
    [persistState, showToast]
  );

  const reorderFromOrder = useCallback(
    (order: KitchenOrder) => {
      const next: CartItem[] = order.items
        .filter((i) => !soldOutSet.has(i.dishId))
        .map((i) => ({ dishId: i.dishId, qty: i.qty }));
      setCartItems(next);
      showToast(`已将 ${next.length} 道菜加入菜篮`);
    },
    [soldOutSet, setCartItems, showToast]
  );

  return (
    <KitchenContext.Provider
      value={{
        dishes,
        soldOutSet,
        orders: cloudState.orders ?? [],
        cart,
        cartCount,
        prefs,
        syncConfig,
        syncing,
        lastSyncedAt,
        toastMessage,
        showToast,
        updatePrefs,
        addToCart,
        setCartItems,
        clearCart,
        editingOrder,
        startEditingOrder,
        cancelEditingOrder,
        submitOrder,
        editOrder,
        cancelOrder,
        updateOrderStatus,
        toggleSoldOut,
        addCustomDish,
        removeCustomDish,
        saveSyncConfig,
        syncNow,
        reorderFromOrder,
        availableUpdate,
        showUpdateBanner,
        checkingUpdate,
        updatingApp,
        updateProgress,
        checkForUpdate,
        applyUpdateNow,
        dismissUpdateBanner,
      }}
    >
      {children}
    </KitchenContext.Provider>
  );
};

export function useKitchen(): KitchenContextValue {
  const ctx = useContext(KitchenContext);
  if (!ctx) throw new Error('useKitchen must be used inside KitchenProvider');
  return ctx;
}
