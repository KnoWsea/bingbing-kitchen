import type { CloudSyncConfig, KitchenAuthConfig, KitchenAuthSession } from '../types';
import { cleanToken, DEFAULT_ORDER_REPO, normalizeRepoSlug } from './syncService';

/**
 * 饼饼小厨房强制 Token 账号门禁服务：
 * - 密码哈希算法与「丢丢背诵」「四宝影院」完全一致（ldd-v1 SHA-256 × 1500）
 * - 支持用同一套家庭 GitHub Token（或 BBK1:/LDD1:/JYC1: 邀请链接）验证私有仓库权限后登录/注册
 * - 优先识别共用家庭账号仓 KnoWsea/wenzhi-memo-sync（可直接用背诵/影院原账号登录），
 *   若 Token 仅授权了订单仓 KnoWsea/bingbing-kitchen-orders 则自动落盘到订单仓 kitchen/<usernameKey>.json
 * - 绝不覆盖丢丢背诵 users/ 或四宝影院 cinema/ 数据
 */
export const DEFAULT_FAMILY_AUTH_REPO = 'KnoWsea/wenzhi-memo-sync';
const SYNC_BRANCH = 'main';
const AUTH_CFG_KEY = 'bbk_auth_cfg_v1';
const AUTH_SESSION_KEY = 'bbk_auth_session_v1';

interface CloudAuthRecord {
  schemaVersion?: number;
  username?: string;
  usernameKey?: string;
  passwordSalt?: string;
  passwordHash?: string;
  createdAt?: number;
  updatedAt?: number;
}

// ============================================================
// 纯 TypeScript 标准 SHA-256（与丢丢背诵 / 四宝影院 100% 一致）
// ============================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(input: string): string {
  const data = new TextEncoder().encode(input);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hashPassword(password: string, salt: string): string {
  let acc = sha256Hex(`ldd-v1:${salt}:${password}`);
  for (let i = 0; i < 1500; i++) {
    acc = sha256Hex(`${acc}:${salt}:${i}`);
  }
  return `v1:${acc}`;
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  if (!salt || !storedHash) return false;
  if (storedHash.startsWith('v1:')) {
    return hashPassword(password, salt) === storedHash;
  }
  // 兼容极少数测试阶段写入的旧版 ldd-v1 哈希
  if (storedHash.startsWith('ldd-v1:')) {
    let digest = sha256Hex(`${salt}:${password}:wenzhi-memo-v1`);
    for (let i = 0; i < 1500; i++) {
      digest = sha256Hex(`${digest}:${salt}`);
    }
    return `ldd-v1:${digest}` === storedHash;
  }
  return false;
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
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

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return base64ToUtf8(padded);
}

export function normalizeUsername(raw: string): { display: string; key: string } {
  const display = raw.trim();
  if (display.length < 2 || display.length > 20) {
    throw new Error('用户名长度需为 2~20 个字符');
  }
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]+$/.test(display)) {
    throw new Error('用户名仅支持中文、字母、数字、下划线或短横线');
  }
  return { display, key: display.toLowerCase() };
}

export interface ParsedAuthTokenInput {
  token: string;
  authRepoHint?: string;
  orderRepoHint?: string;
  dinerName?: string;
}

/**
 * 兼容解析：
 * - 饼饼小厨房邀请链接 / BBK1:...
 * - 老丢丢背诵邀请链接 / LDD1:...
 * - 四宝影院邀请链接 / JYC1:...
 * - 原始 GitHub Token（github_pat_ / ghp_ 开头）
 */
export function parseKitchenAuthInput(raw: string): ParsedAuthTokenInput | null {
  let text = (raw || '').trim();
  if (!text) return null;

  const paramMatch = text.match(/(?:setup|sync)=([^&#\s]+)/i);
  if (paramMatch) {
    try {
      text = decodeURIComponent(paramMatch[1]).trim();
    } catch {
      text = paramMatch[1].trim();
    }
  }

  // 1. BBK1:...
  const bbkIdx = text.indexOf('BBK1:');
  if (bbkIdx >= 0) {
    const code = text.slice(bbkIdx + 5).split(/[\s&#]/)[0];
    try {
      const parsed = JSON.parse(fromBase64Url(code)) as {
        sync?: { repo?: string; token?: string };
        dinerName?: string;
      };
      if (parsed?.sync?.token) {
        return {
          token: cleanToken(parsed.sync.token),
          orderRepoHint: parsed.sync.repo ? normalizeRepoSlug(parsed.sync.repo) : DEFAULT_ORDER_REPO,
          dinerName: parsed.dinerName,
        };
      }
    } catch {
      return null;
    }
  }

  // 2. LDD1:...
  const lddIdx = text.indexOf('LDD1:');
  if (lddIdx >= 0) {
    const code = text.slice(lddIdx + 5).split(/[\s&#]/)[0];
    try {
      const parsed = JSON.parse(fromBase64Url(code)) as { r?: string; t?: string; repo?: string; token?: string };
      const tok = cleanToken(parsed?.t || parsed?.token || '');
      if (tok) {
        return {
          token: tok,
          authRepoHint: normalizeRepoSlug(parsed?.r || parsed?.repo || DEFAULT_FAMILY_AUTH_REPO),
        };
      }
    } catch {
      return null;
    }
  }

  // 3. JYC1:...
  const jycIdx = text.indexOf('JYC1:');
  if (jycIdx >= 0) {
    const code = text.slice(jycIdx + 5).split(/[\s&#]/)[0];
    try {
      const parsed = JSON.parse(fromBase64Url(code)) as { syncRepo?: string; syncToken?: string };
      if (parsed?.syncToken) {
        return {
          token: cleanToken(parsed.syncToken),
          authRepoHint: normalizeRepoSlug(parsed.syncRepo || DEFAULT_FAMILY_AUTH_REPO),
        };
      }
    } catch {
      return null;
    }
  }

  // 4. 原始 GitHub Token
  const cleaned = cleanToken(text);
  if (/^(github_pat_|ghp_|gho_|ghu_|ghs_)[A-Za-z0-9_]{12,}$/i.test(cleaned)) {
    return { token: cleaned };
  }
  return null;
}

async function probeRepoWritable(repo: string, token: string): Promise<'ok' | 'unauthorized' | 'no_access' | 'readonly'> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });
  } catch {
    throw new Error('连不上 GitHub API，请检查网络后重试');
  }
  if (res.status === 401) return 'unauthorized';
  if (!res.ok) return 'no_access';
  const info = (await res.json().catch(() => null)) as { permissions?: { push?: boolean } } | null;
  if (info?.permissions && info.permissions.push === false) return 'readonly';
  return 'ok';
}

/**
 * 校验 Token 对私有家庭仓库的真实权限：
 * - 优先使用共享账号仓（KnoWsea/wenzhi-memo-sync）实现三端账号互通
 * - 若该 Token 仅授权了小厨房订单仓（KnoWsea/bingbing-kitchen-orders），则自动使用订单仓存储账号
 * - 同时探测订单仓可用性，一次激活顺带免填订单云同步
 */
export async function verifyAndResolveKitchenAuth(
  input: ParsedAuthTokenInput
): Promise<{ authConfig: KitchenAuthConfig; orderSyncConfig: CloudSyncConfig | null }> {
  const token = cleanToken(input.token);
  if (!token || !/^(github_pat_|ghp_|gho_|ghu_|ghs_)/i.test(token)) {
    throw new Error('Token 格式无效，请粘贴有效的家庭邀请链接或 GitHub Token');
  }

  const familyRepo = normalizeRepoSlug(input.authRepoHint || DEFAULT_FAMILY_AUTH_REPO);
  const orderRepo = normalizeRepoSlug(input.orderRepoHint || DEFAULT_ORDER_REPO);

  const [familyStatus, orderStatus] = await Promise.all([
    probeRepoWritable(familyRepo, token),
    orderRepo === familyRepo ? Promise.resolve<'ok' | 'unauthorized' | 'no_access' | 'readonly'>('no_access') : probeRepoWritable(orderRepo, token),
  ]);

  if (familyStatus === 'unauthorized' && orderStatus === 'unauthorized') {
    throw new Error('GitHub Token 无效或已过期（HTTP 401），请联系家人获取最新 Token');
  }

  if (familyStatus === 'ok') {
    return {
      authConfig: { authRepo: familyRepo, token, updatedAt: Date.now() },
      orderSyncConfig: orderStatus === 'ok' ? { repo: orderRepo, token } : null,
    };
  }

  if (orderStatus === 'ok') {
    return {
      authConfig: { authRepo: orderRepo, token, updatedAt: Date.now() },
      orderSyncConfig: { repo: orderRepo, token },
    };
  }

  if (familyStatus === 'readonly' || orderStatus === 'readonly') {
    throw new Error('该 Token 仅有只读权限，需要 Contents Read and write 权限');
  }
  throw new Error('该 Token 无权访问家庭私有仓库，无法注册或登录');
}

async function fetchJsonFile(
  repo: string,
  token: string,
  path: string
): Promise<{ data: CloudAuthRecord; sha: string } | null> {
  const res = await fetch(
    `https://api.github.com/repos/${repo}/contents/${path}?ref=${SYNC_BRANCH}&t=${Date.now()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    }
  );
  if (res.status === 404) return null;
  if (res.status === 401) throw new Error('Token 已失效，请重新粘贴家庭 Token');
  if (!res.ok) throw new Error(`读取账号失败 (HTTP ${res.status})`);
  const body = (await res.json()) as { content?: string; sha?: string };
  if (!body.content || !body.sha) return null;
  return { data: JSON.parse(base64ToUtf8(body.content)) as CloudAuthRecord, sha: body.sha };
}

async function writeJsonFile(
  repo: string,
  token: string,
  path: string,
  payload: CloudAuthRecord,
  sha: string | null,
  message: string
): Promise<void> {
  const body: Record<string, unknown> = {
    message,
    content: utf8ToBase64(JSON.stringify(payload, null, 2)),
    branch: SYNC_BRANCH,
  };
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${path}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`保存账号失败 (HTTP ${res.status})`);
  }
}

async function findExistingAccountRecord(
  cfg: KitchenAuthConfig,
  usernameKey: string
): Promise<{ path: string; data: CloudAuthRecord; sha: string } | null> {
  const candidates = [
    `kitchen/${usernameKey}.json`,
    `users/${usernameKey}.json`,
    `cinema/${usernameKey}.json`,
  ];
  for (const path of candidates) {
    const found = await fetchJsonFile(cfg.authRepo, cfg.token, path);
    if (found && found.data.passwordSalt && found.data.passwordHash) {
      return { path, ...found };
    }
  }
  return null;
}

export async function loginKitchenAccount(
  cfg: KitchenAuthConfig,
  rawUsername: string,
  password: string
): Promise<KitchenAuthSession> {
  const { display, key } = normalizeUsername(rawUsername);
  if (!password) throw new Error('请输入密码');

  const existing = await findExistingAccountRecord(cfg, key);
  if (!existing) {
    throw new Error(`账号「${display}」不存在，请先切换为「注册账号」`);
  }
  if (!verifyPassword(password, existing.data.passwordSalt!, existing.data.passwordHash!)) {
    throw new Error('密码不正确，请重试');
  }

  return {
    username: existing.data.username || display,
    usernameKey: key,
    authRepo: cfg.authRepo,
    loggedInAt: Date.now(),
  };
}

export async function registerKitchenAccount(
  cfg: KitchenAuthConfig,
  rawUsername: string,
  password: string
): Promise<KitchenAuthSession> {
  const { display, key } = normalizeUsername(rawUsername);
  if (!password || password.length < 4) {
    throw new Error('密码至少需要 4 位字符');
  }

  const existing = await findExistingAccountRecord(cfg, key);
  if (existing) {
    // 若该用户名已在背诵/影院注册过，校验密码一致则直接关联登录，避免重复报错困扰家人
    if (verifyPassword(password, existing.data.passwordSalt!, existing.data.passwordHash!)) {
      return {
        username: existing.data.username || display,
        usernameKey: key,
        authRepo: cfg.authRepo,
        loggedInAt: Date.now(),
      };
    }
    throw new Error(`账号「${display}」已存在，请直接切换到「登录」并输入原密码`);
  }

  const salt = generateSalt();
  const hash = hashPassword(password, salt);
  const now = Date.now();
  const record: CloudAuthRecord = {
    schemaVersion: 1,
    username: display,
    usernameKey: key,
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: now,
    updatedAt: now,
  };
  await writeJsonFile(
    cfg.authRepo,
    cfg.token,
    `kitchen/${key}.json`,
    record,
    null,
    `kitchen-auth: register ${key}`
  );

  return {
    username: display,
    usernameKey: key,
    authRepo: cfg.authRepo,
    loggedInAt: now,
  };
}

export function loadKitchenAuthConfig(): KitchenAuthConfig | null {
  try {
    const raw = localStorage.getItem(AUTH_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KitchenAuthConfig;
    return parsed?.token && parsed?.authRepo ? parsed : null;
  } catch {
    return null;
  }
}

export function saveKitchenAuthConfig(cfg: KitchenAuthConfig | null): void {
  try {
    if (!cfg) localStorage.removeItem(AUTH_CFG_KEY);
    else localStorage.setItem(AUTH_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function loadKitchenAuthSession(): KitchenAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KitchenAuthSession;
    return parsed?.username && parsed?.usernameKey ? parsed : null;
  } catch {
    return null;
  }
}

export function saveKitchenAuthSession(session: KitchenAuthSession | null): void {
  try {
    if (!session) localStorage.removeItem(AUTH_SESSION_KEY);
    else localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}
