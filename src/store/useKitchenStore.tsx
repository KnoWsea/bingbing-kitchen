import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DISHES } from '../data/menu';
import { DEFAULT_DISH_RECIPES } from '../data/recipes';
import {
  loadKitchenAuthConfig,
  loadKitchenAuthSession,
  loginKitchenAccount,
  parseKitchenAuthInput,
  registerKitchenAccount,
  saveKitchenAuthConfig,
  saveKitchenAuthSession,
  verifyAndResolveKitchenAuth,
} from '../engine/accountAuthService';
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
  DishRecipe,
  KitchenAuthConfig,
  KitchenAuthSession,
  KitchenCloudState,
  KitchenOrder,
  OrderDishSnapshot,
  OrderReviewPhoto,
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
  dinerName: '',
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
  authConfig: KitchenAuthConfig | null;
  authSession: KitchenAuthSession | null;
  activateAuthByInput: (raw: string) => Promise<KitchenAuthConfig>;
  loginAccount: (username: string, password: string, overrideTokenInput?: string) => Promise<void>;
  registerAccount: (username: string, password: string, overrideTokenInput?: string) => Promise<void>;
  logoutAccount: () => void;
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
    mealTimestamp?: number;
    flavorTags: string[];
    note: string;
  }) => Promise<{ ok: boolean; error?: string; order?: KitchenOrder; results: PushResult[] }>;
  editOrder: (
    orderId: string,
    patch: {
      mealTime: string;
      mealTimestamp?: number;
      items: OrderDishSnapshot[];
      flavorTags: string[];
      note: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  cancelOrder: (orderId: string) => Promise<{ ok: boolean; error?: string }>;
  submitOrderReview: (
    orderId: string,
    params: {
      rating: 1 | 2 | 3 | 4 | 5;
      comment: string;
      reviewerName: string;
      photos: Array<{ dataUrl: string }>;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  toggleSoldOut: (dishId: string) => Promise<void>;
  addCustomDish: (dish: {
    name: string;
    category: DishCategory;
    desc: string;
    spicy: 0 | 1 | 2;
    cover?: string;
    recipe?: DishRecipe;
  }) => Promise<void>;
  updateCustomDishCover: (dishId: string, cover: string) => Promise<void>;
  saveDishRecipe: (dishId: string, recipe: DishRecipe | null) => Promise<void>;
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
  const [authConfig, setAuthConfig] = useState<KitchenAuthConfig | null>(() => loadKitchenAuthConfig());
  const authCfgRef = useRef<KitchenAuthConfig | null>(authConfig);
  authCfgRef.current = authConfig;
  const [authSession, setAuthSession] = useState<KitchenAuthSession | null>(() => loadKitchenAuthSession());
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

  // 自动识别 #setup=BBK1:... / ?setup=BBK1:... 邀请激活链接（零手动配置绑定云订单与微信推送）
  useEffect(() => {
    const invite = extractInviteFromLocation();
    if (!invite) return;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isIOS =
      /iPhone|iPad|iPod/i.test(ua) ||
      (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isHarmonyBrowser = /OpenHarmony|ArkWeb|HarmonyOS/i.test(ua) && !/Android/i.test(ua);
    const isStandalone =
      (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      Boolean(typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone);

    const existing = readJson<CloudSyncConfig | null>(LS_KEYS.SYNC_CFG, null);
    let newlyActivated = false;

    if (invite.sync?.token) {
      const incomingRepo = invite.sync.repo || DEFAULT_ORDER_REPO;
      const incomingToken = cleanToken(invite.sync.token);
      if (existing?.token !== incomingToken || existing?.repo !== incomingRepo) {
        const cfg = { repo: incomingRepo, token: incomingToken };
        setSyncConfig(cfg);
        writeJson(LS_KEYS.SYNC_CFG, cfg);
        newlyActivated = true;
      }
    }

    if (invite.dinerName && newlyActivated && !localStorage.getItem(LS_KEYS.PREFS)) {
      setPrefs((prev) => {
        const next = { ...prev, dinerName: invite.dinerName! };
        writeJson(LS_KEYS.PREFS, next);
        return next;
      });
    }

    // iOS Safari 与纯血鸿蒙华为浏览器非独立态保留地址栏 #setup=...，确保「添加到桌面」自带家庭免填配置
    if (!((isIOS || isHarmonyBrowser) && !isStandalone)) {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch {
        // ignore
      }
    }

    if (newlyActivated) {
      showToast('已自动激活云同步与微信通知！');
    }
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
          channel: '云端同步 & 微信通知',
          ok: true,
          detail: '已同步云端，将自动发送微信通知给饼饼',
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

  const dishes = useMemo(() => {
    const overrides = cloudState.customRecipes ?? {};
    return [...DEFAULT_DISHES, ...(cloudState.customDishes ?? [])].map((d) => ({
      ...d,
      recipe: overrides[d.id] ?? d.recipe ?? DEFAULT_DISH_RECIPES[d.id],
    }));
  }, [cloudState.customDishes, cloudState.customRecipes]);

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
    async (params: {
      dinerName: string;
      mealTime: string;
      mealTimestamp?: number;
      flavorTags: string[];
      note: string;
    }) => {
      const cleanName = params.dinerName.trim();
      if (!cleanName) {
        const error = '请先填写点菜人名字再下单！';
        showToast(error);
        return { ok: false, error, results: [] };
      }
      if (!syncConfig?.token) {
        const error = '下单失败：未同步云仓库，请先前往「设置」获取并填入 Token（或粘贴邀请链接激活）同步云仓库后再下单。';
        showToast('请先获取 Token 同步云仓库后再下单');
        return { ok: false, error, results: [] };
      }

      const dishMap = new Map(dishes.map((d) => [d.id, d]));
      const now = Date.now();
      const order: KitchenOrder = {
        id: `ord-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now,
        updatedAt: now,
        dinerName: cleanName,
        mealTime: params.mealTime.trim() || '今晚吃',
        mealTimestamp: params.mealTimestamp,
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

      // 必须成功同步到 GitHub 云订单仓才算下单成功，否则保留购物车不落脏单
      const cloudRes = await pushStateToCloud(
        nextState,
        `order: ${order.dinerName} 点了 ${order.items.length} 道菜`
      );

      if (!cloudRes.ok) {
        const error = `下单失败：云仓库同步未成功（${cloudRes.detail}），请先获取有效 Token 并完成云仓库同步后重试。`;
        showToast('下单失败：请先同步云仓库');
        return { ok: false, error, results: [cloudRes] };
      }

      clearCart();
      updatePrefs({ dinerName: order.dinerName });
      return { ok: true, order, results: [cloudRes] };
    },
    [syncConfig, dishes, cart, clearCart, updatePrefs, pushStateToCloud, showToast]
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
        mealTimestamp?: number;
        items: OrderDishSnapshot[];
        flavorTags: string[];
        note: string;
      }
    ) => {
      if (!syncConfig?.token) {
        const error = '修改失败：未同步云仓库，请先前往「设置」获取 Token 同步云仓库。';
        showToast('请先获取 Token 同步云仓库后再修改订单');
        return { ok: false, error };
      }
      const target = (cloudStateRef.current.orders ?? []).find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled' || patch.items.length === 0) {
        return { ok: false, error: '当前订单不可修改' };
      }
      const now = Date.now();
      const updatedOrder: KitchenOrder = {
        ...target,
        mealTime: patch.mealTime.trim() || target.mealTime,
        mealTimestamp: patch.mealTimestamp ?? target.mealTimestamp,
        items: patch.items,
        flavorTags: patch.flavorTags,
        note: patch.note.trim(),
        editedAt: now,
        editedBy: prefs.dinerName?.trim() || target.dinerName || '家人',
        updatedAt: now,
      };
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: (cloudStateRef.current.orders ?? []).map((o) =>
          o.id === orderId ? updatedOrder : o
        ),
      };

      const cloudRes = await pushStateToCloud(
        nextState,
        `order-edit: ${updatedOrder.editedBy} 修改了点单`
      );

      if (!cloudRes.ok) {
        const error = `修改失败：云仓库同步未成功（${cloudRes.detail}），请检查 Token 与云同步后重试。`;
        showToast('修改失败：请先同步云仓库');
        return { ok: false, error };
      }

      setEditingOrderId(null);
      const restored = savedCartBeforeEditRef.current ?? [];
      savedCartBeforeEditRef.current = null;
      setCart(restored);
      writeJson(LS_KEYS.CART, restored);
      showToast('订单已修改并同步，已触发微信通知！');
      return { ok: true };
    },
    [syncConfig, prefs.dinerName, pushStateToCloud, showToast]
  );

  const cancelOrder = useCallback(
    async (orderId: string) => {
      if (!syncConfig?.token) {
        const error = '取消失败：未同步云仓库，请先前往「设置」获取 Token 同步云仓库。';
        showToast('请先获取 Token 同步云仓库后再取消订单');
        return { ok: false, error };
      }
      const target = (cloudStateRef.current.orders ?? []).find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled') return { ok: false, error: '当前订单不可取消' };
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

      const cloudRes = await pushStateToCloud(
        nextState,
        `order-cancel: ${cancelledOrder.dinerName} 取消了点单`
      );

      if (cloudRes.ok) {
        showToast('订单已取消并同步，已触发微信通知！');
        return { ok: true };
      }
      const error = `取消失败：云仓库同步未成功（${cloudRes.detail}）`;
      showToast(error);
      return { ok: false, error };
    },
    [syncConfig, pushStateToCloud, showToast]
  );

  const submitOrderReview = useCallback(
    async (
      orderId: string,
      params: {
        rating: 1 | 2 | 3 | 4 | 5;
        comment: string;
        reviewerName: string;
        photos: Array<{ dataUrl: string }>;
      }
    ) => {
      if (!syncConfig?.token) {
        const error = '评价失败：未同步云仓库，请先前往「设置」获取 Token 同步云仓库。';
        showToast('请先获取 Token 同步云仓库后再评价');
        return { ok: false, error };
      }
      const target = (cloudStateRef.current.orders ?? []).find((o) => o.id === orderId);
      if (!target || target.status === 'cancelled') {
        return { ok: false, error: '该订单不可评价' };
      }
      const cleanComment = params.comment.trim();
      if (!cleanComment && params.photos.length === 0) {
        return { ok: false, error: '请写点评价内容或上传至少 1 张实拍图～' };
      }

      const now = Date.now();
      const savedPhotos: OrderReviewPhoto[] = params.photos.map((p) => ({
        dataUrl: p.dataUrl,
      }));

      const reviewer = params.reviewerName.trim() || prefs.dinerName?.trim() || target.dinerName || '食客';
      const reviewedOrder: KitchenOrder = {
        ...target,
        status: 'done',
        completedAt: target.completedAt ?? now,
        updatedAt: now,
        review: {
          rating: params.rating,
          comment: cleanComment,
          reviewerName: reviewer,
          createdAt: now,
          photos: savedPhotos,
        },
      };

      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        orders: (cloudStateRef.current.orders ?? []).map((o) =>
          o.id === orderId ? reviewedOrder : o
        ),
      };

      // 单次提交同步云订单仓（无需逐张额外请求 GitHub Contents API，速度提升 3–5 倍）
      const cloudRes = await pushStateToCloud(
        nextState,
        `order-review: ${reviewer} 评价了点单 (${params.rating}星)`
      );

      if (!cloudRes.ok) {
        const error = `评价同步失败（${cloudRes.detail}），请检查网络或 Token 后重试。`;
        showToast('评价同步失败，请稍后重试');
        return { ok: false, error };
      }

      showToast('评价已提交并自动完成订单，已触发微信通知！');
      return { ok: true };
    },
    [syncConfig, prefs.dinerName, pushStateToCloud, showToast]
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
    async (dish: {
      name: string;
      category: DishCategory;
      desc: string;
      spicy: 0 | 1 | 2;
      cover?: string;
      recipe?: DishRecipe;
    }) => {
      const now = Date.now();
      // 根据分类借用一张同分类温暖手绘封面作为默认封面，若用户上传了实拍封面则优先使用上传封面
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
        cover: dish.cover?.trim() || fallbackByCat[dish.category],
        desc: dish.desc.trim() || '饼饼大厨私房新品，现点现做',
        tags: ['新品'],
        spicy: dish.spicy,
        isCustom: true,
        ...(dish.recipe ? { recipe: dish.recipe } : {}),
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

  const saveDishRecipe = useCallback(
    async (dishId: string, recipe: DishRecipe | null) => {
      const now = Date.now();
      const nextRecipes: Record<string, DishRecipe> = { ...(cloudStateRef.current.customRecipes ?? {}) };
      if (recipe) {
        nextRecipes[dishId] = recipe;
      } else {
        delete nextRecipes[dishId];
      }
      const nextCustomDishes = (cloudStateRef.current.customDishes ?? []).map((d) =>
        d.id === dishId
          ? recipe
            ? { ...d, recipe }
            : { ...d, recipe: undefined }
          : d
      );
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        customDishes: nextCustomDishes,
        customRecipes: nextRecipes,
      };
      persistState(nextState);
      await pushStateToCloud(nextState, `menu: update recipe ${dishId}`);
      showToast(recipe ? '私房做法已保存并同步' : '已恢复默认做法');
    },
    [persistState, pushStateToCloud, showToast]
  );

  const updateCustomDishCover = useCallback(
    async (dishId: string, cover: string) => {
      const target = (cloudStateRef.current.customDishes ?? []).find((d) => d.id === dishId);
      if (!target) return;
      const now = Date.now();
      const nextState: KitchenCloudState = {
        ...cloudStateRef.current,
        updatedAt: now,
        customDishes: (cloudStateRef.current.customDishes ?? []).map((d) =>
          d.id === dishId ? { ...d, cover } : d
        ),
      };
      persistState(nextState);
      await pushStateToCloud(nextState, `menu: update cover ${target.name}`);
      showToast(`已更新「${target.name}」封面`);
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

  // 若老设备原本已绑定过小厨房云订单 Token，首次升级门禁时自动复用并校验，免家人重新找 Token
  useEffect(() => {
    if (authConfig || !syncConfig?.token) return;
    let alive = true;
    void verifyAndResolveKitchenAuth({
      token: syncConfig.token,
      orderRepoHint: syncConfig.repo,
    })
      .then((resolved) => {
        if (!alive) return;
        saveKitchenAuthConfig(resolved.authConfig);
        authCfgRef.current = resolved.authConfig;
        setAuthConfig(resolved.authConfig);
      })
      .catch(() => {
        // 原 Token 无效时由门禁页引导重新输入
      });
    return () => {
      alive = false;
    };
  }, [authConfig, syncConfig]);

  const activateAuthByInput = useCallback(
    async (raw: string): Promise<KitchenAuthConfig> => {
      const parsed = parseKitchenAuthInput(raw);
      if (!parsed) {
        throw new Error('未能识别邀请链接或 Token，请粘贴 BBK1/LDD1/JYC1 链接或 GitHub Token');
      }
      const { authConfig: resolvedAuth, orderSyncConfig } = await verifyAndResolveKitchenAuth(parsed);
      saveKitchenAuthConfig(resolvedAuth);
      authCfgRef.current = resolvedAuth;
      setAuthConfig(resolvedAuth);

      if (orderSyncConfig) {
        setSyncConfig(orderSyncConfig);
        writeJson(LS_KEYS.SYNC_CFG, orderSyncConfig);
        try {
          const { state: remote } = await fetchKitchenCloudState(orderSyncConfig);
          const merged = mergeCloudStates(cloudStateRef.current, remote);
          persistState(merged);
          setLastSyncedAt(Date.now());
        } catch {
          // ignore initial sync failure
        }
      }
      return resolvedAuth;
    },
    [persistState]
  );

  const loginAccount = useCallback(
    async (username: string, password: string, overrideTokenInput?: string) => {
      const cfg = overrideTokenInput
        ? await activateAuthByInput(overrideTokenInput)
        : authCfgRef.current;
      if (!cfg) {
        throw new Error('请先粘贴家庭 Token 或邀请链接激活');
      }
      const session = await loginKitchenAccount(cfg, username, password);
      saveKitchenAuthSession(session);
      setAuthSession(session);
      setPrefs((prev) => {
        if (prev.dinerName?.trim()) return prev;
        const next = { ...prev, dinerName: session.username };
        writeJson(LS_KEYS.PREFS, next);
        return next;
      });
      showToast(`欢迎回来，${session.username}！`);
    },
    [activateAuthByInput, showToast]
  );

  const registerAccount = useCallback(
    async (username: string, password: string, overrideTokenInput?: string) => {
      const cfg = overrideTokenInput
        ? await activateAuthByInput(overrideTokenInput)
        : authCfgRef.current;
      if (!cfg) {
        throw new Error('请先粘贴家庭 Token 或邀请链接激活');
      }
      const session = await registerKitchenAccount(cfg, username, password);
      saveKitchenAuthSession(session);
      setAuthSession(session);
      setPrefs((prev) => {
        if (prev.dinerName?.trim()) return prev;
        const next = { ...prev, dinerName: session.username };
        writeJson(LS_KEYS.PREFS, next);
        return next;
      });
      showToast(`账号「${session.username}」注册成功，欢迎进入饼饼小厨房！`);
    },
    [activateAuthByInput, showToast]
  );

  const logoutAccount = useCallback(() => {
    saveKitchenAuthSession(null);
    setAuthSession(null);
    showToast('已退出登录');
  }, [showToast]);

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
        authConfig,
        authSession,
        activateAuthByInput,
        loginAccount,
        registerAccount,
        logoutAccount,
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
        submitOrderReview,
        updateOrderStatus,
        toggleSoldOut,
        addCustomDish,
        updateCustomDishCover,
        saveDishRecipe,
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
