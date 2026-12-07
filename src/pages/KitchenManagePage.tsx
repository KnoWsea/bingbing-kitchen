import React, { useMemo, useRef, useState } from 'react';
import { Camera, ChefHat, ChevronDown, ChevronUp, Eye, EyeOff, Loader2, Plus, Trash2, X } from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { DISH_CATEGORIES } from '../data/menu';
import { useKitchen } from '../store/useKitchenStore';
import type { DishCategory, DishRecipe } from '../types';

/**
 * 将上传的菜品实拍图居中裁剪为 360x360 方图轻量 JPEG（约 20–38 KB），
 * 既保证菜单卡片清晰饱满，又不会拖慢云端订单与菜单同步
 */
async function compressDishCover(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('暂不支持该图片格式'));
    el.src = rawUrl;
  });

  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const side = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - side) / 2);
  const sy = Math.floor((srcH - side) / 2);
  const target = Math.min(360, side);

  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化图片画布');
  ctx.fillStyle = '#FFF9F1';
  ctx.fillRect(0, 0, target, target);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  if (dataUrl.length > 52_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.62);
  }
  return dataUrl;
}

export const KitchenManagePage: React.FC = () => {
  const {
    dishes,
    soldOutSet,
    toggleSoldOut,
    addCustomDish,
    updateCustomDishCover,
    removeCustomDish,
    showToast,
  } = useKitchen();

  const [selectedCat, setSelectedCat] = useState<'全部' | DishCategory>('全部');
  const [nameDraft, setNameDraft] = useState('');
  const [catDraft, setCatDraft] = useState<DishCategory>('小荤');
  const [descDraft, setDescDraft] = useState('');
  const [spicyDraft, setSpicyDraft] = useState<0 | 1 | 2>(0);
  const [coverDraft, setCoverDraft] = useState('');
  const [showRecipeFields, setShowRecipeFields] = useState(false);
  const [prepDraft, setPrepDraft] = useState('');
  const [ingDraft, setIngDraft] = useState('');
  const [stepsDraft, setStepsDraft] = useState('');
  const [tipDraft, setTipDraft] = useState('');
  const [processingCover, setProcessingCover] = useState(false);
  const [updatingDishId, setUpdatingDishId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const editCoverInputRef = useRef<HTMLInputElement | null>(null);
  const editCoverTargetIdRef = useRef<string | null>(null);

  const filtered = useMemo(
    () =>
      selectedCat === '全部' ? dishes : dishes.filter((d) => d.category === selectedCat),
    [dishes, selectedCat]
  );

  const handleSelectCover = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setProcessingCover(true);
    try {
      const compressed = await compressDishCover(file);
      setCoverDraft(compressed);
      showToast('封面图已就绪');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '封面处理失败');
    } finally {
      setProcessingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleReplaceDishCover = async (files: FileList | null) => {
    const file = files?.[0];
    const targetId = editCoverTargetIdRef.current;
    if (!file || !targetId) return;
    setUpdatingDishId(targetId);
    try {
      const compressed = await compressDishCover(file);
      await updateCustomDishCover(targetId, compressed);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更换封面失败');
    } finally {
      setUpdatingDishId(null);
      editCoverTargetIdRef.current = null;
      if (editCoverInputRef.current) editCoverInputRef.current.value = '';
    }
  };

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) {
      showToast('请输入新菜名字');
      return;
    }
    setAdding(true);
    try {
      const ingredients = ingDraft
        .split(/[\n、，,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const steps = stepsDraft
        .split('\n')
        .map((s) => s.replace(/^\d+[.、)）]\s*/, '').trim())
        .filter(Boolean);
      const recipe: DishRecipe | undefined =
        ingredients.length > 0 || steps.length > 0
          ? {
              ...(prepDraft.trim() ? { prepTime: prepDraft.trim() } : {}),
              difficulty: '私房新品',
              ingredients,
              steps,
              ...(tipDraft.trim() ? { tip: tipDraft.trim() } : {}),
            }
          : undefined;
      await addCustomDish({
        name: nameDraft.trim(),
        category: catDraft,
        desc: descDraft.trim(),
        spicy: spicyDraft,
        cover: coverDraft || undefined,
        recipe,
      });
      setNameDraft('');
      setDescDraft('');
      setSpicyDraft(0);
      setCoverDraft('');
      setPrepDraft('');
      setIngDraft('');
      setStepsDraft('');
      setTipDraft('');
      setShowRecipeFields(false);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      <header className="bistro-card p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF5E4] border border-[#F2DFC5] p-1 shrink-0">
            <PetMascot variant="gaogao" className="h-11 w-11" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#3D261C]">大厨后厨管理</h1>
            <p className="text-xs font-bold text-[#7D6354] mt-0.5">
              搞搞副厨值班中 · 上架新品或标记缺食材
            </p>
          </div>
        </div>
        <span className="rounded-xl bg-[#FFF5E4] px-2.5 py-1 text-xs font-extrabold text-[#B5650D] tabular-nums">
          缺材 {soldOutSet.size}
        </span>
      </header>

      {/* 上架私房新菜 */}
      <form onSubmit={(e) => void handleAddDish(e)} className="bistro-card p-4 space-y-3">
        <div className="text-sm font-extrabold text-[#3D261C] flex items-center gap-1.5">
          <Plus className="h-4 w-4 text-[#D9534F]" />
          加一道私房新菜
        </div>

        {/* 上传菜品封面（可选） */}
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-soft)] bg-[#FFF9F1] p-2.5">
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleSelectCover(e.target.files)}
          />
          {coverDraft ? (
            <div className="relative h-16 w-16 shrink-0 rounded-2xl overflow-hidden border border-[#EBD5BC] bg-white">
              <img src={coverDraft} alt="菜品封面预览" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setCoverDraft('')}
                aria-label="移除封面"
                className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#3D261C]/80 text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={processingCover}
              onClick={() => coverInputRef.current?.click()}
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border-1.5 border-dashed border-[#DFC7AF] bg-white text-[#8C705F] hover:border-[var(--primary)] hover:text-[var(--primary)] cursor-pointer active:scale-95 disabled:opacity-60"
            >
              {processingCover ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  <Camera className="h-5 w-5" />
                  <span className="text-[10px] font-extrabold">传封面</span>
                </>
              )}
            </button>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-xs font-extrabold text-[#3D261C]">菜品封面（可选）</div>
            <p className="text-[11px] font-semibold text-[#8C705F] leading-snug">
              {coverDraft
                ? '已自动裁切压缩为方图，上架后会同步展示给全家人'
                : '支持从相册选图或拍照，不上传则自动配默认手绘封面'}
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={processingCover}
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#EBD5BC] px-2.5 py-1 text-[11px] font-extrabold text-[#5D4336] hover:border-[var(--primary)] hover:text-[var(--primary)] cursor-pointer active:scale-95 disabled:opacity-60"
              >
                <Camera className="h-3 w-3" />
                {processingCover ? '处理中...' : coverDraft ? '更换封面' : '上传封面'}
              </button>
              {coverDraft && (
                <button
                  type="button"
                  onClick={() => setCoverDraft('')}
                  className="text-[11px] font-bold text-[#9A7F6E] hover:text-[#D9534F] cursor-pointer"
                >
                  恢复默认
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder="菜名（如：糖醋排骨）"
            className="rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
          <div className="flex gap-1.5">
            {DISH_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCatDraft(c)}
                className={`flex-1 rounded-xl py-2 text-xs font-extrabold cursor-pointer ${
                  catDraft === c
                    ? 'bg-[#3D261C] text-white'
                    : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={descDraft}
            onChange={(e) => setDescDraft(e.target.value)}
            placeholder="一句话流口水简介（可选）"
            className="flex-1 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
          <div className="flex items-center gap-1.5 shrink-0">
            {(
              [
                [0, '不辣'],
                [1, '微辣'],
                [2, '重辣'],
              ] as Array<[0 | 1 | 2, string]>
            ).map(([lv, label]) => (
              <button
                key={lv}
                type="button"
                onClick={() => setSpicyDraft(lv)}
                className={`rounded-xl px-2.5 py-2 text-[11px] font-bold cursor-pointer ${
                  spicyDraft === lv
                    ? 'bg-[#D9534F] text-white'
                    : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="submit"
              disabled={adding || processingCover}
              className="bistro-btn-primary px-4 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              {adding ? '上架中' : '上架'}
            </button>
          </div>
        </div>

        {/* 可选折叠：顺手录入私房做法 */}
        <div className="pt-1 border-t border-[var(--border-soft)]">
          <button
            type="button"
            onClick={() => setShowRecipeFields((v) => !v)}
            className="w-full pt-1.5 flex items-center justify-between text-xs font-extrabold text-[#8C5B32] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <ChefHat className="h-3.5 w-3.5 text-[#D9534F]" />
              添加私房做法（可选，点开菜品详情可见）
            </span>
            {showRecipeFields ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showRecipeFields && (
            <div className="mt-2.5 space-y-2">
              <input
                type="text"
                value={prepDraft}
                onChange={(e) => setPrepDraft(e.target.value)}
                placeholder="预计耗时（如：20 分钟）"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
              />
              <textarea
                rows={2}
                value={ingDraft}
                onChange={(e) => setIngDraft(e.target.value)}
                placeholder="准备食材（用逗号、顿号或换行分隔，如：排骨 500克、冰糖 20克、陈醋 3勺）"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)] resize-y"
              />
              <textarea
                rows={3}
                value={stepsDraft}
                onChange={(e) => setStepsDraft(e.target.value)}
                placeholder={'制作步骤（每行一步）\n1. 排骨冷水焯水洗净\n2. 炒糖色下排骨翻炒加醋焖熟收汁'}
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] leading-relaxed outline-none focus:border-[var(--primary)] resize-y"
              />
              <input
                type="text"
                value={tipDraft}
                onChange={(e) => setTipDraft(e.target.value)}
                placeholder="大厨小贴士（可选）"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
              />
            </div>
          )}
        </div>
      </form>

      {/* 菜品上下架开关 */}
      <section className="space-y-2.5">
        <input
          ref={editCoverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleReplaceDishCover(e.target.files)}
        />
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {(['全部', ...DISH_CATEGORIES] as Array<'全部' | DishCategory>).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setSelectedCat(c)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
                selectedCat === c
                  ? 'bg-[#3D261C] text-white'
                  : 'bg-white text-[#7D6354] border border-[var(--border-soft)]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filtered.map((dish) => {
            const soldOut = soldOutSet.has(dish.id);
            return (
              <div
                key={dish.id}
                className={`bistro-card p-3 flex items-center justify-between gap-2.5 ${
                  soldOut ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={dish.cover}
                    alt={dish.name}
                    className="h-12 w-12 rounded-xl object-cover shrink-0 bg-[#FFF3E4]"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold text-[#3D261C] truncate">
                        {dish.name}
                      </span>
                      <span className="rounded-md bg-[#FFF5E4] px-1.5 py-0.5 text-[10px] font-bold text-[#B5650D] shrink-0">
                        {dish.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8C705F] truncate">{dish.desc}</div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {dish.isCustom && (
                    <>
                      <button
                        type="button"
                        disabled={updatingDishId === dish.id}
                        onClick={() => {
                          editCoverTargetIdRef.current = dish.id;
                          editCoverInputRef.current?.click();
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-xl text-[#9A7F6E] hover:text-[#B5650D] cursor-pointer disabled:opacity-50"
                        aria-label={`更换 ${dish.name} 封面`}
                        title="更换封面"
                      >
                        {updatingDishId === dish.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Camera className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeCustomDish(dish.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-xl text-[#9A7F6E] hover:text-[#D9534F] cursor-pointer"
                        aria-label={`删除 ${dish.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleSoldOut(dish.id)}
                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-extrabold cursor-pointer ${
                      soldOut
                        ? 'bg-[#F2E9DF] text-[#7D6354]'
                        : 'bg-[#E8F9F0] text-[#217D53] border border-[#B5E8CE]'
                    }`}
                  >
                    {soldOut ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {soldOut ? '缺食材' : '可点'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
