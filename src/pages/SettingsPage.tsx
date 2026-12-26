import React, { useState } from 'react';
import {
  ClipboardPaste,
  Cloud,
  KeyRound,
  Link2,
  LogOut,
  MessageCircle,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import {
  buildKitchenDownloadLink,
  decodeKitchenInviteCode,
} from '../engine/notifyService';
import { KITCHEN_APP_VERSION, readClipboardTextSafe } from '../engine/otaService';
import { DEFAULT_ORDER_REPO } from '../engine/syncService';
import { useKitchen } from '../store/useKitchenStore';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ignore
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const SettingsPage: React.FC = () => {
  const {
    prefs,
    authSession,
    logoutAccount,
    syncConfig,
    updatePrefs,
    saveSyncConfig,
    availableUpdate,
    checkingUpdate,
    checkForUpdate,
    showToast,
  } = useKitchen();

  const [repoDraft, setRepoDraft] = useState(syncConfig?.repo || DEFAULT_ORDER_REPO);
  const [ghTokenDraft, setGhTokenDraft] = useState(syncConfig?.token || '');
  const [savingSync, setSavingSync] = useState(false);
  const [syncError, setSyncError] = useState('');

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [invitePaste, setInvitePaste] = useState('');

  const handleSaveCloud = async () => {
    setSyncError('');
    if (!ghTokenDraft.trim()) {
      await saveSyncConfig(null);
      return;
    }
    setSavingSync(true);
    try {
      await saveSyncConfig({ repo: repoDraft.trim() || DEFAULT_ORDER_REPO, token: ghTokenDraft.trim() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接失败';
      setSyncError(msg);
      showToast(msg);
    } finally {
      setSavingSync(false);
    }
  };

  const handleCopyDownloadLink = async () => {
    const hasCfg = Boolean(syncConfig?.token);
    const link = buildKitchenDownloadLink(
      hasCfg
        ? {
            sync: syncConfig ?? undefined,
          }
        : undefined
    );
    const ok = await copyText(link);
    showToast(
      ok
        ? hasCfg
          ? '已复制下载链接（已附带家庭免填配置）'
          : '已复制下载链接（绑定云同步后再复制可自动免填 Token）'
        : '复制失败'
    );
  };

  const applyInviteRaw = async (rawText: string) => {
    const raw = rawText.trim();
    const code = raw.includes('setup=') ? decodeURIComponent(raw.split('setup=')[1].split('&')[0]) : raw;
    const payload = decodeKitchenInviteCode(code);
    if (!payload?.sync?.token) {
      showToast('未识别到有效邀请链接');
      setShowPasteBox(true);
      return;
    }
    setRepoDraft(payload.sync.repo || DEFAULT_ORDER_REPO);
    setGhTokenDraft(payload.sync.token);
    try {
      await saveSyncConfig(payload.sync);
      if (payload.dinerName) updatePrefs({ dinerName: payload.dinerName });
      setInvitePaste('');
      setShowPasteBox(false);
      showToast('已一键激活，以后永久免填！');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '云订单校验失败';
      setSyncError(msg);
      showToast(msg);
    }
  };

  const handleQuickPasteInvite = async () => {
    const txt = await readClipboardTextSafe();
    if (txt && (txt.includes('BBK1:') || txt.includes('setup='))) {
      await applyInviteRaw(txt);
      return;
    }
    setShowPasteBox((v) => !v);
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-3.5">
      {/* 极简顶栏 + 版本检查 */}
      <header className="bistro-card p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-12 w-[66px] items-center justify-center rounded-2xl bg-[#FFF9F1] border border-[var(--border-soft)] p-1 shrink-0">
            <PetMascot variant="duo" className="h-9 w-[54px]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-[#3D261C]">设置</h1>
            <div className="text-[11px] font-bold text-[#8C705F] tabular-nums">
              饼饼小厨房 v{KITCHEN_APP_VERSION}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={checkingUpdate}
          onClick={() => void checkForUpdate(true)}
          className="relative bistro-btn-soft shrink-0 px-3 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 text-[#3D261C] disabled:opacity-60"
        >
          {availableUpdate && (
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#D9534F] ring-2 ring-white" />
          )}
          <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
          {checkingUpdate
            ? '检查中'
            : availableUpdate
              ? `更新 v${availableUpdate.bundleVersion || availableUpdate.appVersion}`
              : '检查更新'}
        </button>
      </header>

      {/* 当前已登录家庭账号 */}
      {authSession && (
        <section className="bistro-card p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFFCF4] border border-[#CBEFD9] text-[#259164] shrink-0">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#3D261C] truncate">
                当前账号：{authSession.username}
              </div>
              <div className="text-[10px] font-bold text-[#8C705F] truncate">
                已凭家庭 Token 认证 · {authSession.authRepo}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={logoutAccount}
            className="bistro-btn-soft shrink-0 px-3 py-1.5 text-xs font-extrabold inline-flex items-center gap-1 text-[#C43E3A]"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出登录
          </button>
        </section>
      )}

      {/* 点菜人（默认留空，由使用人自由填写） */}
      <section className="bistro-card p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-xs font-extrabold text-[#5D4336]">点菜人</div>
          <span className="text-[10px] font-bold text-[#9A7F6E]">默认为空，下单时必填</span>
        </div>
        <div className="relative">
          <input
            type="text"
            value={prefs.dinerName}
            onChange={(e) => updatePrefs({ dinerName: e.target.value })}
            placeholder="请输入点菜人名字（下单必填）"
            className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2.5 pr-8 text-xs font-bold text-[#3D261C] placeholder:text-[#B59D8D] outline-none focus:border-[var(--primary)]"
          />
          {prefs.dinerName && (
            <button
              type="button"
              onClick={() => updatePrefs({ dinerName: '' })}
              aria-label="清空点菜人"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#9A7F6E] hover:bg-[#F3E6D8] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* 邀请家人（一次免填） */}
      <section className="bistro-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-4 w-4 text-[#E8922D]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">邀请家人（免填 Token）</h2>
          </div>
          <span className="text-[10px] font-bold text-[#9A7F6E]">激活一次永久生效</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleCopyDownloadLink()}
            className="bistro-btn-primary py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <Link2 className="h-3.5 w-3.5" />
            复制下载链接
          </button>
          <button
            type="button"
            onClick={() => void handleQuickPasteInvite()}
            className="bistro-btn-soft py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5 text-[#3D261C]"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            粘贴链接激活
          </button>
        </div>

        {showPasteBox && (
          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={invitePaste}
              onChange={(e) => setInvitePaste(e.target.value)}
              placeholder="粘贴收到的下载链接或 BBK1:... 口令"
              className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="button"
              onClick={() => void applyInviteRaw(invitePaste)}
              className="bistro-btn-primary shrink-0 px-3.5 py-2 text-xs font-extrabold"
            >
              激活
            </button>
          </div>
        )}
      </section>

      {/* 云同步 + 微信通知 */}
      <section className="bistro-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <MessageCircle className="h-4 w-4 text-[#2E9E6B]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">云同步 &amp; 微信通知</h2>
          </div>
          {syncConfig?.token ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
              <Cloud className="h-3 w-3" />
              已连接
            </span>
          ) : (
            <span className="text-[10px] font-bold text-[#9A7F6E]">下单/修改/取消自动推微信</span>
          )}
        </div>

        <div className="space-y-2">
          <input
            type="text"
            value={repoDraft}
            onChange={(e) => setRepoDraft(e.target.value)}
            placeholder={DEFAULT_ORDER_REPO}
            className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
          <div className="flex gap-2">
            <input
              type="password"
              value={ghTokenDraft}
              onChange={(e) => {
                setGhTokenDraft(e.target.value);
                if (syncError) setSyncError('');
              }}
              placeholder="GitHub Token（github_pat_... 或 ghp_...）"
              className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="button"
              disabled={savingSync}
              onClick={() => void handleSaveCloud()}
              className="bistro-btn-primary shrink-0 px-4 py-2 text-xs font-extrabold"
            >
              {savingSync ? '校验中' : '保存'}
            </button>
          </div>
          {syncError && (
            <div className="rounded-xl bg-[#FFF0ED] border border-[#F8C6BF] px-3 py-2 text-[11px] font-bold text-[#C43E3A] leading-snug">
              {syncError}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
