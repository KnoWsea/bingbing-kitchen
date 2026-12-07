import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  Dices,
  Flame,
  KeyRound,
  Lightbulb,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Save,
  Search,
  Send,
  ShoppingBasket,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { DISH_CATEGORIES, FLAVOR_TAGS } from '../data/menu';
import { PetMascot } from '../components/PetMascot';
import { buildOrderWechatText } from '../engine/notifyService';
import {
  addDaysIso,
  computeMealTimestamp,
  formatCalendarMealTime,
  getDefaultMealSlot,
  MEAL_PERIODS,
  parseMealTimeToSlot,
  type MealPeriod,
} from '../engine/orderUtils';
import { useKitchen } from '../store/useKitchenStore';
import type { Dish, DishCategory, DishRecipe, KitchenOrder, OrderDishSnapshot, PushResult } from '../types';

interface MenuPageProps {
  onGoOrders: () => void;
  onGoSettings: () => void;
}

type CategoryFilter = '全部' | DishCategory;

interface RandomComboPreset {
  key: string;
  label: string;
  sub: string;
  recipe: Partial<Record<DishCategory, number>>;
}

const COMBO_PRESETS: RandomComboPreset[] = [
  { key: 'duo', label: '二人简餐', sub: '1大荤 + 1小荤 + 1素', recipe: { 大荤: 1, 小荤: 1, 素: 1 } },
  { key: 'feast', label: '丰盛大餐', sub: '1大荤 + 2小荤 + 1素 + 1汤', recipe: { 大荤: 1, 小荤: 2, 素: 1, 汤: 1 } },
  { key: 'light', label: '清淡暖胃', sub: '1小荤 + 2素 + 1汤', recipe: { 小荤: 1, 素: 2, 汤: 1 } },
  { key: 'quick', label: '快手两菜', sub: '1小荤 + 1素', recipe: { 小荤: 1, 素: 1 } },
];

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const MenuPage: React.FC<MenuPageProps> = ({ onGoOrders, onGoSettings }) => {
  const {
    dishes,
    soldOutSet,
    cart,
    cartCount,
    prefs,
    syncConfig,
    editingOrder,
    cancelEditingOrder,
    addToCart,
    setCartItems,
    clearCart,
    submitOrder,
    editOrder,
    saveDishRecipe,
    showToast,
  } = useKitchen();

  const [selectedCat, setSelectedCat] = useState<CategoryFilter>('全部');
  const [query, setQuery] = useState('');
  const [detailDishId, setDetailDishId] = useState<string | null>(null);
  const [editingRecipe, setEditingRecipe] = useState(false);
  const [recipePrepDraft, setRecipePrepDraft] = useState('');
  const [recipeDiffDraft, setRecipeDiffDraft] = useState('');
  const [recipeIngDraft, setRecipeIngDraft] = useState('');
  const [recipeStepsDraft, setRecipeStepsDraft] = useState('');
  const [recipeTipDraft, setRecipeTipDraft] = useState('');
  const [savingRecipe, setSavingRecipe] = useState(false);
  const menuListTopRef = useRef<HTMLDivElement | null>(null);
  const dinerInputRef = useRef<HTMLInputElement | null>(null);

  // 今天吃啥随机配菜弹窗
  const [showRandomModal, setShowRandomModal] = useState(false);
  const [activeComboKey, setActiveComboKey] = useState<string>('duo');
  const [pickedCombo, setPickedCombo] = useState<Dish[]>([]);

  // 下单结算抽屉（支持日历选日期 + 餐次，点菜人默认空白且下单必填）
  const [showCheckout, setShowCheckout] = useState(false);
  const [dinerName, setDinerName] = useState(prefs.dinerName || '');
  const [dinerNameError, setDinerNameError] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [mealDate, setMealDate] = useState<string>(() => getDefaultMealSlot().date);
  const [mealPeriod, setMealPeriod] = useState<MealPeriod>(() => getDefaultMealSlot().period);
  const [selectedFlavors, setSelectedFlavors] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const formattedMealTime = useMemo(
    () => formatCalendarMealTime(mealDate, mealPeriod),
    [mealDate, mealPeriod]
  );

  // 同步设置里保存的点菜人名字（若未填则保持空白）
  useEffect(() => {
    if (!editingOrder) {
      setDinerName(prefs.dinerName || '');
    }
  }, [prefs.dinerName, editingOrder]);

  // 进入订单编辑模式时，自动回填原订单的点菜人、日历日期、餐次、口味与留言
  useEffect(() => {
    if (!editingOrder) return;
    const slot = parseMealTimeToSlot(editingOrder.mealTime, editingOrder.createdAt);
    setDinerName(editingOrder.dinerName || prefs.dinerName || '');
    setMealDate(slot.date);
    setMealPeriod(slot.period);
    setSelectedFlavors([...editingOrder.flavorTags]);
    setNote(editingOrder.note || '');
    setDinerNameError('');
    setCheckoutError('');
  }, [editingOrder, prefs.dinerName]);

  // 下单成功回执弹窗
  const [receipt, setReceipt] = useState<{ order: KitchenOrder; results: PushResult[] } | null>(null);

  const qtyMap = useMemo(() => {
    const m = new Map<string, number>();
    cart.forEach((c) => m.set(c.dishId, c.qty));
    return m;
  }, [cart]);

  const dishById = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes]);
  const detailDish = detailDishId ? dishById.get(detailDishId) ?? null : null;

  const openDishDetail = (dish: Dish) => {
    setDetailDishId(dish.id);
    setEditingRecipe(false);
  };

  const closeDishDetail = () => {
    setDetailDishId(null);
    setEditingRecipe(false);
  };

  const startEditRecipe = (dish: Dish) => {
    const r = dish.recipe;
    setRecipePrepDraft(r?.prepTime || '');
    setRecipeDiffDraft(r?.difficulty || '');
    setRecipeIngDraft((r?.ingredients || []).join('\n'));
    setRecipeStepsDraft((r?.steps || []).join('\n'));
    setRecipeTipDraft(r?.tip || '');
    setEditingRecipe(true);
  };

  const handleSaveRecipe = async () => {
    if (!detailDish) return;
    const ingredients = recipeIngDraft
      .split(/[\n、，,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const steps = recipeStepsDraft
      .split('\n')
      .map((s) => s.replace(/^\d+[.、)）]\s*/, '').trim())
      .filter(Boolean);
    if (ingredients.length === 0 && steps.length === 0) {
      showToast('请至少填写食材或制作步骤');
      return;
    }
    const nextRecipe: DishRecipe = {
      ...(recipePrepDraft.trim() ? { prepTime: recipePrepDraft.trim() } : {}),
      ...(recipeDiffDraft.trim() ? { difficulty: recipeDiffDraft.trim() } : {}),
      ingredients,
      steps,
      ...(recipeTipDraft.trim() ? { tip: recipeTipDraft.trim() } : {}),
    };
    setSavingRecipe(true);
    try {
      await saveDishRecipe(detailDish.id, nextRecipe);
      setEditingRecipe(false);
    } finally {
      setSavingRecipe(false);
    }
  };

  const categoryCounts = useMemo(() => {
    const m: Record<string, number> = { 全部: dishes.length };
    for (const c of DISH_CATEGORIES) {
      m[c] = dishes.filter((d) => d.category === c).length;
    }
    return m;
  }, [dishes]);

  const cartCountsByCategory = useMemo(() => {
    const m: Record<string, number> = { 全部: 0 };
    for (const item of cart) {
      const dish = dishById.get(item.dishId);
      if (!dish) continue;
      m['全部'] = (m['全部'] ?? 0) + item.qty;
      m[dish.category] = (m[dish.category] ?? 0) + item.qty;
    }
    return m;
  }, [cart, dishById]);

  const handleSelectCategory = (cat: CategoryFilter) => {
    setSelectedCat(cat);
    if (menuListTopRef.current) {
      const rect = menuListTopRef.current.getBoundingClientRect();
      if (rect.top < 0) {
        menuListTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const filteredDishes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dishes.filter((d) => {
      if (selectedCat !== '全部' && d.category !== selectedCat) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.desc.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [dishes, selectedCat, query]);

  const rollCombo = (comboKey: string) => {
    setActiveComboKey(comboKey);
    const preset = COMBO_PRESETS.find((c) => c.key === comboKey) ?? COMBO_PRESETS[0];
    const available = dishes.filter((d) => !soldOutSet.has(d.id));
    const result: Dish[] = [];
    for (const [cat, count] of Object.entries(preset.recipe) as Array<[DishCategory, number]>) {
      const pool = available
        .filter((d) => d.category === cat)
        .sort(() => Math.random() - 0.5);
      result.push(...pool.slice(0, count));
    }
    setPickedCombo(result);
  };

  const openRandomPicker = () => {
    rollCombo(activeComboKey);
    setShowRandomModal(true);
  };

  const applyComboToCart = () => {
    if (pickedCombo.length === 0) return;
    setCartItems(pickedCombo.map((d) => ({ dishId: d.id, qty: 1 })));
    setShowRandomModal(false);
    showToast(`已将 ${pickedCombo.length} 道搭配加入菜篮！`);
  };

  const toggleFlavor = (tag: string) => {
    setSelectedFlavors((prev) =>
      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
    );
  };

  const handleConfirmOrder = async () => {
    if (cart.length === 0 || submitting) return;
    setDinerNameError('');
    setCheckoutError('');

    if (!editingOrder && !dinerName.trim()) {
      setDinerNameError('请先填写点菜人名字再下单！');
      showToast('请先填写点菜人名字再下单！');
      dinerInputRef.current?.focus();
      return;
    }

    if (!syncConfig?.token) {
      const msg = '未同步云仓库，无法下单！请先前往「设置」获取并填入 Token 同步云仓库（或粘贴家庭邀请链接激活）。';
      setCheckoutError(msg);
      showToast('请先获取 Token 同步云仓库后再下单');
      return;
    }

    const mealTimestamp = computeMealTimestamp(mealDate, mealPeriod);
    setSubmitting(true);
    try {
      if (editingOrder) {
        const items: OrderDishSnapshot[] = cart
          .map((ci) => {
            const d = dishById.get(ci.dishId);
            if (!d) return null;
            return {
              dishId: d.id,
              name: d.name,
              category: d.category,
              cover: d.cover,
              qty: ci.qty,
            };
          })
          .filter((x): x is OrderDishSnapshot => Boolean(x));
        const editRes = await editOrder(editingOrder.id, {
          mealTime: formattedMealTime,
          mealTimestamp,
          items,
          flavorTags: selectedFlavors,
          note,
        });
        if (!editRes.ok) {
          setCheckoutError(editRes.error || '修改失败：请先获取 Token 同步云仓库');
          return;
        }
        setShowCheckout(false);
        setNote('');
        setSelectedFlavors([]);
        onGoOrders();
        return;
      }
      const res = await submitOrder({
        dinerName: dinerName.trim(),
        mealTime: formattedMealTime,
        mealTimestamp,
        flavorTags: selectedFlavors,
        note,
      });
      if (!res.ok || !res.order) {
        setCheckoutError(res.error || '下单失败：云仓库同步未成功，请先获取 Token 同步云仓库');
        return;
      }
      setShowCheckout(false);
      setNote('');
      setSelectedFlavors([]);
      setReceipt({ order: res.order, results: res.results });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyTicket = async (order: KitchenOrder) => {
    const ok = await copyToClipboard(buildOrderWechatText(order));
    showToast(ok ? '已复制点菜单，直接粘进微信发给饼饼吧！' : '复制失败，请手动长按复制');
  };

  const cartSummaryNames = useMemo(
    () =>
      cart
        .map((c) => {
          const d = dishById.get(c.dishId);
          return d ? (c.qty > 1 ? `${d.name}×${c.qty}` : d.name) : '';
        })
        .filter(Boolean)
        .join('、'),
    [cart, dishById]
  );

  return (
    <div className="mx-auto max-w-md md:max-w-4xl lg:max-w-5xl pb-40 md:pb-24">
      {/* 暖阳红白格子餐布招牌头 */}
      <header className="gingham-strip border-b border-[var(--border-soft)] px-4 md:px-6 pt-4 pb-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-12 w-[66px] items-center justify-center rounded-2xl border-2 border-white bg-[#FFFDF8]/95 px-1 shadow-sm shrink-0">
              <PetMascot variant="duo" className="h-9 w-[54px]" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <h1 className="text-[19px] sm:text-xl font-extrabold text-[#3D261C] tracking-tight leading-tight whitespace-nowrap">
                饼饼小厨房
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] border border-[#B5E8CE] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#2E9E6B]" />
                营业中
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={openRandomPicker}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl bg-[#FFF5E4] border-1.5 border-[#F4C886] px-3 py-2 text-xs font-extrabold text-[#B5650D] shadow-xs cursor-pointer active:scale-95 whitespace-nowrap"
          >
            <Dices className="h-4 w-4 shrink-0" />
            <span>今天吃啥</span>
          </button>
        </div>

        {/* 完整展示副标题，窄屏或大字体也不截断 */}
        <p className="text-xs font-bold text-[#7D6354] leading-snug">
          {dishes.length} 道私房菜 · 搞搞帮厨 &amp; 九月试吃
        </p>

        {/* 搜索框 */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7F6E]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜菜名或口味，如 牛肉、虾仁、下饭"
            className="w-full rounded-2xl border border-[var(--border-soft)] bg-white/95 py-2.5 pl-10 pr-9 text-sm font-medium text-[#3D261C] placeholder:text-[#B09887] outline-none focus:border-[var(--primary)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#9A7F6E] cursor-pointer"
              aria-label="清空搜索"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* 编辑已有订单顶部提示条：直接在完整菜单加减菜 */}
      {editingOrder && (
        <div className="mx-3 md:mx-6 mt-3 rounded-2xl bg-[#FFF5E4] border-1.5 border-[#F4C886] px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Pencil className="h-4 w-4 text-[#B5650D] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#3D261C] truncate">
                正在修改「{editingOrder.dinerName}的点单」
              </div>
              <div className="text-[10px] font-bold text-[#9A6842] truncate">
                {cartCount === 0
                  ? '至少选 1 道菜，或点右侧退出编辑'
                  : `${formattedMealTime} · 直接点菜加减后点下方保存`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelEditingOrder();
              onGoOrders();
            }}
            className="shrink-0 rounded-xl bg-white border border-[#EED3A7] px-2.5 py-1.5 text-[11px] font-extrabold text-[#7D6354] cursor-pointer active:scale-95"
          >
            退出编辑
          </button>
        </div>
      )}

      {/* 左侧悬浮分类侧边栏 + 右侧菜品流（点单外卖风格） */}
      <div
        ref={menuListTopRef}
        className="flex items-start gap-2.5 md:gap-4 pr-3 md:px-6 pt-3 md:pt-4"
      >
        <aside
          aria-label="菜品分类侧边栏"
          className="sticky top-3 z-20 w-[76px] sm:w-[88px] md:w-[112px] shrink-0 rounded-r-2xl md:rounded-2xl bg-[#FFF6EB] border border-l-0 md:border-l border-[#EFE0CF] py-1.5 shadow-[0_4px_14px_rgba(122,74,42,0.06)] space-y-1"
        >
          {(['全部', ...DISH_CATEGORIES] as CategoryFilter[]).map((cat) => {
            const active = selectedCat === cat;
            const pickedInCat = cat === '全部' ? 0 : cartCountsByCategory[cat] ?? 0;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectCategory(cat)}
                className={`relative w-full px-2 md:px-3 py-2.5 text-left transition-all cursor-pointer rounded-r-xl md:rounded-xl flex flex-col items-center md:items-start justify-center gap-0.5 ${
                  active
                    ? 'bg-white text-[#D9534F] shadow-[0_2px_8px_rgba(122,74,42,0.08)]'
                    : 'text-[#7D6354] hover:bg-white/60'
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-r-full bg-[#D9534F]" />
                )}
                <span className={`text-xs md:text-[13px] leading-tight ${active ? 'font-black' : 'font-bold'}`}>
                  {cat}
                </span>
                <span
                  className={`text-[10px] tabular-nums font-bold ${
                    active ? 'text-[#E38B86]' : 'text-[#A78D7C]'
                  }`}
                >
                  {categoryCounts[cat] ?? 0}道
                </span>
                {pickedInCat > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D9534F] px-1 text-[9px] font-black text-white tabular-nums shadow-xs">
                    {pickedInCat}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* 右侧菜品区 */}
        <section className="min-w-0 flex-1 space-y-2.5">
          {/* 当前分类状态条 */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-extrabold text-[#3D261C] truncate">
                {selectedCat === '全部' ? '全部私房菜' : selectedCat}
              </span>
              <span className="rounded-full bg-[#FFF2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#9A6842] tabular-nums shrink-0">
                {filteredDishes.length} 道
              </span>
            </div>
            {selectedCat !== '全部' && query.trim() && (
              <button
                type="button"
                onClick={() => setSelectedCat('全部')}
                className="shrink-0 text-[11px] font-extrabold text-[#D9534F] cursor-pointer"
              >
                搜全部分类 →
              </button>
            )}
          </div>

          {filteredDishes.length === 0 ? (
            <div className="bistro-card p-6 md:p-8 text-center space-y-2.5">
              <PetMascot variant="loaf" className="mx-auto h-24 w-24" />
              <div className="text-sm font-extrabold text-[#3D261C]">九月揣起小手找了一圈，没发现这道菜</div>
              <p className="text-xs font-semibold text-[#8C705F]">
                {selectedCat !== '全部'
                  ? '可以点左侧「全部」看看其他分类，或在「后厨」里加新菜哦'
                  : '可以在「后厨」里让搞搞把想吃的新菜加进菜单哦'}
              </p>
              {selectedCat !== '全部' && (
                <button
                  type="button"
                  onClick={() => setSelectedCat('全部')}
                  className="bistro-btn-soft px-4 py-2 text-xs font-extrabold text-[#3D261C]"
                >
                  查看全部分类
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 md:gap-3.5">
              {filteredDishes.map((dish) => {
                const qty = qtyMap.get(dish.id) ?? 0;
                const isSoldOut = soldOutSet.has(dish.id);
                return (
                  <article
                    key={dish.id}
                    onClick={() => openDishDetail(dish)}
                    className={`bistro-card p-2.5 sm:p-3 flex gap-2.5 sm:gap-3 transition-all cursor-pointer hover:border-[#E2C2A8] ${
                      isSoldOut ? 'opacity-60' : ''
                    } ${qty > 0 ? 'ring-2 ring-[var(--primary)]/35 border-[var(--primary)]/60' : ''}`}
                  >
                    {/* 手绘 1:1 封面 */}
                    <div className="relative h-20 w-20 sm:h-24 sm:w-24 md:h-26 md:w-26 shrink-0 overflow-hidden rounded-2xl bg-[#FFF3E4] border border-[#F3E2D0]">
                      <img
                        src={dish.cover}
                        alt={dish.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                      {selectedCat === '全部' && (
                        <span className="absolute left-1 top-1 rounded-md bg-[#3D261C]/75 backdrop-blur-xs px-1.5 py-0.5 text-[9px] font-bold text-[#FFF9F1]">
                          {dish.category}
                        </span>
                      )}
                      {isSoldOut && (
                        <div className="absolute inset-0 bg-[#3D261C]/55 flex items-center justify-center">
                          <span className="rounded-lg bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#3D261C]">
                            暂缺食材
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 菜品信息 + 加减器 */}
                    <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                      <div className="space-y-0.5 sm:space-y-1">
                        <div className="flex items-center gap-1">
                          <h2 className="text-[14px] sm:text-[15px] font-extrabold text-[#3D261C] truncate">
                            {dish.name}
                          </h2>
                          {dish.spicy ? (
                            <span className="inline-flex items-center text-[#D9534F] shrink-0" title="带辣度">
                              <Flame className="h-3.5 w-3.5 fill-[#D9534F]/20" />
                              {dish.spicy === 2 && <Flame className="h-3.5 w-3.5 -ml-1 fill-[#D9534F]/30" />}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] sm:text-xs font-medium text-[#7D6354] line-clamp-2 leading-snug sm:leading-relaxed">
                          {dish.desc}
                        </p>
                      </div>

                      <div className="flex items-end justify-between gap-1.5 pt-1">
                        <div className="flex flex-wrap gap-1 min-w-0">
                          {dish.tags.slice(0, 2).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-[#FFF5E4] px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-[#B5650D]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        {!isSoldOut && (
                          <div
                            className="flex items-center gap-1 sm:gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {qty > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => addToCart(dish.id, -1)}
                                  className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-lg sm:rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] text-[#3D261C] cursor-pointer active:scale-90"
                                  aria-label={`减少 ${dish.name}`}
                                >
                                  <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                                </button>
                                <span className="w-3.5 sm:w-4 text-center text-xs font-extrabold text-[#3D261C] tabular-nums">
                                  {qty}
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => addToCart(dish.id, 1)}
                              className="flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-lg sm:rounded-xl bg-[var(--primary)] text-white shadow-xs cursor-pointer active:scale-90"
                              aria-label={`添加 ${dish.name}`}
                            >
                              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.8} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 底部悬浮菜篮条 */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-[76px] md:bottom-6 md:left-56 lg:left-64 z-30 px-4 pointer-events-none">
          <div className="mx-auto max-w-md md:max-w-xl pointer-events-auto rounded-full bg-[#3D261C] text-[#FFF9F1] pl-3.5 pr-2 py-2 shadow-[0_12px_30px_rgba(61,38,28,0.28)] flex items-center justify-between gap-3 animate-pop-up">
            <button
              type="button"
              onClick={() => setShowCheckout(true)}
              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
            >
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D9534F] text-white">
                <ShoppingBasket className="h-5 w-5" />
                <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#F3A738] px-1 text-[11px] font-black text-[#3D261C] tabular-nums">
                  {cartCount}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#FFF9F1]">
                  {editingOrder ? '修改中 · ' : ''}已选 {cart.length} 道菜（{cartCount} 份）
                </div>
                <div className="text-[11px] text-[#E6CEBE] truncate">{cartSummaryNames}</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setShowCheckout(true)}
              className="shrink-0 rounded-full bg-[#D9534F] hover:bg-[#C43E3A] px-4 py-2.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
            >
              {editingOrder ? '确认修改' : '选好了'}
            </button>
          </div>
        </div>
      )}

      {/* 菜品详情与私房做法弹窗 */}
      {detailDish && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={closeDishDetail}
        >
          <div
            className="w-full max-w-md max-h-[90vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-[#FFF9F1] overflow-hidden shadow-2xl animate-pop-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 顶部菜品封面 */}
            <div className="relative h-48 sm:h-56 w-full shrink-0 bg-[#FFF3E4]">
              <img
                src={detailDish.cover}
                alt={detailDish.name}
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#3D261C]/45 to-transparent" />
              <button
                type="button"
                onClick={closeDishDetail}
                className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#3D261C]/65 text-white cursor-pointer"
                aria-label="关闭详情"
              >
                <X className="h-5 w-5" />
              </button>
              <span className="absolute left-3.5 top-3.5 rounded-full bg-[#3D261C]/75 px-3 py-1 text-xs font-extrabold text-[#FFF9F1]">
                {detailDish.category}
              </span>
            </div>

            {/* 可滚动详情与私房做法内容区 */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xl font-extrabold text-[#3D261C]">{detailDish.name}</h3>
                    {detailDish.spicy ? (
                      <span className="inline-flex items-center text-[#D9534F]" title="带辣度">
                        <Flame className="h-4 w-4 fill-[#D9534F]/20" />
                        {detailDish.spicy === 2 && <Flame className="h-4 w-4 -ml-1 fill-[#D9534F]/30" />}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    {detailDish.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-lg bg-[#FFF5E4] border border-[#F5DFBA] px-2 py-0.5 text-[11px] font-bold text-[#B5650D]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <p className="text-sm font-medium text-[#7D6354] leading-relaxed">
                  {detailDish.desc}
                </p>
              </div>

              {/* 私房做法卡片 */}
              <div className="rounded-2xl bg-white border border-[var(--border-soft)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <ChefHat className="h-4 w-4 text-[#D9534F] shrink-0" />
                    <span className="text-sm font-extrabold text-[#3D261C]">私房做法</span>
                    {!editingRecipe && detailDish.recipe?.prepTime && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF5E4] px-2 py-0.5 text-[10px] font-extrabold text-[#B5650D]">
                        <Clock className="h-2.5 w-2.5" />
                        {detailDish.recipe.prepTime}
                      </span>
                    )}
                    {!editingRecipe && detailDish.recipe?.difficulty && (
                      <span className="rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
                        {detailDish.recipe.difficulty}
                      </span>
                    )}
                  </div>

                  {!editingRecipe && (
                    <button
                      type="button"
                      onClick={() => startEditRecipe(detailDish)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#FFF7EC] border border-[#F1DFC7] px-2.5 py-1 text-[11px] font-extrabold text-[#8C5B32] hover:border-[var(--primary)] hover:text-[var(--primary)] cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      {detailDish.recipe ? '改做法' : '写做法'}
                    </button>
                  )}
                </div>

                {editingRecipe ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={recipePrepDraft}
                        onChange={(e) => setRecipePrepDraft(e.target.value)}
                        placeholder="耗时（如 20 分钟）"
                        className="rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
                      />
                      <input
                        type="text"
                        value={recipeDiffDraft}
                        onChange={(e) => setRecipeDiffDraft(e.target.value)}
                        placeholder="难度（如 家常快手）"
                        className="rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
                      />
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-extrabold text-[#7D6354]">准备食材（换行或逗号分隔）</span>
                      <textarea
                        rows={2}
                        value={recipeIngDraft}
                        onChange={(e) => setRecipeIngDraft(e.target.value)}
                        placeholder="如：五花肉 500克、冰糖 20克、生抽 2勺"
                        className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)] resize-y"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-extrabold text-[#7D6354]">制作步骤（每行一步）</span>
                      <textarea
                        rows={4}
                        value={recipeStepsDraft}
                        onChange={(e) => setRecipeStepsDraft(e.target.value)}
                        placeholder={'冷水下锅加葱姜料酒焯水\n小火炒糖色翻炒上色\n加开水小火慢炖 45 分钟收汁'}
                        className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] leading-relaxed outline-none focus:border-[var(--primary)] resize-y"
                      />
                    </label>
                    <input
                      type="text"
                      value={recipeTipDraft}
                      onChange={(e) => setRecipeTipDraft(e.target.value)}
                      placeholder="大厨小贴士（可选）"
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingRecipe}
                        onClick={() => setEditingRecipe(false)}
                        className="bistro-btn-soft px-3.5 py-2 text-xs font-bold text-[#7D6354]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={savingRecipe}
                        onClick={() => void handleSaveRecipe()}
                        className="bistro-btn-primary px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-60"
                      >
                        {savingRecipe ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        保存做法
                      </button>
                    </div>
                  </div>
                ) : detailDish.recipe ? (
                  <div className="space-y-3.5">
                    {/* 食材清单 */}
                    {detailDish.recipe.ingredients.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1 text-xs font-extrabold text-[#6F5546]">
                          <Utensils className="h-3.5 w-3.5 text-[#E8922D]" />
                          准备食材
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {detailDish.recipe.ingredients.map((ing, idx) => (
                            <span
                              key={idx}
                              className="rounded-xl bg-[#FFF7EC] border border-[#F1DFC7] px-2.5 py-1 text-[11px] font-bold text-[#5D4336]"
                            >
                              {ing}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 制作步骤 */}
                    {detailDish.recipe.steps.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-[#6F5546]">制作步骤</div>
                        <ol className="space-y-2">
                          {detailDish.recipe.steps.map((step, idx) => (
                            <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-relaxed text-[#3D261C] font-medium">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFF0ED] border border-[#F7C6BF] text-[10px] font-black text-[#C43E3A] tabular-nums">
                                {idx + 1}
                              </span>
                              <span className="flex-1">{step}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {/* 大厨小贴士 */}
                    {detailDish.recipe.tip && (
                      <div className="rounded-xl bg-[#FFFBEA] border border-[#F3DF9E] px-3 py-2.5 flex items-start gap-2 text-xs leading-relaxed text-[#6B4E1B] font-medium">
                        <Lightbulb className="h-4 w-4 shrink-0 text-[#D89614] mt-0.5" />
                        <span>
                          <strong className="font-extrabold text-[#9A650C]">大厨贴士：</strong>
                          {detailDish.recipe.tip}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-[#9A7F6E] leading-relaxed">
                    这道私房新品还没记录做法哦，点右上角「写做法」随时补上，全家人点开就能看～
                  </p>
                )}
              </div>
            </div>

            {/* 底部固定操作栏 */}
            <div className="shrink-0 border-t border-[var(--border-soft)] bg-[#FFF9F1] px-5 py-3.5 safe-bottom">
              {soldOutSet.has(detailDish.id) ? (
                <div className="rounded-2xl bg-[#F2E9DF] py-3 text-center text-sm font-extrabold text-[#8C705F]">
                  大厨标记：今天暂缺食材
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    addToCart(detailDish.id, 1);
                    closeDishDetail();
                    showToast(`已把「${detailDish.name}」放进菜篮`);
                  }}
                  className="bistro-btn-primary w-full py-3.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-4 w-4" strokeWidth={3} />
                  加入菜篮{(qtyMap.get(detailDish.id) ?? 0) > 0 ? `（已选 ${qtyMap.get(detailDish.id)} 份）` : ''}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 「今天吃啥」智能搭配弹窗 */}
      {showRandomModal && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowRandomModal(false)}
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#FFF9F1] p-5 space-y-4 shadow-2xl animate-pop-up max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <PetMascot
                  variant="duo"
                  seed={pickedCombo.map((d) => d.id).join(',')}
                  className="h-12 w-[70px] shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#E8922D] shrink-0" />
                    <h3 className="text-base font-extrabold text-[#3D261C] truncate">今天吃啥 · 智能配菜</h3>
                  </div>
                  <p className="text-[11px] font-bold text-[#8C705F]">
                    搞搞和九月替你挑好今日菜单啦
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRandomModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#7D6354] cursor-pointer shrink-0"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {COMBO_PRESETS.map((p) => {
                const active = activeComboKey === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => rollCombo(p.key)}
                    className={`rounded-2xl border-1.5 p-2.5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                        : 'border-[var(--border-soft)] bg-white'
                    }`}
                  >
                    <div className="text-xs font-extrabold text-[#3D261C]">{p.label}</div>
                    <div className="text-[10px] font-semibold text-[#7D6354] mt-0.5">{p.sub}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              {pickedCombo.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center gap-3 rounded-2xl bg-white border border-[var(--border-soft)] p-2.5"
                >
                  <img
                    src={d.cover}
                    alt={d.name}
                    className="h-12 w-12 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold text-[#3D261C]">{d.name}</span>
                      <span className="rounded-md bg-[#FFF5E4] px-1.5 py-0.5 text-[10px] font-bold text-[#B5650D]">
                        {d.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#7D6354] truncate">{d.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => rollCombo(activeComboKey)}
                className="bistro-btn-soft px-4 py-3 text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Dices className="h-4 w-4 text-[#E8922D]" />
                换一批
              </button>
              <button
                type="button"
                onClick={applyComboToCart}
                className="bistro-btn-primary flex-1 py-3 text-sm font-extrabold"
              >
                就吃这几道！
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 下单确认抽屉 */}
      {showCheckout && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCheckout(false)}
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#FFF9F1] p-5 space-y-4 shadow-2xl animate-pop-up max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#3D261C]">
                {editingOrder ? `修改 ${editingOrder.dinerName} 的点单` : '确认点菜单'}
              </h3>
              <div className="flex items-center gap-2">
                {editingOrder ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCheckout(false);
                      cancelEditingOrder();
                      onGoOrders();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#9A7F6E] hover:text-[#D9534F] cursor-pointer"
                  >
                    退出编辑
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      clearCart();
                      setShowCheckout(false);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#9A7F6E] hover:text-[#D9534F] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowCheckout(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#7D6354] cursor-pointer"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 已选菜列表 */}
            <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
              {cart.map((ci) => {
                const dish = dishById.get(ci.dishId);
                if (!dish) return null;
                return (
                  <div
                    key={ci.dishId}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-white border border-[var(--border-soft)] p-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={dish.cover} alt={dish.name} className="h-11 w-11 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-[#3D261C] truncate">{dish.name}</div>
                        <div className="text-[11px] font-semibold text-[#9A7F6E]">{dish.category}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => addToCart(dish.id, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-5 text-center text-xs font-extrabold tabular-nums">{ci.qty}</span>
                      <button
                        type="button"
                        onClick={() => addToCart(dish.id, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--primary)] text-white cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 点菜人（必填，默认空白） */}
            <label className="block space-y-1">
              <span className="flex items-center justify-between text-xs font-extrabold text-[#5D4336]">
                <span>
                  点菜人 <span className="text-[#D9534F]">*</span>
                </span>
                {dinerNameError && (
                  <span className="text-[11px] font-extrabold text-[#D9534F]">{dinerNameError}</span>
                )}
              </span>
              <input
                ref={dinerInputRef}
                type="text"
                value={dinerName}
                onChange={(e) => {
                  setDinerName(e.target.value);
                  if (dinerNameError) setDinerNameError('');
                }}
                placeholder="请输入点菜人名字（必填）"
                className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-bold text-[#3D261C] placeholder:text-[#B59D8D] outline-none ${
                  dinerNameError
                    ? 'border-[#D9534F] ring-2 ring-[#D9534F]/20'
                    : 'border-[var(--border-soft)] focus:border-[var(--primary)]'
                }`}
              />
            </label>

            {/* 用餐时间（日历选日期 + 餐次） */}
            <div className="space-y-2 rounded-2xl bg-white border border-[var(--border-soft)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#5D4336]">
                  <CalendarDays className="h-3.5 w-3.5 text-[#D9534F]" />
                  用餐时间
                </span>
                <span className="rounded-lg bg-[#FFF5E4] px-2 py-0.5 text-[11px] font-extrabold text-[#B5650D] tabular-nums">
                  {formattedMealTime}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {[
                  { label: '今天', offset: 0 },
                  { label: '明天', offset: 1 },
                  { label: '后天', offset: 2 },
                ].map((opt) => {
                  const iso = addDaysIso(opt.offset);
                  const active = mealDate === iso;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setMealDate(iso)}
                      className={`shrink-0 rounded-xl px-2.5 py-2 text-[11px] font-extrabold cursor-pointer ${
                        active
                          ? 'bg-[#3D261C] text-white'
                          : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                <input
                  type="date"
                  aria-label="选择用餐日期"
                  min={addDaysIso(0)}
                  value={mealDate}
                  onChange={(e) => {
                    if (e.target.value) setMealDate(e.target.value);
                  }}
                  className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-2.5 py-1.5 text-xs font-extrabold text-[#3D261C] outline-none focus:border-[var(--primary)] tabular-nums"
                />
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {MEAL_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setMealPeriod(p)}
                    className={`rounded-xl py-1.5 text-[11px] font-extrabold cursor-pointer ${
                      mealPeriod === p
                        ? 'bg-[var(--primary)] text-white'
                        : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* 口味要求 */}
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-[#5D4336]">口味与忌口</div>
              <div className="flex flex-wrap gap-1.5">
                {FLAVOR_TAGS.map((tag) => {
                  const active = selectedFlavors.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleFlavor(tag)}
                      className={`rounded-xl px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        active
                          ? 'bg-[var(--primary)] text-white'
                          : 'bg-white text-[#7D6354] border border-[var(--border-soft)]'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 备注留言 */}
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="给饼饼大厨留言（比如：鱼片多一点、今晚 7 点开饭~）"
              className="w-full rounded-2xl border border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-xs font-medium text-[#3D261C] placeholder:text-[#B09887] outline-none focus:border-[var(--primary)] resize-none"
            />

            {/* 未同步云仓库强提示 / 同步失败报错卡片 */}
            {(!syncConfig?.token || checkoutError) && (
              <div className="rounded-2xl bg-[#FFF0ED] border border-[#F5B7B1] p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-[#C43E3A] shrink-0 mt-0.5" />
                  <div className="text-[11.5px] font-bold text-[#9E2B25] leading-relaxed">
                    {checkoutError ||
                      '未同步云仓库，暂时无法下单！请先获取 Token 同步云仓库（或在设置里点「粘贴链接激活」），同步成功后才能下单通知饼饼大厨。'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCheckout(false);
                    setCheckoutError('');
                    onGoSettings();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#F2B8B2] px-3 py-1.5 text-[11px] font-extrabold text-[#C43E3A] cursor-pointer active:scale-95"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  去「设置」获取 / 同步云仓库 Token
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={() => void handleConfirmOrder()}
              className="bistro-btn-primary w-full py-3.5 text-sm font-extrabold flex items-center justify-center gap-2"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editingOrder ? (
                <Save className="h-4 w-4" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {submitting
                ? editingOrder
                  ? '正在保存修改并通知...'
                  : '正在提交并通知饼饼...'
                : editingOrder
                  ? '保存修改并通知饼饼'
                  : '确认下单并通知饼饼'}
            </button>
          </div>
        </div>
      )}

      {/* 下单成功小票回执 */}
      {receipt && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReceipt(null)}
        >
          <div
            className="w-full max-w-md rounded-[28px] bg-[#FFF9F1] p-5 space-y-4 shadow-2xl animate-pop-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1.5">
              <PetMascot variant="celebrate" className="mx-auto h-24 w-[140px]" />
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F9F0] px-3 py-0.5 text-xs font-extrabold text-[#217D53]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                下单成功啦！
              </div>
              <p className="text-xs font-semibold text-[#7D6354]">
                {receipt.order.dinerName} 点了 {receipt.order.items.length} 道菜 · {receipt.order.mealTime}
              </p>
              <p className="text-[11px] font-bold text-[#9A7F6E]">
                搞搞和九月已经催饼饼大厨去系围裙啦～
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[var(--border-soft)] p-3.5 space-y-2">
              {receipt.results.map((r, idx) => (
                <div key={idx} className="flex items-start justify-between gap-2 text-xs">
                  <span className="font-extrabold text-[#3D261C] shrink-0">{r.channel}</span>
                  <span
                    className={`font-bold text-right ${
                      r.ok ? 'text-[#217D53]' : 'text-[#A08776]'
                    }`}
                  >
                    {r.ok ? '✓ ' : ''}
                    {r.detail}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleCopyTicket(receipt.order)}
                className="bistro-btn-primary w-full py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Copy className="h-4 w-4" />
                复制点菜单发给饼饼微信
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    onGoOrders();
                  }}
                  className="bistro-btn-soft py-2.5 text-xs font-extrabold flex items-center justify-center gap-1"
                >
                  <Check className="h-3.5 w-3.5 text-[#2E9E6B]" />
                  查看我的点单
                </button>
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="bistro-btn-soft py-2.5 text-xs font-extrabold text-[#7D6354]"
                >
                  继续逛菜单
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
