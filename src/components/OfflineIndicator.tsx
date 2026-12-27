import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:right-auto z-50 inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#f0e5c8] bg-[#1f160d] border-2 border-[#d99f26] rounded-lg shadow-[3px_3px_0_0_#b83c18]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#d99f26] shrink-0" />
      <span>오프라인 상태 — 연결 후 변경 사항이 동기화됩니다.</span>
    </div>
  );
}
