import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap ${
          compact ? 'w-full px-2.5 py-2 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>홈 화면에 앱 설치</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap ${
            compact ? 'w-full px-2.5 py-2 text-xs' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Share className="w-3.5 h-3.5" />
          <span>아이폰 홈 화면 추가</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 shadow-lg space-y-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  아이폰에 앱으로 설치하기
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="닫기"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-slate-600 space-y-2 leading-relaxed list-decimal list-inside">
                <li>
                  Safari 하단의 <strong>공유(네모+위 화살표)</strong> 버튼을 누릅니다.
                </li>
                <li>
                  아래로 내려 <strong>홈 화면에 추가</strong>를 선택합니다.
                </li>
                <li>
                  홈 화면에 생긴 <strong>지출장부</strong> 아이콘으로 앱을 연 뒤 푸시 알림을 켜
                  주세요. (iOS 16.4 이상)
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                확인
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
