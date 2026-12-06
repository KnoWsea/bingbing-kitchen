import type { CloudSyncConfig, Dish, KitchenCloudState, KitchenOrder } from '../types';

export const DEFAULT_ORDER_REPO = 'KnoWsea/bingbing-kitchen-orders';
const STATE_FILE_PATH = 'kitchen-state.json';
const BRANCH = 'main';

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function apiHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };
}

export function mergeCloudStates(
  local: KitchenCloudState,
  remote: KitchenCloudState | null
): KitchenCloudState {
  if (!remote) return local;

  // 合并订单：同 ID 取 updatedAt 更新的一份（确保接单状态与 Hermes 通知时间戳不丢失）
  const orderMap = new Map<string, KitchenOrder>();
  for (const o of [...(remote.orders ?? []), ...(local.orders ?? [])]) {
    const prev = orderMap.get(o.id);
    if (!prev) {
      orderMap.set(o.id, o);
    } else {
      const newer = (o.updatedAt ?? o.createdAt) >= (prev.updatedAt ?? prev.createdAt) ? o : prev;
      const older = newer === o ? prev : o;
      orderMap.set(o.id, {
        ...newer,
        hermesNotifiedAt: newer.hermesNotifiedAt ?? older.hermesNotifiedAt,
      });
    }
  }
  const mergedOrders = Array.from(orderMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 120);

  // 售罄列表与自定义菜品按 updatedAt 较新者优先，自定义菜按 ID 合并防丢
  const dishMap = new Map<string, Dish>();
  for (const d of [...(remote.customDishes ?? []), ...(local.customDishes ?? [])]) {
    dishMap.set(d.id, d);
  }
  const soldOutIds =
    (local.updatedAt ?? 0) >= (remote.updatedAt ?? 0)
      ? local.soldOutIds ?? []
      : remote.soldOutIds ?? [];

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0, Date.now()),
    orders: mergedOrders,
    soldOutIds,
    customDishes: Array.from(dishMap.values()),
  };
}

export async function fetchKitchenCloudState(
  cfg: CloudSyncConfig
): Promise<{ state: KitchenCloudState | null; sha: string | null }> {
  const repo = cfg.repo.trim() || DEFAULT_ORDER_REPO;
  const url = `https://api.github.com/repos/${repo}/contents/${STATE_FILE_PATH}?ref=${BRANCH}&t=${Date.now()}`;
  const res = await fetch(url, { headers: apiHeaders(cfg.token), cache: 'no-store' });
  if (res.status === 404) {
    return { state: null, sha: null };
  }
  if (!res.ok) {
    throw new Error(`云订单读取失败 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { content?: string; sha?: string };
  if (!data.content) return { state: null, sha: data.sha ?? null };
  const parsed = JSON.parse(base64ToUtf8(data.content)) as KitchenCloudState;
  return { state: parsed, sha: data.sha ?? null };
}

export async function pushKitchenCloudState(
  cfg: CloudSyncConfig,
  localState: KitchenCloudState,
  commitMessage = 'kitchen: sync order state'
): Promise<KitchenCloudState> {
  const repo = cfg.repo.trim() || DEFAULT_ORDER_REPO;
  const url = `https://api.github.com/repos/${repo}/contents/${STATE_FILE_PATH}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    const { state: remoteState, sha } = await fetchKitchenCloudState(cfg);
    const merged = mergeCloudStates(localState, remoteState);
    const body: Record<string, unknown> = {
      message: commitMessage,
      content: utf8ToBase64(JSON.stringify(merged, null, 2)),
      branch: BRANCH,
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(url, {
      method: 'PUT',
      headers: apiHeaders(cfg.token),
      body: JSON.stringify(body),
    });
    if (putRes.ok) {
      return merged;
    }
    if (putRes.status === 409 && attempt < 2) {
      continue;
    }
    throw new Error(`云订单写入失败 (HTTP ${putRes.status})`);
  }
  throw new Error('云订单同步冲突，请重试');
}

export async function verifyKitchenRepoAccess(cfg: CloudSyncConfig): Promise<string> {
  const repo = cfg.repo.trim() || DEFAULT_ORDER_REPO;
  const res = await fetch(`https://api.github.com/repos/${repo}`, {
    headers: apiHeaders(cfg.token),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`无法访问云订单仓库 ${repo} (HTTP ${res.status})`);
  }
  return repo;
}
