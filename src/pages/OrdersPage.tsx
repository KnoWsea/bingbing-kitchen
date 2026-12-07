import React from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  Flame,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { PetMascot, type KitchenPetVariant } from '../components/PetMascot';
import { buildOrderWechatText, formatOrderTime } from '../engine/notifyService';
import { useKitchen } from '../store/useKitchenStore';
import type { KitchenOrder, OrderStatus } from '../types';

interface OrdersPageProps {
  onGoMenu: () => void;
}

const STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    badgeClass: string;
    icon: React.ReactNode;
    pet: KitchenPetVariant;
    petLine: string;
    next?: OrderStatus;
    nextLabel?: string;
  }
> = {
  pending: {
    label: '等大厨接单',
    badgeClass: 'bg-[#FFF5E4] text-[#B5650D] border border-[#F5DFBA]',
    icon: <Clock className="h-3.5 w-3.5" />,
    pet: 'jiuyue',
    petLine: '九月大爷已举好叉子坐等接单…',
    next: 'accepted',
    nextLabel: '大厨接单',
  },
  accepted: {
    label: '饼饼已接单',
    badgeClass: 'bg-[#EEF5FF] text-[#2F6FD0] border border-[#C6DDFC]',
    icon: <ChefHat className="h-3.5 w-3.5" />,
    pet: 'gaogao',
    petLine: '搞搞副厨戴好厨师帽，准备洗菜备料啦！',
    next: 'cooking',
    nextLabel: '开始做菜',
  },
  cooking: {
    label: '后厨热炒中',
    badgeClass: 'bg-[#FFF0ED] text-[#C43E3A] border border-[#F8C6BF]',
    icon: <Flame className="h-3.5 w-3.5" />,
    pet: 'gaogao',
    petLine: '锅气飘香！搞搞在一旁开心递勺子～',
    next: 'ready',
    nextLabel: '上菜开饭',
  },
  ready: {
    label: '开饭啦！',
    badgeClass: 'bg-[#E8F9F0] text-[#217D53] border border-[#B5E8CE]',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    pet: 'celebrate',
    petLine: '开饭啦！搞搞和九月宣布准时干饭！',
  },
};

const STEPS: OrderStatus[] = ['pending', 'accepted', 'cooking', 'ready'];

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
    orders,
    syncConfig,
    syncing,
    syncNow,
    updateOrderStatus,
    reorderFromOrder,
    showToast,
  } = useKitchen();

  const handleCopy = async (order: KitchenOrder) => {
    const ok = await copyText(buildOrderWechatText(order));
    showToast(ok ? '已复制点菜单，可粘到微信发送' : '复制失败');
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      <header className="bistro-card p-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-[#3D261C]">点单记录与接单看板</h1>
          <p className="text-xs font-bold text-[#7D6354] mt-0.5">
            共 {orders.length} 笔点单
            {syncConfig ? ' · 已连云端双向同步' : ' · 仅本地保存'}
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
          <div className="text-sm font-extrabold text-[#3D261C]">九月先伸个大懒腰，等你点菜开饭～</div>
          <p className="text-xs font-semibold text-[#8C705F]">
            还没有点单记录，去菜单里挑几道想吃的，或者让搞搞摇一摇「今天吃啥」吧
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
            const meta = STATUS_META[order.status] ?? STATUS_META.pending;
            const currentStepIdx = STEPS.indexOf(order.status);
            return (
              <article key={order.id} className="bistro-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-[#3D261C]">
                        {order.dinerName} 的点单
                      </span>
                      <span className="rounded-lg bg-[#FFF5E4] px-2 py-0.5 text-[11px] font-bold text-[#B5650D]">
                        {order.mealTime}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-[#9A7F6E] tabular-nums">
                      下单于 {formatOrderTime(order.createdAt)}
                      {order.hermesNotifiedAt ? ' · 已微信通知大厨' : ''}
                    </div>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${meta.badgeClass}`}
                  >
                    {meta.icon}
                    {meta.label}
                  </span>
                </div>

                {/* 搞搞 & 九月 萌宠状态播报条（固定槽位宽度，任意姿势/状态切换零排版抖动） */}
                <div className="flex items-center gap-2.5 rounded-2xl bg-[#FFF9F1] border border-[#F2E3D3] px-3 py-2">
                  <div className="flex h-11 w-[64px] shrink-0 items-center justify-center">
                    <PetMascot
                      variant={meta.pet}
                      seed={`${order.id}-${order.status}`}
                      className={meta.pet === 'celebrate' ? 'h-11 w-[64px]' : 'h-11 w-11'}
                    />
                  </div>
                  <span className="text-xs font-bold text-[#6F5546] leading-snug">
                    {meta.petLine}
                  </span>
                </div>

                {/* 4 步进度条 */}
                <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                  {STEPS.map((st, idx) => {
                    const reached = idx <= currentStepIdx;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void updateOrderStatus(order.id, st)}
                        className={`rounded-xl py-1 text-[10px] font-extrabold text-center transition-colors cursor-pointer ${
                          reached
                            ? st === 'ready'
                              ? 'bg-[#2E9E6B] text-white'
                              : 'bg-[#D9534F] text-white'
                            : 'bg-[#F6EDE3] text-[#9A7F6E] hover:bg-[#EFE0CF]'
                        }`}
                      >
                        {st === 'pending'
                          ? '已下单'
                          : st === 'accepted'
                            ? '已接单'
                            : st === 'cooking'
                              ? '做菜中'
                              : '开饭啦'}
                      </button>
                    );
                  })}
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

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F4E8DA]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy(order)}
                      className="rounded-xl bg-[#FFF9F1] border border-[var(--border-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[#5D4336] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制发微信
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

                  {meta.next && meta.nextLabel && (
                    <button
                      type="button"
                      onClick={() => void updateOrderStatus(order.id, meta.next!)}
                      className={
                        meta.next === 'ready'
                          ? 'bistro-btn-success px-3.5 py-1.5 text-xs font-extrabold'
                          : 'bistro-btn-primary px-3.5 py-1.5 text-xs font-extrabold'
                      }
                    >
                      {meta.nextLabel}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
