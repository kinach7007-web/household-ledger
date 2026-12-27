import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || '알 수 없는 오류가 발생했습니다.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled application error:', error);
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyDetail = this.state.message;
    let isQuotaError = false;
    try {
      const parsed = JSON.parse(this.state.message) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.includes('Quota exceeded')) {
          isQuotaError = true;
          friendlyDetail =
            '오늘의 무료 데이터베이스 사용 한도를 초과했습니다. 내일 한도가 초기화됩니다.';
        } else if (parsed.error.includes('Missing or insufficient permissions')) {
          friendlyDetail = `데이터 접근 권한이 확인되지 않았습니다 (${parsed.operationType ?? 'read'} · ${parsed.path ?? ''}). 이메일 인증 상태와 로그인 계정을 확인해 주세요.`;
        } else {
          friendlyDetail = parsed.error;
        }
      }
    } catch {
      if (this.state.message.includes('Quota exceeded')) {
        isQuotaError = true;
        friendlyDetail =
          '오늘의 무료 데이터베이스 사용 한도를 초과했습니다. 내일 한도가 초기화됩니다.';
      }
    }

    return (
      <div className="min-h-screen bg-[#f5ecd4] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#962f12] shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-base font-semibold text-[#1f160d]">
                {isQuotaError ? '사용량 한도 안내' : '화면을 표시하는 중 문제가 발생했습니다'}
              </h1>
              <p className="text-xs text-[#4b3b27] leading-relaxed break-words">
                {friendlyDetail}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1f160d]/25">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>새로고침</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
