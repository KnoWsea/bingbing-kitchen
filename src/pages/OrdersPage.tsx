import React, { useState } from 'react';
import {
  Ban,
  CalendarDays,
  Copy,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Users,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { buildOrderWechatText, formatOrderTime } from '../engine/notifyService';
import { useKitchen } from '../store/useKitchenStore';
import type { KitchenOrder } from '../types';

interface OrdersPageProps {
  onGoMenu: () => void;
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
    orders,
    syncConfig,
    syncing,
    syncNow,
    startEditingOrder,
    cancelOrder,
    reorderFromOrder,
    showToast,
  } = useKitchen();

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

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
                        onClick={() => {
                          startEditingOrder(order);
                          onGoMenu();
                        }}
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
    </div>
  );
};
