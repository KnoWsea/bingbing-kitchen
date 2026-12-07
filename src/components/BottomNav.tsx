import React from 'react';
import { ChefHat, ClipboardList, Settings, UtensilsCrossed } from 'lucide-react';
import { PetMascot } from './PetMascot';

export type KitchenTab = 'menu' | 'orders' | 'kitchen' | 'settings';

interface BottomNavProps {
  activeTab: KitchenTab;
  onChange: (tab: KitchenTab) => void;
  pendingCount: number;
  hasUpdateDot?: boolean;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChange,
  pendingCount,
  hasUpdateDot = false,
}) => {
  const tabs: Array<{ key: KitchenTab; label: string; icon: React.ReactNode; badge?: number; dot?: boolean }> = [
    { key: 'menu', label: '点菜', icon: <UtensilsCrossed className="h-5 w-5" strokeWidth={2.2} /> },
    {
      key: 'orders',
      label: '订单',
      icon: <ClipboardList className="h-5 w-5" strokeWidth={2.2} />,
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    { key: 'kitchen', label: '后厨', icon: <ChefHat className="h-5 w-5" strokeWidth={2.2} /> },
    { key: 'settings', label: '设置', icon: <Settings className="h-5 w-5" strokeWidth={2.2} />, dot: hasUpdateDot },
  ];

  return (
    <>
      <nav
        className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-soft)] bg-white/95 backdrop-blur-md safe-bottom"
        aria-label="底部主导航"
      >
        <div className="mx-auto flex max-w-md items-center justify-around gap-1 px-2 pt-2 pb-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChange(tab.key)}
                className={`relative flex flex-1 min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--primary-soft)] text-[var(--primary)] font-extrabold'
                    : 'text-[#7D6354] hover:bg-[var(--bg-warm)] font-semibold'
                }`}
              >
                <div className="relative">
                  {tab.icon}
                  {tab.badge !== undefined && (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D9534F] px-1 text-[10px] font-extrabold text-white tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                  {tab.dot && tab.badge === undefined && (
                    <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#D9534F] ring-2 ring-white" />
                  )}
                </div>
                <span className="text-[11px] leading-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <aside
        className="hidden md:flex fixed left-4 top-4 bottom-4 z-40 w-48 lg:w-56 flex-col justify-between rounded-[28px] border border-[var(--border-soft)] bg-white/95 backdrop-blur-md p-4 shadow-[0_8px_24px_rgba(122,74,42,0.08)]"
        aria-label="平板主导航"
      >
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-1 pt-1">
            <div className="flex h-12 w-16 items-center justify-center rounded-2xl bg-[#FFF9F1] border border-[var(--border-soft)] p-1 shrink-0">
              <PetMascot variant="duo" className="h-9 w-[52px]" />
            </div>
            <div className="min-w-0">
              <div className="text-base font-extrabold text-[#3D261C] truncate">饼饼小厨房</div>
              <div className="text-[11px] font-bold text-[#9A7F6E]">搞搞 &amp; 九月营业中</div>
            </div>
          </div>

          <div className="space-y-1.5">
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onChange(tab.key)}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-3 text-sm transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-dark)] font-extrabold'
                      : 'text-[#7D6354] hover:bg-[var(--bg-warm)] font-bold'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {tab.icon}
                    <span>{tab.label}</span>
                  </div>
                  {tab.badge !== undefined && (
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#D9534F] px-1.5 text-[11px] font-extrabold text-white tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                  {tab.dot && tab.badge === undefined && (
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D9534F]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </>
  );
};
