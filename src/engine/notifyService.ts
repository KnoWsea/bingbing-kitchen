import type { CloudSyncConfig, KitchenOrder, PushResult, WechatPushConfig } from '../types';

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
  lines.push(`点开接单：${KITCHEN_PWA_URL}`);
  return lines.join('\n');
}

function buildOrderHtml(order: KitchenOrder): string {
  const dishRows = order.items
    .map(
      (i) =>
        `<li style="margin:4px 0;"><b>${i.name}</b> × ${i.qty} <span style="color:#888;font-size:12px;">(${i.category})</span></li>`
    )
    .join('');
  const flavors = order.flavorTags.length > 0 ? `<p><b>口味偏好：</b>${order.flavorTags.join('、')}</p>` : '';
  const note = order.note.trim() ? `<p><b>给大厨留言：</b>${order.note.trim()}</p>` : '';
  return `
    <div style="font-family:sans-serif;line-height:1.7;color:#3D261C;">
      <h3 style="color:#D9534F;margin:0 0 8px;">饼饼小厨房来新单啦！</h3>
      <p style="margin:4px 0;"><b>点菜人：</b>${order.dinerName} &nbsp;|&nbsp; <b>用餐：</b>${order.mealTime}</p>
      <ul style="padding-left:18px;margin:8px 0;">${dishRows}</ul>
      ${flavors}
      ${note}
      <p style="margin-top:12px;"><a href="${KITCHEN_PWA_URL}" style="color:#D9534F;font-weight:bold;">点此打开饼饼小厨房接单 →</a></p>
    </div>
  `.trim();
}

export function buildOrderCancelWechatText(order: KitchenOrder): string {
  const dishSummary = order.items
    .map((i) => (i.qty > 1 ? `${i.name}×${i.qty}` : i.name))
    .join('、');
  return [
    `❌ 【饼饼小厨房 · 订单已取消】`,
    `点菜人：${order.dinerName}`,
    `原用餐时间：${order.mealTime}`,
    `取消时间：${formatOrderTime(order.cancelledAt || Date.now())}`,
    `原菜品：${dishSummary}`,
    `大厨不用准备这单啦～`,
  ].join('\n');
}

function buildOrderCancelHtml(order: KitchenOrder): string {
  const dishRows = order.items
    .map((i) => `<li style="margin:4px 0;"><b>${i.name}</b> × ${i.qty}</li>`)
    .join('');
  return `
    <div style="font-family:sans-serif;line-height:1.7;color:#3D261C;">
      <h3 style="color:#9A7F6E;margin:0 0 8px;">❌ 点单已取消</h3>
      <p style="margin:4px 0;"><b>点菜人：</b>${order.dinerName} &nbsp;|&nbsp; <b>原用餐：</b>${order.mealTime}</p>
      <ul style="padding-left:18px;margin:8px 0;color:#7D6354;">${dishRows}</ul>
      <p style="margin-top:10px;color:#7D6354;">大厨不用准备这单啦～</p>
    </div>
  `.trim();
}

async function postWechatNotification(
  cfg: WechatPushConfig,
  title: string,
  plain: string,
  html: string,
  successText: string
): Promise<PushResult> {
  const token = cfg.token.trim();
  if (cfg.provider === 'none' || !token) {
    return { channel: '云端微信直推', ok: false, detail: '未配置云端推送' };
  }

  try {
    if (cfg.provider === 'pushplus') {
      const res = await fetch('https://www.pushplus.plus/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          title,
          content: html,
          template: 'html',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { code?: number; msg?: string };
      if (res.ok && data.code === 200) {
        return { channel: 'PushPlus 微信推送', ok: true, detail: successText };
      }
      return { channel: 'PushPlus 微信推送', ok: false, detail: data.msg || `HTTP ${res.status}` };
    }

    if (cfg.provider === 'wxpusher') {
      const uid = (cfg.wxpusherUid || '').trim();
      if (!uid) {
        return { channel: 'WxPusher 微信推送', ok: false, detail: '缺少接收人 UID（UID_xxxx）' };
      }
      const res = await fetch('https://wxpusher.zjiecode.com/api/send/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appToken: token,
          content: html,
          summary: title,
          contentType: 2,
          uids: [uid],
          url: KITCHEN_PWA_URL,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { code?: number; msg?: string };
      if (res.ok && data.code === 1000) {
        return { channel: 'WxPusher 微信推送', ok: true, detail: successText };
      }
      return { channel: 'WxPusher 微信推送', ok: false, detail: data.msg || `HTTP ${res.status}` };
    }

    if (cfg.provider === 'serverchan') {
      const params = new URLSearchParams();
      params.set('title', title);
      params.set('desp', plain.replace(/\n/g, '\n\n'));
      const res = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(token)}.send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: params.toString(),
      });
      const data = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
      if (res.ok && data.code === 0) {
        return { channel: 'Server酱微信推送', ok: true, detail: successText };
      }
      return { channel: 'Server酱微信推送', ok: false, detail: data.message || `HTTP ${res.status}` };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络异常';
    return { channel: '云端微信直推', ok: false, detail: `请求失败：${msg}` };
  }

  return { channel: '云端微信直推', ok: false, detail: '未知推送通道' };
}

/**
 * 24 小时纯云端微信直推（支持 PushPlus / WxPusher / Server酱）
 */
export async function sendCloudWechatPush(
  cfg: WechatPushConfig,
  order: KitchenOrder
): Promise<PushResult> {
  const title = `${order.dinerName}点菜啦（${order.mealTime} · ${order.items.length}道）`;
  return postWechatNotification(cfg, title, buildOrderWechatText(order), buildOrderHtml(order), '已推送到饼饼微信');
}

export function buildOrderEditWechatText(order: KitchenOrder): string {
  const totalQty = order.items.reduce((s, i) => s + i.qty, 0);
  const lines: string[] = [
    `✏️ 【饼饼小厨房 · 点单已修改】`,
    `原下单人：${order.dinerName}${order.editedBy ? `（由 ${order.editedBy} 修改）` : ''}`,
    `用餐时间：${order.mealTime}`,
    `修改时间：${formatOrderTime(order.editedAt || Date.now())}`,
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
  lines.push(`查看最新点单：${KITCHEN_PWA_URL}`);
  return lines.join('\n');
}

function buildOrderEditHtml(order: KitchenOrder): string {
  const dishRows = order.items
    .map(
      (i) =>
        `<li style="margin:4px 0;"><b>${i.name}</b> × ${i.qty} <span style="color:#888;font-size:12px;">(${i.category})</span></li>`
    )
    .join('');
  const flavors = order.flavorTags.length > 0 ? `<p><b>口味偏好：</b>${order.flavorTags.join('、')}</p>` : '';
  const note = order.note.trim() ? `<p><b>给大厨留言：</b>${order.note.trim()}</p>` : '';
  return `
    <div style="font-family:sans-serif;line-height:1.7;color:#3D261C;">
      <h3 style="color:#E8922D;margin:0 0 8px;">✏️ 点单内容已修改</h3>
      <p style="margin:4px 0;"><b>下单人：</b>${order.dinerName}${order.editedBy ? `（${order.editedBy} 修改）` : ''} &nbsp;|&nbsp; <b>用餐：</b>${order.mealTime}</p>
      <ul style="padding-left:18px;margin:8px 0;">${dishRows}</ul>
      ${flavors}
      ${note}
      <p style="margin-top:12px;"><a href="${KITCHEN_PWA_URL}" style="color:#D9534F;font-weight:bold;">点此查看最新点单 →</a></p>
    </div>
  `.trim();
}

/**
 * 取消订单时同步发一条云端微信通知给厨师
 */
export async function sendCloudWechatCancelPush(
  cfg: WechatPushConfig,
  order: KitchenOrder
): Promise<PushResult> {
  const title = `❌ ${order.dinerName}取消了点单（${order.mealTime}）`;
  return postWechatNotification(
    cfg,
    title,
    buildOrderCancelWechatText(order),
    buildOrderCancelHtml(order),
    '取消通知已推送到饼饼微信'
  );
}

/**
 * 修改订单时同步发一条云端微信通知给厨师
 */
export async function sendCloudWechatEditPush(
  cfg: WechatPushConfig,
  order: KitchenOrder
): Promise<PushResult> {
  const who = order.editedBy || order.dinerName;
  const title = `✏️ ${who}修改了点单（${order.mealTime} · ${order.items.length}道）`;
  return postWechatNotification(
    cfg,
    title,
    buildOrderEditWechatText(order),
    buildOrderEditHtml(order),
    '修改通知已推送到饼饼微信'
  );
}

export interface KitchenInvitePayload {
  sync?: CloudSyncConfig;
  push?: WechatPushConfig;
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
 * 生成一键激活链接（直达网页版）
 */
export function buildKitchenInviteLink(payload: KitchenInvitePayload): string {
  const code = INVITE_PREFIX + toBase64Url(JSON.stringify(payload));
  return `${KITCHEN_PWA_URL}#setup=${encodeURIComponent(code)}`;
}

/**
 * 生成双端下载链接（Android APK + iOS 桌面版），若已配置推送/同步则自动附带免填配置
 */
export function buildKitchenDownloadLink(payload?: KitchenInvitePayload): string {
  if (payload && (payload.sync?.token || payload.push?.token)) {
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
  const hash = window.location.hash || '';
  const m = hash.match(/setup=([^&]+)/);
  if (!m) return null;
  try {
    const decoded = decodeURIComponent(m[1]);
    return decodeKitchenInviteCode(decoded);
  } catch {
    return null;
  }
}
