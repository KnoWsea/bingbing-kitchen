import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { DISH_CATEGORIES } from '../data/menu';
import { useKitchen } from '../store/useKitchenStore';
import type { DishCategory } from '../types';

export const KitchenManagePage: React.FC = () => {
  const { dishes, soldOutSet, toggleSoldOut, addCustomDish, removeCustomDish, showToast } =
    useKitchen();

  const [selectedCat, setSelectedCat] = useState<'全部' | DishCategory>('全部');
  const [nameDraft, setNameDraft] = useState('');
  const [catDraft, setCatDraft] = useState<DishCategory>('小荤');
  const [descDraft, setDescDraft] = useState('');
  const [spicyDraft, setSpicyDraft] = useState<0 | 1 | 2>(0);
  const [adding, setAdding] = useState(false);

  const filtered = useMemo(
    () =>
      selectedCat === '全部' ? dishes : dishes.filter((d) => d.category === selectedCat),
    [dishes, selectedCat]
  );

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) {
      showToast('请输入新菜名字');
      return;
    }
    setAdding(true);
    try {
      await addCustomDish({
        name: nameDraft.trim(),
        category: catDraft,
        desc: descDraft.trim(),
        spicy: spicyDraft,
      });
      setNameDraft('');
      setDescDraft('');
      setSpicyDraft(0);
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
              disabled={adding}
              className="bistro-btn-primary px-4 py-2 text-xs font-extrabold"
            >
              上架
            </button>
          </div>
        </div>
      </form>

      {/* 菜品上下架开关 */}
      <section className="space-y-2.5">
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
                    <button
                      type="button"
                      onClick={() => void removeCustomDish(dish.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-xl text-[#9A7F6E] hover:text-[#D9534F] cursor-pointer"
                      aria-label={`删除 ${dish.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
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
