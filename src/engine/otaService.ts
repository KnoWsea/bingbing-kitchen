import { Capacitor, registerPlugin } from '@capacitor/core';

export const KITCHEN_APP_VERSION = '1.2.2';
export const KITCHEN_VERSION_CODE = 122;

interface KitchenVersionManifest {
  appVersion: string;
  bundleVersion?: string;
  bundleUrls?: string[];
  androidDownloadUrls?: string[];
  releaseTitle?: string;
}

interface ApkUpdaterPlugin {
  downloadAndApplyWebBundle(options: {
    url?: string;
    urls?: string[];
    bundleVersion: string;
  }): Promise<{ status: 'applied'; bundleVersion: string }>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

const MANIFEST_URLS = [
  'https://knowsea.github.io/bingbing-kitchen/version.json',
  'https://fastly.jsdelivr.net/gh/KnoWsea/bingbing-kitchen@main/docs/version.json',
];

function compareVersion(a: string, b: string): number {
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

export async function checkAndApplyKitchenUpdate(): Promise<{
  updated: boolean;
  message: string;
}> {
  let manifest: KitchenVersionManifest | null = null;
  for (const base of MANIFEST_URLS) {
    try {
      const resp = await fetch(`${base}?t=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        manifest = (await resp.json()) as KitchenVersionManifest;
        break;
      }
    } catch {
      // try next mirror
    }
  }
  if (!manifest) {
    return { updated: false, message: '暂未连上更新源，请检查网络后重试' };
  }

  const remoteVer = manifest.bundleVersion || manifest.appVersion;
  if (compareVersion(remoteVer, KITCHEN_APP_VERSION) <= 0) {
    return { updated: false, message: `当前已是最新版本 v${KITCHEN_APP_VERSION}` };
  }

  if (Capacitor.isNativePlatform() && manifest.bundleUrls?.length) {
    await ApkUpdater.downloadAndApplyWebBundle({
      urls: manifest.bundleUrls,
      bundleVersion: remoteVer,
    });
    return { updated: true, message: `已更新至 v${remoteVer}，即将自动刷新！` };
  }

  // Web / PWA 直接强制刷新拿最新版本
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  window.location.reload();
  return { updated: true, message: `发现新版本 v${remoteVer}，正在刷新...` };
}
