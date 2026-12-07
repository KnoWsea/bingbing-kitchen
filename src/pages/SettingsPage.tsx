import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import {
  buildKitchenInviteLink,
  decodeKitchenInviteCode,
  sendCloudWechatPush,
} from '../engine/notifyService';
import { checkAndApplyKitchenUpdate, KITCHEN_APP_VERSION } from '../engine/otaService';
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
    showToast,
  } = useKitchen();

  const [repoDraft, setRepoDraft] = useState(syncConfig?.repo || DEFAULT_ORDER_REPO);
  const [ghTokenDraft, setGhTokenDraft] = useState(syncConfig?.token || '');
  const [savingSync, setSavingSync] = useState(false);

  const [provider, setProvider] = useState<WechatPushProvider>(pushConfig.provider || 'pushplus');
  const [pushToken, setPushToken] = useState(pushConfig.token || '');
  const [wxUid, setWxUid] = useState(pushConfig.wxpusherUid || '');
  const [testingPush, setTestingPush] = useState(false);

  const [invitePaste, setInvitePaste] = useState('');
  const [checkingOta, setCheckingOta] = useState(false);

  const handleCheckUpdate = async () => {
    if (checkingOta) return;
    setCheckingOta(true);
    try {
      const res = await checkAndApplyKitchenUpdate();
      showToast(res.message);
      if (res.updated) {
        window.setTimeout(() => window.location.reload(), 900);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '检查更新失败');
    } finally {
      setCheckingOta(false);
    }
  };

  const handleSaveCloud = async () => {
    if (!ghTokenDraft.trim()) {
      await saveSyncConfig(null);
      return;
    }
    setSavingSync(true);
    try {
      await saveSyncConfig({ repo: repoDraft.trim() || DEFAULT_ORDER_REPO, token: ghTokenDraft.trim() });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '绑定失败');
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
          { dishId: 'd20', name: '蛋黄鸡翅', category: '小荤', cover: './dishes/d20.webp', qty: 1 },
        ],
        flavorTags: ['微辣', '多盛米饭'],
        note: '这是一条来自饼饼小厨房的微信通知测试！',
        status: 'pending',
      };
      const res = await sendCloudWechatPush(cfg, dummy);
      showToast(res.ok ? '微信测试通知发送成功！快看微信' : `发送失败：${res.detail}`);
    } finally {
      setTestingPush(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!syncConfig?.token && !pushConfig.token) {
      showToast('请先配置云订单同步或微信推送再生成邀请链接');
      return;
    }
    const link = buildKitchenInviteLink({
      sync: syncConfig ?? undefined,
      push: pushConfig.token ? pushConfig : undefined,
      dinerName: '老丢丢',
    });
    const ok = await copyText(link);
    showToast(ok ? '已复制一键激活链接！发给老丢丢点开就能直接点菜通知你' : '复制失败');
  };

  const handleApplyInvitePaste = async () => {
    const raw = invitePaste.trim();
    const code = raw.includes('setup=') ? decodeURIComponent(raw.split('setup=')[1].split('&')[0]) : raw;
    const payload = decodeKitchenInviteCode(code);
    if (!payload) {
      showToast('口令格式无效，请粘贴完整的激活链接或 BBK1:... 口令');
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
        showToast(err instanceof Error ? err.message : '云订单校验失败');
      }
    }
    if (payload.dinerName) updatePrefs({ dinerName: payload.dinerName });
    setInvitePaste('');
    showToast('已一键激活全套云订单与微信通知配置！');
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      <header className="bistro-card p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-13 w-[70px] items-center justify-center rounded-2xl bg-[#FFF9F1] border border-[var(--border-soft)] p-1 shrink-0">
            <PetMascot variant="duo" className="h-10 w-[58px]" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#3D261C]">饼饼小厨房 · 通知与同步</h1>
            <p className="text-xs font-bold text-[#7D6354] mt-0.5">
              支持 24h 云端微信直推 + 本机 Hermes 微信桥接
            </p>
          </div>
        </div>
      </header>

      {/* 默认点菜人昵称 */}
      <section className="bistro-card p-4 space-y-2.5">
        <div className="text-sm font-extrabold text-[#3D261C]">默认点菜人称呼</div>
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
            placeholder="自定义昵称"
            className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-bold text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
        </div>
      </section>

      {/* 通道 1：24 小时纯云端微信推送 */}
      <section className="bistro-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#D9534F]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">通道一：24小时云端微信直推</h2>
          </div>
          {pushConfig.provider !== 'none' && pushConfig.token && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
              <CheckCircle2 className="h-3 w-3" />
              已启用
            </span>
          )}
        </div>
        <p className="text-xs font-medium text-[#7D6354] leading-relaxed">
          电脑关机也能 1 秒推到你微信！这里填的是<b>推送平台给你的专属 Token</b>（不是 GitHub Token）：打开 <b>pushplus.plus</b> 微信扫码登录后，在「一对一推送」复制那串 32 位 Token 即可。
        </p>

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
              className={`rounded-xl py-2 text-xs font-extrabold cursor-pointer ${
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
          <div className="space-y-2.5">
            <input
              type="password"
              value={pushToken}
              onChange={(e) => setPushToken(e.target.value)}
              placeholder={
                provider === 'pushplus'
                  ? '粘贴 PushPlus Token'
                  : provider === 'wxpusher'
                    ? '粘贴 WxPusher appToken（AT_xxxx）'
                    : '粘贴 Server酱 SendKey（SCTxxxx）'
              }
              className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2.5 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
            />
            {provider === 'wxpusher' && (
              <input
                type="text"
                value={wxUid}
                onChange={(e) => setWxUid(e.target.value)}
                placeholder="粘贴你的接收人 UID（UID_xxxx）"
                className="w-full rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2.5 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
              />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSavePush}
                className="bistro-btn-soft flex-1 py-2.5 text-xs font-extrabold"
              >
                保存推送配置
              </button>
              <button
                type="button"
                disabled={testingPush || !pushToken.trim()}
                onClick={() => void handleTestPush()}
                className="bistro-btn-primary flex-1 py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                {testingPush ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                发一条测试微信
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 通道 2：GitHub 私有云订单 + 本机 Hermes 微信 Bot 桥接 */}
      <section className="bistro-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-[#2E9E6B]" />
            <h2 className="text-sm font-extrabold text-[#3D261C]">
              通道二：云订单同步 + Hermes 微信通知
            </h2>
          </div>
          {syncConfig?.token && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#217D53]">
              <Cloud className="h-3 w-3" />
              已连接
            </span>
          )}
        </div>
        <p className="text-xs font-medium text-[#7D6354] leading-relaxed">
          这里填的是 <b>GitHub 个人令牌（PAT）</b>，用于读写你的私有订单仓 <b>{DEFAULT_ORDER_REPO}</b> 实现双端同步；本机开启 Hermes 桥接脚本后，来新单还会自动通过你的 <b>Hermes 微信 Bot</b> 发私信提醒！
        </p>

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
              onChange={(e) => setGhTokenDraft(e.target.value)}
              placeholder="粘贴 GitHub Token（github_pat_... 或 ghp_...）"
              className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-semibold text-[#3D261C] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="button"
              disabled={savingSync}
              onClick={() => void handleSaveCloud()}
              className="bistro-btn-primary shrink-0 px-4 py-2 text-xs font-extrabold"
            >
              {savingSync ? '校验中...' : '保存'}
            </button>
          </div>
        </div>
      </section>

      {/* 一键发给老丢丢的专属激活链接 */}
      <section className="bistro-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#E8922D]" />
          <h2 className="text-sm font-extrabold text-[#3D261C]">给老丢丢一键免配置激活</h2>
        </div>
        <p className="text-xs font-medium text-[#7D6354] leading-relaxed">
          你配好上面的云订单仓和微信推送后，点下方按钮把专属链接发给老丢丢，她手机点开一次就自动配齐，直接点菜就能微信通知你！
        </p>
        <button
          type="button"
          onClick={() => void handleCopyInviteLink()}
          className="bistro-btn-primary w-full py-3 text-xs font-extrabold flex items-center justify-center gap-1.5"
        >
          <Link2 className="h-4 w-4" />
          复制「一键激活点菜链接」发给老丢丢
        </button>

        <div className="pt-2 border-t border-[#F4E8DA] flex gap-2">
          <input
            type="text"
            value={invitePaste}
            onChange={(e) => setInvitePaste(e.target.value)}
            placeholder="或在此粘贴收到的激活链接 / BBK1:... 口令"
            className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[#FFF9F1] px-3 py-2 text-xs font-medium text-[#3D261C] outline-none focus:border-[var(--primary)]"
          />
          <button
            type="button"
            onClick={() => void handleApplyInvitePaste()}
            className="bistro-btn-soft shrink-0 px-3 py-2 text-xs font-extrabold inline-flex items-center gap-1"
          >
            <Copy className="h-3.5 w-3.5" />
            导入
          </button>
        </div>
      </section>

      {/* 版本与极速热更新 */}
      <section className="bistro-card p-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-extrabold text-[#3D261C]">饼饼小厨房 v{KITCHEN_APP_VERSION}</div>
          <div className="text-[11px] font-semibold text-[#8C705F] mt-0.5">
            支持免重装 APK 极速热更新菜谱与界面
          </div>
        </div>
        <button
          type="button"
          disabled={checkingOta}
          onClick={() => void handleCheckUpdate()}
          className="bistro-btn-soft shrink-0 px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 text-[#3D261C] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingOta ? 'animate-spin' : ''}`} />
          {checkingOta ? '检查中...' : '检查更新'}
        </button>
      </section>
    </div>
  );
};
