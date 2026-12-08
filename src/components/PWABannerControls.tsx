import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded-2xl border border-[#4FC3FF]/35 bg-[#2F80FF]/20 px-3.5 py-2 text-xs font-semibold text-[#EAF4FF] hover:bg-[#2F80FF]/35 transition-colors whitespace-nowrap shrink-0 min-h-[44px] cursor-pointer"
      >
        <Download className="h-4 w-4 text-[#4FC3FF]" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-2xl border border-[#4FC3FF]/35 bg-[#2F80FF]/20 px-3.5 py-2 text-xs font-semibold text-[#EAF4FF] hover:bg-[#2F80FF]/35 transition-colors whitespace-nowrap shrink-0 min-h-[44px] cursor-pointer"
        >
          <Download className="h-4 w-4 text-[#4FC3FF]" />
          Install iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020611]/85 backdrop-blur-sm p-4">
            <div className="glass-panel w-full max-w-sm rounded-3xl p-6 text-[#EAF4FF]">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#4FC3FF]">
                  Add JARVIS to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="flex h-11 w-11 items-center justify-center rounded-2xl text-[#EAF4FF]/70 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-3 space-y-2.5 text-sm text-[#EAF4FF]/85 leading-relaxed">
                <li>1. Tap the Share icon in your Safari toolbar.</li>
                <li>2. Scroll down and tap Add to Home Screen.</li>
                <li>3. Open JARVIS full-screen right from your home screen.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 flex h-12 w-full items-center justify-center rounded-2xl bg-[#2F80FF] text-sm font-semibold text-white hover:bg-[#4FC3FF] hover:text-[#050B1A] transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full border border-[#4FC3FF]/40 bg-[#050B1A]/95 px-4 py-1.5 text-xs font-medium text-[#EAF4FF] backdrop-blur-md">
      <WifiOff className="h-3.5 w-3.5 text-[#4FC3FF]" />
      <span>Offline — Saved messages available</span>
    </div>
  );
};
