import React, { useMemo, useState } from 'react';
import {
  Ban,
  CalendarDays,
  Copy,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { DISH_CATEGORIES, FLAVOR_TAGS } from '../data/menu';
import { buildOrderWechatText, formatOrderTime } from '../engine/notifyService';
import { useKitchen } from '../store/useKitchenStore';
import type { DishCategory, KitchenOrder, OrderDishSnapshot } from '../types';

interface OrdersPageProps {
  onGoMenu: () => void;
}

const MEAL_PERIODS = ['早餐', '午餐', '晚餐', '夜宵'] as const;
type MealPeriod = (typeof MEAL_PERIODS)[number];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(offsetDays: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return toLocalIsoDate(d);
}

function formatCalendarMealTime(isoDate: string, period: MealPeriod): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return period;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const picked = new Date(year, month - 1, day, 12, 0, 0);
  const weekday = WEEKDAYS[picked.getDay()];
  const today = addDaysIso(0);
  const tomorrow = addDaysIso(1);
  const afterTomorrow = addDaysIso(2);
  const rel =
    isoDate === today ? '今天·' : isoDate === tomorrow ? '明天·' : isoDate === afterTomorrow ? '后天·' : '';
  return `${month}月${day}日 (${rel}${weekday}) ${period}`;
}

function parseMealTimeToSlot(mealTime: string): { date: string; period: MealPeriod } {
  const period: MealPeriod =
    MEAL_PERIODS.find((p) => mealTime.includes(p)) ??
    (mealTime.includes('中午') ? '午餐' : '晚餐');
  const dm = mealTime.match(/(\d{1,2})月(\d{1,2})日/);
  if (dm) {
    const now = new Date();
    const month = parseInt(dm[1], 10);
    const day = parseInt(dm[2], 10);
    let year = now.getFullYear();
    if (month < now.getMonth() + 1 - 6) year += 1;
    const candidate = new Date(year, month - 1, day, 12, 0, 0);
    if (!Number.isNaN(candidate.getTime())) {
      return { date: toLocalIsoDate(candidate), period };
    }
  }
  if (mealTime.includes('明天')) return { date: addDaysIso(1), period };
  if (mealTime.includes('后天')) return { date: addDaysIso(2), period };
  return { date: addDaysIso(0), period };
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ignore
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

export const OrdersPage: React.FC<OrdersPageProps> = ({ onGoMenu }) => {
  const {
    dishes,
    soldOutSet,
    orders,
    syncConfig,
    syncing,
    syncNow,
    editOrder,
    cancelOrder,
    reorderFromOrder,
    showToast,
  } = useKitchen();

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // 多人共享编辑订单抽屉状态
  const [editingOrder, setEditingOrder] = useState<KitchenOrder | null>(null);
  const [editItems, setEditItems] = useState<OrderDishSnapshot[]>([]);
  const [editDate, setEditDate] = useState<string>(() => addDaysIso(0));
  const [editPeriod, setEditPeriod] = useState<MealPeriod>('晚餐');
  const [editFlavors, setEditFlavors] = useState<string[]>([]);
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // 编辑抽屉内联加菜面板
  const [showAddDishPicker, setShowAddDishPicker] = useState(false);
  const [addCat, setAddCat] = useState<'全部' | DishCategory>('全部');
  const [addQuery, setAddQuery] = useState('');

  const formattedEditMealTime = useMemo(
    () => formatCalendarMealTime(editDate, editPeriod),
    [editDate, editPeriod]
  );

  const pickerDishes = useMemo(() => {
    const q = addQuery.trim().toLowerCase();
    return dishes.filter((d) => {
      if (soldOutSet.has(d.id)) return false;
      if (addCat !== '全部' && d.category !== addCat) return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q));
    });
  }, [dishes, soldOutSet, addCat, addQuery]);

  const openEditor = (order: KitchenOrder) => {
    const slot = parseMealTimeToSlot(order.mealTime);
    setEditingOrder(order);
    setEditItems(order.items.map((i) => ({ ...i })));
    setEditDate(slot.date);
    setEditPeriod(slot.period);
    setEditFlavors([...order.flavorTags]);
    setEditNote(order.note || '');
    setShowAddDishPicker(false);
    setAddCat('全部');
    setAddQuery('');
  };

  const adjustEditItemQty = (dishId: string, delta: number) => {
    setEditItems((prev) =>
      prev
        .map((i) => (i.dishId === dishId ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const addDishToEdit = (dishId: string) => {
    const dish = dishes.find((d) => d.id === dishId);
    if (!dish) return;
    setEditItems((prev) => {
      const idx = prev.findIndex((i) => i.dishId === dishId);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          dishId: dish.id,
          name: dish.name,
          category: dish.category,
          cover: dish.cover,
          qty: 1,
        },
      ];
    });
  };

  const toggleEditFlavor = (tag: string) => {
    setEditFlavors((prev) =>
      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
    );
  };

  const handleSaveEdit = async () => {
    if (!editingOrder || savingEdit) return;
    if (editItems.length === 0) {
      showToast('至少保留 1 道菜，若不要这单请点「取消订单」');
      return;
    }
    setSavingEdit(true);
    try {
      await editOrder(editingOrder.id, {
        mealTime: formattedEditMealTime,
        items: editItems,
        flavorTags: editFlavors,
        note: editNote,
      });
      setEditingOrder(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopy = async (order: KitchenOrder) => {
    const ok = await copyText(buildOrderWechatText(order));
    showToast(ok ? '已复制点菜单' : '复制失败');
  };

  const handleConfirmCancel = async (orderId: string) => {
    if (cancellingId) return;
    setCancellingId(orderId);
    try {
      await cancelOrder(orderId);
      setConfirmCancelId(null);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      <header className="bistro-card p-4 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-extrabold text-[#3D261C]">
              {syncConfig ? '家庭共享点单' : '我的点单记录'}
            </h1>
            {syncConfig && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
                <Users className="h-3 w-3" />
                共同阅览
              </span>
            )}
          </div>
          <p className="text-xs font-bold text-[#7D6354] mt-0.5">
            共 {orders.length} 笔
            {syncConfig ? ' · 所有人可共同查看与编辑' : ' · 本地记录（绑定云端可多人共享）'}
          </p>
        </div>

        <button
          type="button"
          disabled={syncing}
          onClick={() => void syncNow(true)}
          className="bistro-btn-soft px-3 py-2 text-xs font-extrabold flex items-center gap-1.5 text-[#3D261C] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </header>

      {orders.length === 0 ? (
        <div className="bistro-card p-8 text-center space-y-3">
          <PetMascot variant="stretch" className="mx-auto h-28 w-28" />
          <div className="text-sm font-extrabold text-[#3D261C]">还没有点单记录～</div>
          <p className="text-xs font-semibold text-[#8C705F]">
            去菜单挑几道想吃的，下单后大家都能在共享点单里查看与修改
          </p>
          <button
            type="button"
            onClick={onGoMenu}
            className="bistro-btn-primary px-6 py-2.5 text-xs font-extrabold"
          >
            去点菜
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {orders.map((order) => {
            const isCancelled = order.status === 'cancelled';
            const totalQty = order.items.reduce((sum, i) => sum + i.qty, 0);
            const isConfirming = confirmCancelId === order.id;
            const isCancelling = cancellingId === order.id;

            return (
              <article
                key={order.id}
                className={`bistro-card p-4 space-y-3 transition-opacity ${
                  isCancelled ? 'opacity-65 bg-[#FCF8F3]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-sm font-extrabold ${
                          isCancelled ? 'text-[#8C705F] line-through' : 'text-[#3D261C]'
                        }`}
                      >
                        {order.dinerName} 的点单
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF5E4] border border-[#F5DFBA] px-2 py-0.5 text-[11px] font-bold text-[#B5650D]">
                        <CalendarDays className="h-3 w-3 shrink-0" />
                        {order.mealTime}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-[#9A7F6E] tabular-nums">
                      下单于 {formatOrderTime(order.createdAt)} · 共 {order.items.length} 道（{totalQty} 份）
                      {!isCancelled && order.editedAt
                        ? ` · ${order.editedBy || '家人'}于 ${formatOrderTime(order.editedAt)} 修改`
                        : ''}
                      {isCancelled && order.cancelledAt
                        ? ` · 已于 ${formatOrderTime(order.cancelledAt)} 取消`
                        : ''}
                    </div>
                  </div>

                  {isCancelled && (
                    <span className="shrink-0 rounded-full bg-[#EFE7DE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#8C705F]">
                      已取消
                    </span>
                  )}
                </div>

                {/* 菜品缩略清单 */}
                <div className="flex gap-2 overflow-x-auto no-scrollbar py-0.5">
                  {order.items.map((item) => (
                    <div
                      key={`${order.id}-${item.dishId}`}
                      className="shrink-0 w-24 rounded-2xl bg-[#FFF9F1] border border-[var(--border-soft)] p-1.5 space-y-1"
                    >
                      <div className="relative h-16 w-full overflow-hidden rounded-xl bg-[#FFF3E4]">
                        <img
                          src={item.cover}
                          alt={item.name}
                          className="h-full w-full object-cover"
                        />
                        {item.qty > 1 && (
                          <span className="absolute right-1 bottom-1 rounded-md bg-[#3D261C]/80 px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                            ×{item.qty}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-extrabold text-[#3D261C] truncate text-center">
                        {item.name}
                      </div>
                    </div>
                  ))}
                </div>

                {(order.flavorTags.length > 0 || order.note) && (
                  <div className="rounded-xl bg-[#FFF9F1] border border-[var(--border-soft)] px-3 py-2 text-xs space-y-1">
                    {order.flavorTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {order.flavorTags.map((t) => (
                          <span
                            key={t}
                            className="rounded-md bg-[#FFF0ED] px-1.5 py-0.5 text-[10px] font-bold text-[#C43E3A]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {order.note && (
                      <div className="text-[#6F5546] font-medium">留言：{order.note}</div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F4E8DA] flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {!isCancelled && (
                      <button
                        type="button"
                        onClick={() => openEditor(order)}
                        className="rounded-xl bg-[#FFF5E4] border border-[#F5DFBA] px-2.5 py-1.5 text-[11px] font-extrabold text-[#B5650D] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        编辑
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopy(order)}
                      className="rounded-xl bg-[#FFF9F1] border border-[var(--border-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[#5D4336] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        reorderFromOrder(order);
                        onGoMenu();
                      }}
                      className="rounded-xl bg-[#FFF9F1] border border-[var(--border-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[#5D4336] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      再来一单
                    </button>
                  </div>

                  {!isCancelled && (
                    <div className="flex items-center gap-1.5">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={() => setConfirmCancelId(null)}
                            className="rounded-xl bg-[#F5ECE2] px-2.5 py-1.5 text-[11px] font-bold text-[#6F5546] cursor-pointer"
                          >
                            点错了
                          </button>
                          <button
                            type="button"
                            disabled={isCancelling}
                            onClick={() => void handleConfirmCancel(order.id)}
                            className="rounded-xl bg-[#D9534F] px-3 py-1.5 text-[11px] font-extrabold text-white inline-flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-60"
                          >
                            {isCancelling ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Ban className="h-3.5 w-3.5" />
                            )}
                            {isCancelling ? '取消中...' : '确认取消并通知'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(order.id)}
                          className="rounded-xl border border-[#F3C5C3] bg-[#FFF5F4] px-2.5 py-1.5 text-[11px] font-extrabold text-[#C43E3A] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          取消订单
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 多人共享修改订单抽屉 */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !savingEdit && setEditingOrder(null)}
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#FFF9F1] p-5 space-y-3.5 shadow-2xl animate-pop-up max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#3D261C]">
                  修改 {editingOrder.dinerName} 的点单
                </h3>
                <p className="text-[11px] font-semibold text-[#8C705F]">
                  修改后同步所有人，并微信通知大厨
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingEdit && setEditingOrder(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#7D6354] cursor-pointer"
                aria-label="关闭编辑"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 已点菜品列表 + 增减/删除 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#5D4336]">
                  菜品清单（{editItems.length} 道）
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddDishPicker((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FFF5E4] border border-[#F5DFBA] px-2.5 py-1 text-[11px] font-extrabold text-[#B5650D] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showAddDishPicker ? '收起加菜' : '加菜'}
                </button>
              </div>

              {showAddDishPicker && (
                <div className="rounded-2xl bg-white border border-[var(--border-soft)] p-2.5 space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9A7F6E]" />
                    <input
                      type="text"
                      value={addQuery}
                      onChange={(e) => setAddQuery(e.target.value)}
                      placeholder="搜菜名加到这笔订单..."
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] pl-8 pr-2.5 py-1.5 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  <div className="flex gap-1 overflow-x-auto no-scrollbar">
                    {(['全部', ...DISH_CATEGORIES] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAddCat(c)}
                        className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-extrabold cursor-pointer ${
                          addCat === c
                            ? 'bg-[#3D261C] text-white'
                            : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                    {pickerDishes.map((d) => {
                      const curQty = editItems.find((i) => i.dishId === d.id)?.qty ?? 0;
                      return (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF9F1] px-2 py-1.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <img src={d.cover} alt={d.name} className="h-8 w-8 rounded-lg object-cover shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-[#3D261C] truncate">{d.name}</div>
                              <div className="text-[10px] font-semibold text-[#9A7F6E]">{d.category}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => addDishToEdit(d.id)}
                            className="shrink-0 rounded-lg bg-[var(--primary)] px-2.5 py-1 text-[11px] font-extrabold text-white cursor-pointer active:scale-95"
                          >
                            {curQty > 0 ? `+1 (${curQty})` : '+ 加'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                {editItems.map((it) => (
                  <div
                    key={it.dishId}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-white border border-[var(--border-soft)] p-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <img src={it.cover} alt={it.name} className="h-10 w-10 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#3D261C] truncate">{it.name}</div>
                        <div className="text-[10px] font-semibold text-[#9A7F6E]">{it.category}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustEditItemQty(it.dishId, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] text-[#3D261C] cursor-pointer"
                        aria-label={`减少 ${it.name}`}
                      >
                        {it.qty === 1 ? <Trash2 className="h-3.5 w-3.5 text-[#C43E3A]" /> : <Minus className="h-3.5 w-3.5" />}
                      </button>
                      <span className="w-5 text-center text-xs font-extrabold tabular-nums">{it.qty}</span>
                      <button
                        type="button"
                        onClick={() => adjustEditItemQty(it.dishId, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--primary)] text-white cursor-pointer"
                        aria-label={`增加 ${it.name}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 用餐时间（日历选日期 + 餐次） */}
            <div className="space-y-2 rounded-2xl bg-white border border-[var(--border-soft)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#5D4336]">
                  <CalendarDays className="h-3.5 w-3.5 text-[#D9534F]" />
                  用餐时间
                </span>
                <span className="rounded-lg bg-[#FFF5E4] px-2 py-0.5 text-[11px] font-extrabold text-[#B5650D] tabular-nums">
                  {formattedEditMealTime}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {[
                  { label: '今天', offset: 0 },
                  { label: '明天', offset: 1 },
                  { label: '后天', offset: 2 },
                ].map((opt) => {
                  const iso = addDaysIso(opt.offset);
                  const active = editDate === iso;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setEditDate(iso)}
                      className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold cursor-pointer ${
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
                  aria-label="修改用餐日期"
                  value={editDate}
                  onChange={(e) => {
                    if (e.target.value) setEditDate(e.target.value);
                  }}
                  className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-2.5 py-1.5 text-xs font-extrabold text-[#3D261C] outline-none focus:border-[var(--primary)] tabular-nums"
                />
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {MEAL_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setEditPeriod(p)}
                    className={`rounded-xl py-1.5 text-[11px] font-extrabold cursor-pointer ${
                      editPeriod === p
                        ? 'bg-[var(--primary)] text-white'
                        : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* 口味偏好 */}
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-[#5D4336]">口味与忌口</div>
              <div className="flex flex-wrap gap-1.5">
                {FLAVOR_TAGS.map((tag) => {
                  const active = editFlavors.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleEditFlavor(tag)}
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

            {/* 留言 */}
            <textarea
              rows={2}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="修改给大厨的留言..."
              className="w-full rounded-2xl border border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-medium text-[#3D261C] placeholder:text-[#B09887] outline-none focus:border-[var(--primary)] resize-none"
            />

            <button
              type="button"
              disabled={savingEdit || editItems.length === 0}
              onClick={() => void handleSaveEdit()}
              className="bistro-btn-primary w-full py-3 text-sm font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {savingEdit ? '正在保存并通知...' : '保存修改并通知饼饼'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
