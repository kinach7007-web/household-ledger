import React, { useEffect, useState } from 'react';
import { MailCheck, RefreshCw, LogOut, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { translateAuthError } from '../lib/firebase';

type AuthMode = 'login' | 'signup' | 'reset';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthScreen() {
  const {
    user,
    isVerified,
    signInWithEmail,
    signUpWithEmail,
    sendResetPassword,
    resendVerificationEmail,
    refreshVerificationStatus,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg('');
    setNoticeMsg('');
    setPassword('');
    setPasswordConfirm('');
  };

  // --- Email Verification Gate (signed in, not yet email_verified) ---
  if (user && !isVerified) {
    const handleCheckVerified = async () => {
      setSubmitting(true);
      setErrorMsg('');
      setNoticeMsg('');
      try {
        const verified = await refreshVerificationStatus();
        if (!verified) {
          setErrorMsg(
            '아직 이메일 인증이 확인되지 않았습니다. 메일함(스팸함 포함)에서 인증 링크를 눌러 주세요.'
          );
        }
      } catch (err) {
        setErrorMsg(translateAuthError(err));
      } finally {
        setSubmitting(false);
      }
    };

    const handleResend = async () => {
      if (resendCooldown > 0) return;
      setSubmitting(true);
      setErrorMsg('');
      setNoticeMsg('');
      try {
        await resendVerificationEmail();
        setNoticeMsg('인증 메일을 다시 발송했습니다. 메일함을 확인해 주세요.');
        setResendCooldown(60);
      } catch (err) {
        setErrorMsg(translateAuthError(err));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="min-h-screen bg-transparent flex flex-col items-center justify-center px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="relative overflow-hidden w-full max-w-md bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-8 space-y-6">
          <div className="h-[6px] w-full reggae-stripe absolute inset-x-0 top-0 pointer-events-none" aria-hidden="true" />
          <div className="space-y-2 text-center">
            <div className="w-11 h-11 rounded-lg bg-[#dfd0a8] text-[#1f160d] flex items-center justify-center mx-auto">
              <MailCheck className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-bold tracking-tight text-[#1f160d]">
              이메일 인증이 필요합니다
            </h1>
            <p className="text-xs text-[#4b3b27] leading-relaxed">
              금액 데이터 보호를 위해 인증된 이메일 계정만 장부를 사용할 수 있습니다.
              <br />
              <strong className="font-mono text-[#1f160d]">{user.email}</strong> 로 보낸
              인증 링크를 눌러 주세요.
            </p>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {noticeMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{noticeMsg}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckVerified}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
              <span>인증 완료 확인하기</span>
            </button>

            <button
              type="button"
              disabled={submitting || resendCooldown > 0}
              onClick={handleResend}
              className="w-full px-4 py-2.5 text-xs font-medium text-[#382b1d] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 disabled:opacity-50 rounded-lg transition-colors"
            >
              {resendCooldown > 0
                ? `인증 메일 재발송 (${resendCooldown}초 후 가능)`
                : '인증 메일 다시 보내기'}
            </button>
          </div>

          <div className="pt-4 border-t border-[#1f160d]/25 flex items-center justify-between text-xs text-[#5c4932]">
            <span>메일이 안 보이면 스팸함을 확인해 주세요.</span>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1 text-[#382b1d] hover:text-[#1f160d] font-medium whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Sign In / Sign Up / Password Reset ---
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    const trimmedEmail = email.trim();
    if (!EMAIL_PATTERN.test(trimmedEmail) || trimmedEmail.length > 120) {
      setErrorMsg('올바른 이메일 주소를 입력해 주세요.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendResetPassword(trimmedEmail);
        setNoticeMsg(
          '비밀번호 재설정 메일을 발송했습니다. 메일함(스팸함 포함)에서 링크를 열어 새 비밀번호를 설정해 주세요.'
        );
      } catch (err) {
        setErrorMsg(translateAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('비밀번호는 6자 이상 입력해 주세요.');
      return;
    }

    if (mode === 'signup') {
      const trimmedName = displayName.trim();
      if (!trimmedName || trimmedName.length > 40) {
        setErrorMsg('이름 또는 닉네임을 1~40자로 입력해 주세요.');
        return;
      }
      if (password !== passwordConfirm) {
        setErrorMsg('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(trimmedEmail, password);
      } else {
        await signUpWithEmail(displayName, trimmedEmail, password);
        setResendCooldown(60);
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-transparent flex flex-col items-center justify-center px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md space-y-6">
        {/* Wordmark */}
        <div className="text-center space-y-1.5">
          <h1 className="text-3xl font-bold tracking-tight text-[#d99f26] drop-shadow-[3px_3px_0_#1f160d]">
            지출장부
          </h1>
          <p className="text-sm font-medium text-[#f0dfc0] drop-shadow-[1px_1px_0_#1f160d]">
            수입이 불규칙한 사업자를 위한 지출 전용 가계부
          </p>
        </div>

        <div className="relative overflow-hidden bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-6 sm:p-8 space-y-5">
          <div className="h-[6px] w-full reggae-stripe absolute inset-x-0 top-0 pointer-events-none" aria-hidden="true" />
          {/* Segmented Tabs */}
          {mode !== 'reset' ? (
            <div
              role="tablist"
              aria-label="계정 메뉴"
              className="grid grid-cols-2 gap-1 p-1 bg-[#dfd0a8] rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                    : 'text-[#4b3b27] hover:text-[#1f160d]'
                }`}
              >
                로그인
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'signup'
                    ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                    : 'text-[#4b3b27] hover:text-[#1f160d]'
                }`}
              >
                회원가입
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#1f160d]">비밀번호 재설정</h2>
              <p className="text-xs text-[#5c4932]">
                가입하신 이메일을 입력하시면 비밀번호 재설정 링크를 보내드립니다.
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {noticeMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{noticeMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[#382b1d] mb-1.5"
                >
                  이름 (닉네임)
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="예: 홍길동"
                  maxLength={40}
                  required
                  className="w-full px-3.5 py-2.5 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#382b1d] mb-1.5"
              >
                이메일
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                maxLength={120}
                required
                className="w-full px-3.5 py-2.5 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#382b1d] mb-1.5"
                >
                  비밀번호
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="6자 이상 입력"
                  minLength={6}
                  required
                  className="w-full px-3.5 py-2.5 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
                />
              </div>
            )}

            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-password-confirm"
                  className="block text-xs font-medium text-[#382b1d] mb-1.5"
                >
                  비밀번호 확인
                </label>
                <input
                  id="auth-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  placeholder="비밀번호를 다시 입력"
                  minLength={6}
                  required
                  className="w-full px-3.5 py-2.5 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting
                ? '처리 중...'
                : mode === 'login'
                ? '로그인'
                : mode === 'signup'
                ? '회원가입 및 인증 메일 받기'
                : '재설정 메일 보내기'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#1f160d]/25 flex items-center justify-center text-xs">
            {mode === 'login' && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="text-[#5c4932] hover:text-[#1f160d] underline-offset-4 hover:underline"
              >
                비밀번호를 잊으셨나요?
              </button>
            )}
            {mode === 'signup' && (
              <span className="text-[#5c4932]">
                각 회원의 통장·지출 내역은 계정별로 완전히 분리됩니다.
              </span>
            )}
            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-[#4b3b27] hover:text-[#1f160d] font-medium"
              >
                로그인 화면으로 돌아가기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
