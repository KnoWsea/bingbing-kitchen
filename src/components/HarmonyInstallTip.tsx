import React, { useState } from 'react';
import { Smartphone, X } from 'lucide-react';

const DISMISS_KEY = 'bbk_harmony_tip_dismissed_v1';

function shouldShowHarmonyTip(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    if (localStorage.getItem(DISMISS_KEY) === '1') return false;
  } catch {
    // ignore
  }
  const ua = navigator.userAgent || '';
  const isHarmonyNext = /OpenHarmony|ArkWeb|HarmonyOS/i.test(ua) && !/Android/i.test(ua);
  if (!isHarmonyNext) return false;
  const isStandalone =
    Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean((navigator as { standalone?: boolean }).standalone);
  return !isStandalone;
}

/**
 * 仅在纯血鸿蒙（HarmonyOS 5/6）浏览器打开网页态时展示一次轻引导，
 * 提醒点华为浏览器菜单「添加至桌面」获得全屏桌面 App 体验
 */
export const HarmonyInstallTip: React.FC = () => {
  const [visible, setVisible] = useState<boolean>(() => shouldShowHarmonyTip());

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-md md:max-w-4xl px-3 pt-2 md:pl-56 lg:pl-64">
      <div className="rounded-2xl border border-[#B5E8CE] bg-[#E8F9F0] px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold text-[#1F7A50] shadow-xs">
        <div className="flex items-center gap-1.5 min-w-0 leading-snug">
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>
            鸿蒙桌面版：点华为浏览器底部菜单（∷）→「添加至桌面」，即可像 App 一样全屏点菜！
          </span>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="关闭鸿蒙桌面提示"
          className="shrink-0 rounded-full p-1 text-[#1F7A50]/70 hover:text-[#1F7A50] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
