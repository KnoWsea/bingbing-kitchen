import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const KITCHEN_APP_VERSION = '1.3.1';
export const KITCHEN_VERSION_CODE = 131;

export interface KitchenVersionManifest {
  appVersion: string;
  bundleVersion?: string;
  bundleUrl?: string;
  bundleUrls?: string[];
  androidDownloadUrls?: string[];
  releaseTitle?: string;
  releaseNotes?: string[];
}

export interface KitchenDownloadProgress {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  stage?: 'apk' | 'ota';
}

interface ApkUpdaterPlugin {
  downloadAndApplyWebBundle(options: {
    url?: string;
    urls?: string[];
    bundleVersion: string;
  }): Promise<{ status: 'applied'; bundleVersion: string }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: KitchenDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

const MANIFEST_URLS = [
  'https://knowsea.github.io/bingbing-kitchen/version.json',
  'https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/version.json',
  'https://gcore.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/version.json',
];

export function compareVersion(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export async function fetchKitchenManifest(): Promise<KitchenVersionManifest | null> {
  for (const base of MANIFEST_URLS) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 6500);
      const resp = await fetch(`${base}?t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as KitchenVersionManifest;
        if (data && (data.bundleVersion || data.appVersion)) {
          return data;
        }
      }
    } catch {
      // try next mirror
    }
  }
  return null;
}

export async function checkKitchenUpdateSilent(): Promise<{
  hasUpdate: boolean;
  remoteVersion: string;
  manifest: KitchenVersionManifest | null;
}> {
  const manifest = await fetchKitchenManifest();
  if (!manifest) {
    return { hasUpdate: false, remoteVersion: KITCHEN_APP_VERSION, manifest: null };
  }
  const remoteVersion = manifest.bundleVersion || manifest.appVersion;
  return {
    hasUpdate: compareVersion(remoteVersion, KITCHEN_APP_VERSION) > 0,
    remoteVersion,
    manifest,
  };
}

export async function applyKitchenUpdate(
  manifest: KitchenVersionManifest,
  onProgress?: (p: KitchenDownloadProgress) => void
): Promise<{ updated: boolean; message: string }> {
  const remoteVer = manifest.bundleVersion || manifest.appVersion;

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ApkUpdater') && manifest.bundleUrls?.length) {
    let listener: PluginListenerHandle | null = null;
    try {
      if (onProgress) {
        listener = await ApkUpdater.addListener('downloadProgress', onProgress);
      }
      await ApkUpdater.downloadAndApplyWebBundle({
        urls: manifest.bundleUrls,
        bundleVersion: remoteVer,
      });
      return { updated: true, message: `已更新至 v${remoteVer}，即将自动刷新！` };
    } finally {
      if (listener) await listener.remove();
    }
  }

  // Web / iOS PWA 直接清理缓存并刷新拿最新版
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
  }
  await fetch('./index.html', { cache: 'reload' }).catch(() => {});
  window.location.reload();
  return { updated: true, message: `正在更新至 v${remoteVer}...` };
}
