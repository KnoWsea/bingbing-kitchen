import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { PetMascot } from '../components/PetMascot';
import { parseKitchenAuthInput } from '../engine/accountAuthService';
import { readClipboardTextSafe } from '../engine/otaService';
import { useKitchen } from '../store/useKitchenStore';

/**
 * 饼饼小厨房强制 Token 登录 / 注册门禁页（无任何访客入口）：
 * - 必须先通过家庭 Token 或 BBK1:/LDD1:/JYC1: 邀请链接验证私有仓库权限后，才能注册或登录进入
 * - 已有「丢丢背诵」或「四宝影院」账号的家人可直接用原用户名和密码登录
 */
export const AuthGatePage: React.FC = () => {
  const {
    authConfig,
    activateAuthByInput,
    loginAccount,
    registerAccount,
    showToast,
  } = useKitchen();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [tokenInput, setTokenInput] = useState('');
  const [editingToken, setEditingToken] = useState(!authConfig);
  const [autoActivated, setAutoActivated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const tryApplyClipboardToken = useCallback(
    async (silent = true) => {
      try {
        const txt = await readClipboardTextSafe();
        if (!txt) {
          if (!silent) showToast('请长按下方输入框手动粘贴邀请链接或 Token');
          return;
        }
        const parsed = parseKitchenAuthInput(txt);
        if (!parsed) {
          if (!silent) showToast('剪贴板里暂未识别到有效的邀请链接或 Token');
          return;
        }
        setTokenInput(txt.trim());
        await activateAuthByInput(txt.trim());
        setEditingToken(false);
        setAutoActivated(true);
        showToast('已验证家庭 Token，直接登录或注册即可！');
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : 'Token 校验失败');
        }
      }
    },
    [activateAuthByInput, showToast]
  );

  useEffect(() => {
    if (authConfig) {
      setEditingToken(false);
      return;
    }
    void tryApplyClipboardToken(true);
    const onFocus = () => {
      if (!authConfig) void tryApplyClipboardToken(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authConfig, tryApplyClipboardToken]);

  const needTokenInput = !authConfig || editingToken;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!username.trim()) {
      setErrorMsg('请输入用户名');
      return;
    }
    if (!password) {
      setErrorMsg('请输入密码');
      return;
    }
    if (mode === 'register') {
      if (password.length < 4) {
        setErrorMsg('密码至少 4 位字符');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('两次输入的密码不一致');
        return;
      }
    }
    if (needTokenInput && !tokenInput.trim() && !authConfig) {
      setErrorMsg('首次使用请先粘贴家庭 Token 或邀请链接激活');
      return;
    }

    setSubmitting(true);
    try {
      const overrideRaw = needTokenInput && tokenInput.trim() ? tokenInput.trim() : undefined;
      if (mode === 'login') {
        await loginAccount(username, password, overrideRaw);
      } else {
        await registerAccount(username, password, overrideRaw);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-kitchen-paper safe-top safe-bottom flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm md:max-w-md space-y-4">
        {/* 头部品牌 */}
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-20 w-[108px] items-center justify-center rounded-3xl bg-[#FFFDF9] border border-[var(--border-soft)] shadow-sm p-2">
            <PetMascot variant="duo" className="h-14 w-[84px]" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#3D261C]">饼饼小厨房</h1>
          <p className="text-xs font-bold text-[#8C705F]">
            私房家庭厨房 · 需凭家庭 Token 登录后进入
          </p>
        </div>

        {/* 登录 / 注册主卡片 */}
        <form onSubmit={(e) => void handleSubmit(e)} className="bistro-card p-5 md:p-6 space-y-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-soft)] bg-[#FFF6EC] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`rounded-xl py-2 text-sm font-extrabold transition-all cursor-pointer ${
                mode === 'login' ? 'bg-[var(--primary)] text-white shadow-xs' : 'text-[#8C705F]'
              }`}
            >
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`rounded-xl py-2 text-sm font-extrabold transition-all cursor-pointer ${
                mode === 'register' ? 'bg-[var(--primary)] text-white shadow-xs' : 'text-[#8C705F]'
              }`}
            >
              注册账号
            </button>
          </div>

          {/* Token 激活状态 */}
          {authConfig && !editingToken ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#CBEFD9] bg-[#EFFCF4] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-[#259164] min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {autoActivated ? '已验证家庭 Token，直接登录即可' : `已验证家庭 Token (${authConfig.authRepo})`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingToken(true)}
                className="shrink-0 font-extrabold text-[#D9534F] cursor-pointer"
              >
                更换
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-[#F5D5B5] bg-[#FFF8F0] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#7A4A2A]">
                  <KeyRound className="h-3.5 w-3.5 text-[#E8922D]" />
                  <span>{authConfig ? '更换家庭 Token' : '粘贴 Token 或邀请链接激活'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void tryApplyClipboardToken(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#D9534F] cursor-pointer"
                  >
                    <ClipboardPaste className="h-3 w-3" />
                    粘贴激活
                  </button>
                  {authConfig && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingToken(false);
                        setTokenInput('');
                      }}
                      className="text-[11px] font-bold text-[#8C705F] cursor-pointer"
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="粘贴 BBK1 / LDD1 / JYC1 邀请链接或 GitHub Token"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-[#EFE0CF] bg-white px-3 py-2 text-xs font-semibold text-[#3D261C] placeholder:text-[#B59D8D] outline-none focus:border-[var(--primary)]"
              />
              <p className="text-[11px] font-semibold text-[#9A7F6E] leading-relaxed">
                支持小厨房、丢丢背诵或四宝影院的家庭邀请链接及原始 Token；已注册过背诵/影院账号的家人可直接用原用户名密码登录。
              </p>
            </div>
          )}

          {/* 用户名 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#5D4336]">用户名</label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A58977]" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="输入用户名（可直接用背诵/影院账号）"
                autoComplete="username"
                maxLength={20}
                className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[#FFF9F1] pl-10 pr-3.5 py-2.5 text-sm font-bold text-[#3D261C] placeholder:text-[#B59D8D] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* 密码 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#5D4336]">密码</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A58977]" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? '设置至少 4 位密码' : '输入账号密码'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[#FFF9F1] pl-10 pr-10 py-2.5 text-sm font-bold text-[#3D261C] placeholder:text-[#B59D8D] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A58977] hover:text-[#3D261C] cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#5D4336]">确认密码</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A58977]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次输入密码"
                  autoComplete="new-password"
                  className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[#FFF9F1] pl-10 pr-3.5 py-2.5 text-sm font-bold text-[#3D261C] placeholder:text-[#B59D8D] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-[#F7C6BF] bg-[#FFF2F0] px-3 py-2 text-xs font-bold text-[#C43E3A]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="bistro-btn-primary w-full py-3.5 text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UtensilsCrossed className="h-4 w-4" />
            )}
            {submitting
              ? mode === 'login'
                ? '正在验证登录…'
                : '正在创建账号…'
              : mode === 'login'
                ? '登录进入小厨房'
                : '注册并进入小厨房'}
          </button>
        </form>

        <p className="text-center text-[11px] font-bold text-[#9A7F6E]">
          仅限持家庭 Token 成员注册与登录 · 登录一次后本机自动记住账号
        </p>
      </div>
    </div>
  );
};
