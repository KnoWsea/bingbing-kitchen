import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CalendarDays,
  Camera,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  MessageSquareHeart,
  Pencil,
  RefreshCw,
  RotateCcw,
  Send,
  Star,
  Users,
  X,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { buildOrderWechatText, formatOrderTime } from '../engine/notifyService';
import { getEffectiveOrderStatus, isOrderAutoCompleted } from '../engine/orderUtils';
import { useKitchen } from '../store/useKitchenStore';
import type { KitchenOrder } from '../types';

interface OrdersPageProps {
  onGoMenu: () => void;
  onGoSettings: () => void;
}

interface DraftReviewPhoto {
  id: string;
  thumbDataUrl: string;
  uploadBase64: string;
}

const MAX_REVIEW_PHOTOS = 3;

const RATING_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: '下次改进',
  2: '中规中矩',
  3: '还不错哦',
  4: '很好吃！',
  5: '封神私房菜！',
};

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

function renderResizedJpeg(img: HTMLImageElement, maxSide: number, quality: number): string {
  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化图片画布');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

async function compressReviewPhoto(file: File): Promise<DraftReviewPhoto> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('图片格式暂不支持'));
    el.src = rawUrl;
  });

  const thumbDataUrl = renderResizedJpeg(img, 480, 0.72);
  const fullDataUrl = renderResizedJpeg(img, 1080, 0.82);
  const uploadBase64 = fullDataUrl.replace(/^data:image\/jpeg;base64,/, '');

  return {
    id: `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    thumbDataUrl,
    uploadBase64,
  };
}

export const OrdersPage: React.FC<OrdersPageProps> = ({ onGoMenu, onGoSettings }) => {
  const {
    orders,
    prefs,
    syncConfig,
    syncing,
    syncNow,
    startEditingOrder,
    cancelOrder,
    submitOrderReview,
    reorderFromOrder,
    showToast,
  } = useKitchen();

  // 每分钟刷新当前时间，确保超过用餐时间 3 小时后自动切换为「已完成」
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // 评价弹窗状态
  const [reviewingOrder, setReviewingOrder] = useState<KitchenOrder | null>(null);
  const [reviewRating, setReviewRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [reviewerName, setReviewerName] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewPhotos, setReviewPhotos] = useState<DraftReviewPhoto[]>([]);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 点击实拍图查看大图
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const openReviewModal = (order: KitchenOrder) => {
    setReviewingOrder(order);
    setReviewRating(5);
    setReviewerName(prefs.dinerName?.trim() || order.dinerName || '');
    setReviewComment('');
    setReviewPhotos([]);
    setReviewError('');
  };

  const closeReviewModal = () => {
    if (submittingReview) return;
    setReviewingOrder(null);
    setReviewError('');
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remain = MAX_REVIEW_PHOTOS - reviewPhotos.length;
    if (remain <= 0) {
      showToast(`最多上传 ${MAX_REVIEW_PHOTOS} 张实拍图哦`);
      return;
    }
    const picked = Array.from(files).slice(0, remain);
    setProcessingPhotos(true);
    setReviewError('');
    try {
      const compressed: DraftReviewPhoto[] = [];
      for (const f of picked) {
        compressed.push(await compressReviewPhoto(f));
      }
      setReviewPhotos((prev) => [...prev, ...compressed].slice(0, MAX_REVIEW_PHOTOS));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : '图片处理失败，请换一张重试');
    } finally {
      setProcessingPhotos(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewingOrder || submittingReview) return;
    setReviewError('');
    if (!syncConfig?.token) {
      setReviewError('未同步云仓库，无法提交评价！请先前往「设置」获取 Token 同步云仓库。');
      return;
    }
    if (!reviewComment.trim() && reviewPhotos.length === 0) {
      setReviewError('请写几句评价内容，或至少上传 1 张菜品实拍图～');
      return;
    }
    setSubmittingReview(true);
    try {
      const res = await submitOrderReview(reviewingOrder.id, {
        rating: reviewRating,
        comment: reviewComment,
        reviewerName,
        photos: reviewPhotos.map((p) => ({
          thumbDataUrl: p.thumbDataUrl,
          uploadBase64: p.uploadBase64,
        })),
      });
      if (!res.ok) {
        setReviewError(res.error || '评价提交失败，请重试');
        return;
      }
      setReviewingOrder(null);
      setReviewPhotos([]);
      setReviewComment('');
    } finally {
      setSubmittingReview(false);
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
      const res = await cancelOrder(orderId);
      if (res.ok) {
        setConfirmCancelId(null);
      }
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
            {syncConfig ? ' · 评价或超用餐时间 3 小时自动完成' : ' · 请先在设置同步云仓库'}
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
            去菜单挑几道想吃的，下单后大家都能在共享点单里查看、编辑与晒图评价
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
            const effStatus = getEffectiveOrderStatus(order, nowMs);
            const isCancelled = effStatus === 'cancelled';
            const isDone = effStatus === 'done';
            const autoDone = isOrderAutoCompleted(order, nowMs);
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
                      {autoDone ? ' · 用餐已超 3 小时自动完成' : ''}
                    </div>
                  </div>

                  {isCancelled ? (
                    <span className="shrink-0 rounded-full bg-[#EFE7DE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#8C705F]">
                      已取消
                    </span>
                  ) : isDone ? (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] border border-[#B5E8CE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#217D53]">
                      <CheckCircle2 className="h-3 w-3" />
                      已完成
                    </span>
                  ) : null}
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

                {/* 已提交的订单评价卡片 */}
                {order.review && (
                  <div className="rounded-2xl bg-[#FFFBF2] border border-[#F2DFBE] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`h-3.5 w-3.5 ${
                                n <= order.review!.rating
                                  ? 'fill-[#F5A623] text-[#F5A623]'
                                  : 'text-[#E3D5C5]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] font-extrabold text-[#B5650D]">
                          {RATING_LABELS[order.review.rating]}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-[#9A7F6E] tabular-nums">
                        {order.review.reviewerName} · {formatOrderTime(order.review.createdAt)}
                      </span>
                    </div>

                    {order.review.comment && (
                      <p className="text-xs font-medium text-[#4D3427] leading-relaxed whitespace-pre-wrap">
                        {order.review.comment}
                      </p>
                    )}

                    {order.review.photos.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pt-0.5">
                        {order.review.photos.map((photo, idx) => (
                          <button
                            key={`${order.id}-rev-photo-${idx}`}
                            type="button"
                            onClick={() => setLightboxSrc(photo.dataUrl)}
                            className="shrink-0 h-20 w-20 overflow-hidden rounded-xl border border-[#EFE0CF] bg-white cursor-pointer active:scale-95"
                          >
                            <img
                              src={photo.dataUrl}
                              alt={`评价实拍图 ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F4E8DA] flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {!isCancelled && !isDone && (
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
                    {!isCancelled && !order.review && (
                      <button
                        type="button"
                        onClick={() => openReviewModal(order)}
                        className="rounded-xl bg-[#E8F9F0] border border-[#B5E8CE] px-2.5 py-1.5 text-[11px] font-extrabold text-[#1F7A50] inline-flex items-center gap-1 cursor-pointer active:scale-95"
                      >
                        <MessageSquareHeart className="h-3.5 w-3.5" />
                        评价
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

                  {!isCancelled && !isDone && (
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

      {/* 订单评价弹窗（星级 + 评论 + 多图上传 + 提交后自动完成并推 Hermes 微信） */}
      {reviewingOrder && (
        <div
          className="fixed inset-0 z-50 bg-[#3D261C]/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={closeReviewModal}
        >
          <div
            className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] bg-[#FFF9F1] p-5 space-y-4 shadow-2xl animate-pop-up safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PetMascot variant="celebrate" className="h-10 w-[58px] shrink-0" />
                <div>
                  <h2 className="text-base font-extrabold text-[#3D261C]">评价这顿美味</h2>
                  <p className="text-[11px] font-bold text-[#8C705F]">
                    {reviewingOrder.dinerName} · {reviewingOrder.mealTime}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeReviewModal}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F5ECE2] text-[#6F5546] cursor-pointer"
                aria-label="关闭评价弹窗"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 星级评分 */}
            <div className="rounded-2xl bg-white border border-[var(--border-soft)] p-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {([1, 2, 3, 4, 5] as const).map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    aria-label={`${star}星`}
                    className="p-0.5 cursor-pointer active:scale-90 transition-transform"
                  >
                    <Star
                      className={`h-7 w-7 ${
                        star <= reviewRating
                          ? 'fill-[#F5A623] text-[#F5A623]'
                          : 'text-[#E3D5C5]'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <span className="rounded-full bg-[#FFF5E4] px-2.5 py-1 text-xs font-extrabold text-[#B5650D]">
                {RATING_LABELS[reviewRating]}
              </span>
            </div>

            {/* 评价人 */}
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-[#5D4336]">评价人</span>
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="你的名字"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
              />
            </label>

            {/* 文字评论 */}
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-[#5D4336]">评论内容</span>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => {
                  setReviewComment(e.target.value);
                  if (reviewError) setReviewError('');
                }}
                placeholder="味道怎么样？夸夸饼饼大厨或写下下次想吃的改进建议～（提交后自动完成订单并微信通知饼饼）"
                className="w-full rounded-2xl border border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-xs font-medium text-[#3D261C] placeholder:text-[#B09887] outline-none focus:border-[var(--primary)] resize-none"
              />
            </label>

            {/* 上传实拍图片（最多 3 张） */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#5D4336]">
                  晒图（可选，最多 {MAX_REVIEW_PHOTOS} 张）
                </span>
                <span className="text-[10px] font-bold text-[#9A7F6E]">
                  图片也会同步通过 Hermes 微信发给饼饼
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void handlePhotoFiles(e.target.files)}
              />

              <div className="flex items-center gap-2.5 flex-wrap">
                {reviewPhotos.map((p) => (
                  <div
                    key={p.id}
                    className="relative h-20 w-20 rounded-2xl overflow-hidden border border-[var(--border-soft)] bg-white"
                  >
                    <img src={p.thumbDataUrl} alt="待上传实拍图" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      disabled={submittingReview}
                      onClick={() => setReviewPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#3D261C]/80 text-white cursor-pointer"
                      aria-label="移除图片"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {reviewPhotos.length < MAX_REVIEW_PHOTOS && (
                  <button
                    type="button"
                    disabled={processingPhotos || submittingReview}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-2xl border-1.5 border-dashed border-[#DFC7AF] bg-white text-[#8C705F] hover:border-[var(--primary)] hover:text-[var(--primary)] cursor-pointer active:scale-95 disabled:opacity-60"
                  >
                    {processingPhotos ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Camera className="h-5 w-5" />
                    )}
                    <span className="text-[10px] font-extrabold">
                      {processingPhotos ? '压缩中' : '上传图片'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {(!syncConfig?.token || reviewError) && (
              <div className="rounded-2xl bg-[#FFF0ED] border border-[#F5B7B1] p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-[#C43E3A] shrink-0 mt-0.5" />
                  <div className="text-[11.5px] font-bold text-[#9E2B25] leading-relaxed">
                    {reviewError || '未同步云仓库，请先前往「设置」获取 Token 同步云仓库后再提交评价。'}
                  </div>
                </div>
                {!syncConfig?.token && (
                  <button
                    type="button"
                    onClick={() => {
                      setReviewingOrder(null);
                      onGoSettings();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#F2B8B2] px-3 py-1.5 text-[11px] font-extrabold text-[#C43E3A] cursor-pointer active:scale-95"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    去「设置」同步云仓库
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={submittingReview || processingPhotos}
              onClick={() => void handleSubmitReview()}
              className="bistro-btn-primary w-full py-3.5 text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {submittingReview ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {submittingReview ? '正在同步评价与图片...' : '提交评价并完成订单'}
            </button>
          </div>
        </div>
      )}

      {/* 大图灯箱 */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            className="absolute right-4 top-4 safe-top flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white cursor-pointer"
            aria-label="关闭预览"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxSrc}
            alt="评价实拍大图"
            className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
