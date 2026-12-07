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

export function normalizeRepoSlug(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  return cleaned || DEFAULT_ORDER_REPO;
}

export function cleanToken(raw: string): string {
  return (raw || '').replace(/[\s"'“”‘’]+/g, '').trim();
}

function apiHeaders(token: string, hasBody = false): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${cleanToken(token)}`,
    Accept: 'application/vnd.github+json',
  };
  if (hasBody) {
    h['Content-Type'] = 'application/json';
  }
  return h;
}

export function mergeCloudStates(
  local: KitchenCloudState,
  remote: KitchenCloudState | null
): KitchenCloudState {
  if (!remote) return local;

  // 合并订单：尊重云端/本地最新清空水位线 clearedBefore，同 ID 取 updatedAt 更新的一份
  const clearedBefore = Math.max(local.clearedBefore ?? 0, remote.clearedBefore ?? 0);
  const orderMap = new Map<string, KitchenOrder>();
  for (const o of [...(remote.orders ?? []), ...(local.orders ?? [])]) {
    if (clearedBefore > 0 && (o.createdAt ?? 0) < clearedBefore) {
      continue;
    }
    const prev = orderMap.get(o.id);
    if (!prev) {
      orderMap.set(o.id, o);
    } else {
      const newer = (o.updatedAt ?? o.createdAt) >= (prev.updatedAt ?? prev.createdAt) ? o : prev;
      const older = newer === o ? prev : o;
      orderMap.set(o.id, {
        ...newer,
        mealTimestamp: newer.mealTimestamp ?? older.mealTimestamp,
        completedAt: newer.completedAt ?? older.completedAt,
        review: newer.review ?? older.review,
        hermesReviewNotifiedAt: newer.hermesReviewNotifiedAt ?? older.hermesReviewNotifiedAt,
        hermesNotifiedAt: newer.hermesNotifiedAt ?? older.hermesNotifiedAt,
        cancelledAt: newer.cancelledAt ?? older.cancelledAt,
        hermesCancelNotifiedAt: newer.hermesCancelNotifiedAt ?? older.hermesCancelNotifiedAt,
        editedAt: newer.editedAt ?? older.editedAt,
        editedBy: newer.editedBy ?? older.editedBy,
        hermesEditNotifiedAt: Math.max(
          newer.hermesEditNotifiedAt ?? 0,
          older.hermesEditNotifiedAt ?? 0
        ) || undefined,
      });
    }
  }
  const mergedOrders = Array.from(orderMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 120);

  // 售罄列表与自定义菜品按 updatedAt 较新者优先，自定义菜按 ID 合并防丢且支持更新封面同步
  const localNewer = (local.updatedAt ?? 0) >= (remote.updatedAt ?? 0);
  const dishMap = new Map<string, Dish>();
  const orderedCustom = localNewer
    ? [...(remote.customDishes ?? []), ...(local.customDishes ?? [])]
    : [...(local.customDishes ?? []), ...(remote.customDishes ?? [])];
  for (const d of orderedCustom) {
    dishMap.set(d.id, d);
  }
  const soldOutIds = localNewer ? local.soldOutIds ?? [] : remote.soldOutIds ?? [];
  const customRecipes = localNewer
    ? { ...(remote.customRecipes ?? {}), ...(local.customRecipes ?? {}) }
    : { ...(local.customRecipes ?? {}), ...(remote.customRecipes ?? {}) };

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0, Date.now()),
    ...(clearedBefore > 0 ? { clearedBefore } : {}),
    orders: mergedOrders,
    soldOutIds,
    customDishes: Array.from(dishMap.values()),
    ...(Object.keys(customRecipes).length > 0 ? { customRecipes } : {}),
  };
}

const lastShaByRepo = new Map<string, string>();

export async function fetchKitchenCloudState(
  cfg: CloudSyncConfig
): Promise<{ state: KitchenCloudState | null; sha: string | null }> {
  const repo = normalizeRepoSlug(cfg.repo);
  const url = `https://api.github.com/repos/${repo}/contents/${STATE_FILE_PATH}?ref=${BRANCH}&t=${Date.now()}`;
  const res = await fetch(url, { headers: apiHeaders(cfg.token, false), cache: 'no-store' });
  if (res.status === 404) {
    lastShaByRepo.delete(repo);
    return { state: null, sha: null };
  }
  if (!res.ok) {
    throw new Error(`云订单读取失败 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { content?: string; sha?: string };
  if (data.sha) {
    lastShaByRepo.set(repo, data.sha);
  }
  if (!data.content) return { state: null, sha: data.sha ?? null };
  const parsed = JSON.parse(base64ToUtf8(data.content)) as KitchenCloudState;
  return { state: parsed, sha: data.sha ?? null };
}

export async function pushKitchenCloudState(
  cfg: CloudSyncConfig,
  localState: KitchenCloudState,
  commitMessage = 'kitchen: sync order state'
): Promise<KitchenCloudState> {
  const repo = normalizeRepoSlug(cfg.repo);
  const url = `https://api.github.com/repos/${repo}/contents/${STATE_FILE_PATH}`;

  // 乐观单次 PUT：复用上次同步缓存的 sha，省去每次下单前串行 GET 拉整份文件的往返耗时；
  // 仅当多设备并发冲突（HTTP 409 / 422）时才回退 GET -> 合并 -> PUT 重试
  let optimisticSha: string | null = lastShaByRepo.get(repo) ?? null;

  for (let attempt = 0; attempt < 3; attempt++) {
    let payloadState = localState;
    let sha = optimisticSha;

    if (!sha || attempt > 0) {
      const fetched = await fetchKitchenCloudState(cfg);
      payloadState = mergeCloudStates(localState, fetched.state);
      sha = fetched.sha;
    }

    const body: Record<string, unknown> = {
      message: commitMessage,
      content: utf8ToBase64(JSON.stringify(payloadState)),
      branch: BRANCH,
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(url, {
      method: 'PUT',
      headers: apiHeaders(cfg.token, true),
      body: JSON.stringify(body),
    });
    if (putRes.ok) {
      try {
        const putData = (await putRes.json()) as { content?: { sha?: string } };
        if (putData?.content?.sha) {
          lastShaByRepo.set(repo, putData.content.sha);
        }
      } catch {
        // ignore parse error
      }
      return payloadState;
    }
    if ((putRes.status === 409 || putRes.status === 422) && attempt < 2) {
      optimisticSha = null;
      lastShaByRepo.delete(repo);
      continue;
    }
    throw new Error(`云订单写入失败 (HTTP ${putRes.status})`);
  }
  throw new Error('云订单同步冲突，请重试');
}

/**
 * 将压缩后的评价实拍图上传到私有订单仓 review-photos/ 目录，供 Hermes 微信桥接读取原图推送
 */
export async function uploadKitchenReviewPhoto(
  cfg: CloudSyncConfig,
  repoPath: string,
  base64Content: string,
  commitMessage = 'kitchen: upload review photo'
): Promise<string> {
  const repo = normalizeRepoSlug(cfg.repo);
  const cleanPath = repoPath.replace(/^\/+/, '');
  const url = `https://api.github.com/repos/${repo}/contents/${cleanPath}`;

  let sha: string | undefined;
  try {
    const checkRes = await fetch(`${url}?ref=${BRANCH}&t=${Date.now()}`, {
      headers: apiHeaders(cfg.token, false),
      cache: 'no-store',
    });
    if (checkRes.ok) {
      const existing = (await checkRes.json()) as { sha?: string };
      sha = existing.sha;
    }
  } catch {
    // ignore preflight check error
  }

  const body: Record<string, unknown> = {
    message: commitMessage,
    content: base64Content.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, ''),
    branch: BRANCH,
  };
  if (sha) body.sha = sha;

  const putRes = await fetch(url, {
    method: 'PUT',
    headers: apiHeaders(cfg.token, true),
    body: JSON.stringify(body),
  });
  if (!putRes.ok) {
    throw new Error(`评价图片上传失败 (HTTP ${putRes.status})`);
  }
  return cleanPath;
}

export async function verifyKitchenRepoAccess(cfg: CloudSyncConfig): Promise<string> {
  const repo = normalizeRepoSlug(cfg.repo);
  const tok = cleanToken(cfg.token);
  if (!tok) {
    throw new Error('请先粘贴 GitHub Token');
  }
  if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)/i.test(tok)) {
    throw new Error('Token 格式不对：请填 GitHub Token（github_pat_ 或 ghp_ 开头）');
  }
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: apiHeaders(tok, false),
      cache: 'no-store',
    });
  } catch {
    throw new Error('连不上 GitHub API，请检查手机网络后重试');
  }
  if (res.status === 401) {
    throw new Error('GitHub Token 无效或已过期（HTTP 401），请重新复制完整 Token');
  }
  if (res.status === 404) {
    throw new Error(`无权访问 ${repo}（HTTP 404）：请确认该 Token 勾选的是 bingbing-kitchen-orders 仓`);
  }
  if (res.status === 403) {
    throw new Error('Token 权限不足（HTTP 403）：请给 Contents 开启 Read and write');
  }
  if (!res.ok) {
    throw new Error(`无法访问订单仓 ${repo}（HTTP ${res.status}）`);
  }
  const info = (await res.json().catch(() => null)) as { permissions?: { push?: boolean } } | null;
  if (info?.permissions && info.permissions.push === false) {
    throw new Error('该 Token 仅有只读权限，请将 Contents 改为 Read and write');
  }
  return repo;
}
