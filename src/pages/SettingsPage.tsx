import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import {
  buildKitchenDownloadLink,
  decodeKitchenInviteCode,
  sendCloudWechatPush,
} from '../engine/notifyService';
import { KITCHEN_APP_VERSION } from '../engine/otaService';
import { DEFAULT_ORDER_REPO } from '../engine/syncService';
import { useKitchen } from '../store/useKitchenStore';
import type { KitchenOrder, WechatPushProvider } from '../types';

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
    syncConfig,
    pushConfig,
    updatePrefs,
    saveSyncConfig,
    savePushConfig,
    checkingUpdate,
    checkForUpdate,
    showToast,
  } = useKitchen();

  const [repoDraft, setRepoDraft] = useState(syncConfig?.repo || DEFAULT_ORDER_REPO);
  const [ghTokenDraft, setGhTokenDraft] = useState(syncConfig?.token || '');
  const [savingSync, setSavingSync] = useState(false);
  const [syncError, setSyncError] = useState('');

  const [provider, setProvider] = useState<WechatPushProvider>(pushConfig.provider || 'pushplus');
  const [pushToken, setPushToken] = useState(pushConfig.token || '');
  const [wxUid, setWxUid] = useState(pushConfig.wxpusherUid || '');
  const [testingPush, setTestingPush] = useState(false);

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

  const handleSavePush = () => {
    savePushConfig({
      provider,
      token: pushToken.trim(),
      wxpusherUid: wxUid.trim(),
    });
  };

  const handleTestPush = async () => {
    const cfg = { provider, token: pushToken.trim(), wxpusherUid: wxUid.trim() };
    savePushConfig(cfg);
    setTestingPush(true);
    try {
      const dummy: KitchenOrder = {
        id: 'test-order',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        dinerName: prefs.dinerName || '老丢丢',
        mealTime: '测试下单',
        items: [
          { dishId: 'd01', name: '酸菜鱼', category: '大荤', cover: './dishes/d01.webp', qty: 1 },
        ],
        flavorTags: ['微辣'],
        note: '饼饼小厨房微信推送测试成功！',
        status: 'pending',
      };
      const res = await sendCloudWechatPush(cfg, dummy);
      showToast(res.ok ? '测试微信已发送！' : `发送失败：${res.detail}`);
    } finally {
      setTestingPush(false);
    }
  };

  const handleCopyDownloadLink = async () => {
    const hasCfg = Boolean(syncConfig?.token || pushConfig.token);
    const link = buildKitchenDownloadLink(
      hasCfg
        ? {
            sync: syncConfig ?? undefined,
            push: pushConfig.token ? pushConfig : undefined,
            dinerName: '老丢丢',
          }
        : undefined
    );
    const ok = await copyText(link);
    showToast(
      ok
        ? hasCfg
          ? '已复制下载链接（附带家庭免填配置）'
          : '已复制下载链接（配好通知后再复制可附带免填配置）'
        : '复制失败'
    );
  };

  const applyInviteRaw = async (rawText: string) => {
    const raw = rawText.trim();
    const code = raw.includes('setup=') ? decodeURIComponent(raw.split('setup=')[1].split('&')[0]) : raw;
    const payload = decodeKitchenInviteCode(code);
    if (!payload) {
      showToast('未识别到有效邀请链接');
      setShowPasteBox(true);
      return;
    }
    if (payload.push?.token) {
      savePushConfig(payload.push);
      setProvider(payload.push.provider);
      setPushToken(payload.push.token);
      setWxUid(payload.push.wxpusherUid || '');
    }
    if (payload.sync?.token) {
      setRepoDraft(payload.sync.repo || DEFAULT_ORDER_REPO);
      setGhTokenDraft(payload.sync.token);
      try {
        await saveSyncConfig(payload.sync);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '云订单校验失败';
        setSyncError(msg);
        showToast(msg);
      }
    }
    if (payload.dinerName) updatePrefs({ dinerName: payload.dinerName });
    setInvitePaste('');
    setShowPasteBox(false);
    showToast('已一键激活，以后永久免填！');
  };

  const handleQuickPasteInvite = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const txt = await navigator.clipboard.readText();
        if (txt && (txt.includes('BBK1:') || txt.includes('setup='))) {
          await applyInviteRaw(txt);
          return;
        }
      }
    } catch {
      // fallback to manual paste box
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
          className="bistro-btn-soft shrink-0 px-3 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 text-[#3D261C] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
          {checkingUpdate ? '检查中' : '检查更新'}
        </button>
      </header>

      {/* 点菜人 */}
      <section className="bistro-card p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-[#5D4336]">点菜人</div>
        <div className="flex gap-2">
          {['老丢丢', '饼饼'].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => updatePrefs({ dinerName: n })}
              className={`rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer ${
                prefs.dinerName === n
                  ? 'bg-[#D9534F] text-white'
                  : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
              }`}
            >
              {n}
            </button>
          ))}
          <input
            type="text"
            value={prefs.dinerName}
            onChange={(e) => updatePrefs({ dinerName: e.target.value })}
            placeholder="自定义"
            className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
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
              placeholder="粘贴收到的邀请链接或 BBK1:... 口令"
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

      {/* 微信通知 · 通道一（云端推送） */}
      <section className="bistro-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <BellRing className="h-4 w-4 text-[#D9534F]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">云端微信推送</h2>
          </div>
          {pushConfig.provider !== 'none' && pushConfig.token ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
              <CheckCircle2 className="h-3 w-3" />
              已启用
            </span>
          ) : (
            <span className="text-[10px] font-bold text-[#9A7F6E]">电脑关机也能推</span>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              ['pushplus', 'PushPlus'],
              ['wxpusher', 'WxPusher'],
              ['serverchan', 'Server酱'],
              ['none', '关闭'],
            ] as Array<[WechatPushProvider, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setProvider(k)}
              className={`rounded-xl py-1.5 text-xs font-extrabold cursor-pointer ${
                provider === k
                  ? 'bg-[#3D261C] text-white'
                  : 'bg-[#FFF9F1] text-[#7D6354] border border-[var(--border-soft)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {provider !== 'none' && (
          <div className="space-y-2">
            <input
              type="password"
              value={pushToken}
              onChange={(e) => setPushToken(e.target.value)}
              placeholder={
                provider === 'pushplus'
                  ? 'PushPlus Token（pushplus.plus 扫码获取）'
                  : provider === 'wxpusher'
                    ? 'WxPusher appToken（AT_xxxx）'
                    : 'Server酱 SendKey（SCTxxxx）'
              }
              className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
            />
            {provider === 'wxpusher' && (
              <input
                type="text"
                value={wxUid}
                onChange={(e) => setWxUid(e.target.value)}
                placeholder="接收人 UID（UID_xxxx）"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
              />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSavePush}
                className="bistro-btn-soft flex-1 py-2 text-xs font-extrabold"
              >
                保存
              </button>
              <button
                type="button"
                disabled={testingPush || !pushToken.trim()}
                onClick={() => void handleTestPush()}
                className="bistro-btn-primary flex-1 py-2 text-xs font-extrabold flex items-center justify-center gap-1"
              >
                {testingPush ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                发测试
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 云同步 + 本机 Hermes 微信（通道二） */}
      <section className="bistro-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <MessageCircle className="h-4 w-4 text-[#2E9E6B]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">云同步 &amp; Hermes 微信</h2>
          </div>
          {syncConfig?.token ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
              <Cloud className="h-3 w-3" />
              已连接
            </span>
          ) : (
            <span className="text-[10px] font-bold text-[#9A7F6E]">GitHub 私有订单仓</span>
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
