import type { CloudSyncConfig, KitchenOrder } from '../types';

const INVITE_PREFIX = 'BBK1:';
export const KITCHEN_PWA_URL = 'https://knowsea.github.io/bingbing-kitchen/app/';
export const KITCHEN_DOWNLOAD_URL = 'https://knowsea.github.io/bingbing-kitchen/';

export function formatOrderTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/**
 * 生成适合直接发到微信的可爱点菜单小票文本
 */
export function buildOrderWechatText(order: KitchenOrder): string {
  const totalQty = order.items.reduce((s, i) => s + i.qty, 0);
  const lines: string[] = [
    `【饼饼小厨房 · 新点菜单】`,
    `点菜人：${order.dinerName}`,
    `用餐时间：${order.mealTime}`,
    `下单时间：${formatOrderTime(order.createdAt)}`,
    `——————————`,
  ];
  for (const item of order.items) {
    lines.push(`• ${item.name} × ${item.qty}（${item.category}）`);
  }
  lines.push(`——————————`);
  lines.push(`共 ${order.items.length} 道菜 / ${totalQty} 份`);
  if (order.flavorTags.length > 0) {
    lines.push(`口味偏好：${order.flavorTags.join('、')}`);
  }
  if (order.note.trim()) {
    lines.push(`给大厨留言：${order.note.trim()}`);
  }
  lines.push(`打开小厨房：${KITCHEN_PWA_URL}`);
  return lines.join('\n');
}

export interface KitchenInvitePayload {
  sync?: CloudSyncConfig;
  dinerName?: string;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * 生成双端下载链接（Android APK + iOS 桌面版），若已绑定云同步则自动附带免填配置
 */
export function buildKitchenDownloadLink(payload?: KitchenInvitePayload): string {
  if (payload?.sync?.token) {
    const code = INVITE_PREFIX + toBase64Url(JSON.stringify(payload));
    return `${KITCHEN_DOWNLOAD_URL}#setup=${encodeURIComponent(code)}`;
  }
  return KITCHEN_DOWNLOAD_URL;
}

export function decodeKitchenInviteCode(raw: string): KitchenInvitePayload | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(INVITE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(trimmed.slice(INVITE_PREFIX.length))) as KitchenInvitePayload;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function extractInviteFromLocation(): KitchenInvitePayload | null {
  if (typeof window === 'undefined') return null;
  const combined = `${window.location.hash || ''}&${window.location.search || ''}`;
  const m = combined.match(/setup=([^&#]+)/);
  if (!m) return null;
  try {
    const decoded = decodeURIComponent(m[1]);
    return decodeKitchenInviteCode(decoded);
  } catch {
    return null;
  }
}
