import type { KitchenOrder } from '../types';

export const MEAL_PERIODS = ['早餐', '午餐', '晚餐', '夜宵'] as const;
export type MealPeriod = (typeof MEAL_PERIODS)[number];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 超过用餐时间 3 小时后自动显示为已完成 */
export const AUTO_COMPLETE_AFTER_MS = 3 * 60 * 60 * 1000;

const PERIOD_CLOCK: Record<MealPeriod, { hour: number; minute: number }> = {
  早餐: { hour: 8, minute: 30 },
  午餐: { hour: 12, minute: 30 },
  晚餐: { hour: 18, minute: 30 },
  夜宵: { hour: 22, minute: 0 },
};

export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(offsetDays: number, baseDate = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return toLocalIsoDate(d);
}

export function getDefaultMealSlot(): { date: string; period: MealPeriod } {
  const now = new Date();
  const h = now.getHours();
  if (h < 10) return { date: addDaysIso(0, now), period: '午餐' };
  if (h < 20) return { date: addDaysIso(0, now), period: '晚餐' };
  return { date: addDaysIso(1, now), period: '午餐' };
}

export function formatCalendarMealTime(isoDate: string, period: MealPeriod): string {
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

export function detectPeriodFromText(mealTime: string): MealPeriod {
  if (mealTime.includes('早餐') || mealTime.includes('早饭')) return '早餐';
  if (mealTime.includes('午餐') || mealTime.includes('中午') || mealTime.includes('午饭')) return '午餐';
  if (mealTime.includes('夜宵') || mealTime.includes('宵夜')) return '夜宵';
  return '晚餐';
}

export function computeMealTimestamp(isoDate: string, period: MealPeriod): number | undefined {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return undefined;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const clock = PERIOD_CLOCK[period] ?? PERIOD_CLOCK.晚餐;
  const dt = new Date(year, month - 1, day, clock.hour, clock.minute, 0, 0);
  return Number.isNaN(dt.getTime()) ? undefined : dt.getTime();
}

export function parseMealTimeToSlot(mealTime: string, referenceTs?: number): { date: string; period: MealPeriod } {
  const ref = referenceTs ? new Date(referenceTs) : new Date();
  const period = detectPeriodFromText(mealTime);
  const dm = mealTime.match(/(\d{1,2})月(\d{1,2})日/);
  if (dm) {
    const month = parseInt(dm[1], 10);
    const day = parseInt(dm[2], 10);
    let year = ref.getFullYear();
    // 跨年处理（例如 12 月下单选次年 1 月）
    if (month < ref.getMonth() + 1 - 6) year += 1;
    else if (month > ref.getMonth() + 1 + 6) year -= 1;
    const candidate = new Date(year, month - 1, day, 12, 0, 0);
    if (!Number.isNaN(candidate.getTime())) {
      return { date: toLocalIsoDate(candidate), period };
    }
  }
  if (mealTime.includes('明天')) return { date: addDaysIso(1, ref), period };
  if (mealTime.includes('后天')) return { date: addDaysIso(2, ref), period };
  return { date: addDaysIso(0, ref), period };
}

export function resolveOrderMealTimestamp(order: KitchenOrder): number | null {
  if (typeof order.mealTimestamp === 'number' && Number.isFinite(order.mealTimestamp) && order.mealTimestamp > 0) {
    return order.mealTimestamp;
  }
  const slot = parseMealTimeToSlot(order.mealTime || '', order.createdAt);
  const ts = computeMealTimestamp(slot.date, slot.period);
  return ts ?? null;
}

export function isOrderAutoCompleted(order: KitchenOrder, now = Date.now()): boolean {
  if (order.status === 'cancelled' || order.status === 'done' || order.review) return false;
  const mealTs = resolveOrderMealTimestamp(order);
  if (mealTs === null) return false;
  return now >= mealTs + AUTO_COMPLETE_AFTER_MS;
}

export function getEffectiveOrderStatus(
  order: KitchenOrder,
  now = Date.now()
): 'cancelled' | 'done' | 'active' {
  if (order.status === 'cancelled') return 'cancelled';
  if (order.status === 'done' || Boolean(order.review) || isOrderAutoCompleted(order, now)) {
    return 'done';
  }
  return 'active';
}
