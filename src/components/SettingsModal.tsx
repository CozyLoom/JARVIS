import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronRight, Link2, Loader2, Trash2, Volume2, X } from 'lucide-react';
import {
  checkJarvisServerHealth,
  getSavedServerUrl,
  saveServerUrl,
} from '../modules/chat/chatStore';
import { QUICK_EASE, prefersReducedMotion } from '../modules/theme/blueTheme';
import { ENGLISH_ACCENT_OPTIONS, JarvisSettings, VOICE_OPTIONS } from '../types/jarvis';
import { PWAInstallButton } from './PWABannerControls';

interface SettingsModalProps {
  settings: JarvisSettings;
  historyCount: number;
  onChangeSettings: (next: JarvisSettings) => void;
  onClearHistory: () => void;
  onOpenConnections: () => void;
  onServerUrlChanged?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  historyCount,
  onChangeSettings,
  onClearHistory,
  onOpenConnections,
  onServerUrlChanged,
  onClose,
}) => {
  const reduced = prefersReducedMotion();
  const [confirmClear, setConfirmClear] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getSavedServerUrl());
  const [testingServer, setTestingServer] = useState(false);
  const [serverStatus, setServerStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const isGitHubPages =
    typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');

  const handleTestServer = async () => {
    setTestingServer(true);
    setServerStatus(null);
    const result = await checkJarvisServerHealth(serverUrl);
    setServerStatus(result);
    setTestingServer(false);
    if (result.ok) {
      onServerUrlChanged?.();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#020611]/80 backdrop-blur-sm p-4">
      <motion.div
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: QUICK_EASE }}
        className="glass-panel w-full max-w-md max-h-[85vh] overflow-y-auto rounded-3xl p-6 text-[#EAF4FF]"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#4FC3FF]/20">
          <h2 className="font-display text-lg font-bold text-[#EAF4FF]">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-[#EAF4FF]/70 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {/* Connections Screen Entry */}
          <button
            type="button"
            onClick={onOpenConnections}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#4FC3FF]/40 bg-[#2F80FF]/20 px-4 py-3 text-left hover:bg-[#2F80FF]/30 transition-colors min-h-[54px] cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Link2 className="h-5 w-5 text-[#4FC3FF] shrink-0" />
              <div>
                <p className="text-sm font-semibold text-white">Connections</p>
                <p className="text-[11px] text-[#EAF4FF]/70">
                  Google accounts, apps & device permissions
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#4FC3FF] shrink-0" />
          </button>

          {/* My Name */}
          <div>
            <label className="block text-xs font-medium text-[#EAF4FF]/75 mb-1.5">
              Your Name
            </label>
            <input
              type="text"
              value={settings.userName}
              onChange={(e) => onChangeSettings({ ...settings, userName: e.target.value })}
              placeholder="How should JARVIS call you? (default: Sir)"
              className="w-full rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/80 px-4 py-3 text-sm text-[#EAF4FF] placeholder:text-[#EAF4FF]/40 focus:border-[#4FC3FF] focus:outline-none min-h-[46px]"
            />
          </div>

          {/* Voice Choice */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Volume2 className="h-4 w-4 text-[#4FC3FF]" />
              <span className="text-xs font-medium text-[#EAF4FF]/75">
                JARVIS Call Voice
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {VOICE_OPTIONS.map((v) => {
                const selected = settings.voiceName === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onChangeSettings({ ...settings, voiceName: v.id })}
                    className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition-colors min-h-[54px] cursor-pointer ${
                      selected
                        ? 'border-[#4FC3FF] bg-[#2F80FF]/30 text-white'
                        : 'border-[#4FC3FF]/20 bg-[#050B1A]/60 text-[#EAF4FF]/80 hover:border-[#4FC3FF]/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{v.label}</p>
                      <p className="text-[11px] text-[#EAF4FF]/60 truncate">{v.hint}</p>
                    </div>
                    {selected && <Check className="h-4 w-4 text-[#4FC3FF] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* English Speech Accent */}
          <div>
            <span className="block text-xs font-medium text-[#EAF4FF]/75 mb-2">
              English Accent (Speech Recognition)
            </span>
            <div className="grid grid-cols-3 gap-2">
              {ENGLISH_ACCENT_OPTIONS.map((opt) => {
                const selected = settings.speechAccent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeSettings({ ...settings, speechAccent: opt.id })}
                    className={`rounded-2xl border px-2.5 py-2 text-left transition-colors min-h-[52px] cursor-pointer ${
                      selected
                        ? 'border-[#4FC3FF] bg-[#2F80FF]/30 text-white'
                        : 'border-[#4FC3FF]/20 bg-[#050B1A]/60 text-[#EAF4FF]/80 hover:border-[#4FC3FF]/50'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{opt.label}</p>
                    <p className="text-[10px] text-[#EAF4FF]/60 truncate">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Backend Server URL (for GitHub Pages / static hosts) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#EAF4FF]/75">
              Server URL (optional — for GitHub Pages)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setServerUrl(val);
                  setServerStatus(null);
                  saveServerUrl(val);
                  onServerUrlChanged?.();
                }}
                placeholder="https://your-jarvis-server.example.com"
                className="flex-1 min-w-0 rounded-2xl border border-[#4FC3FF]/25 bg-[#050B1A]/80 px-3.5 py-2.5 text-xs text-[#EAF4FF] placeholder:text-[#EAF4FF]/40 focus:border-[#4FC3FF] focus:outline-none min-h-[44px]"
              />
              <button
                type="button"
                disabled={testingServer}
                onClick={() => void handleTestServer()}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-[#4FC3FF]/35 bg-[#2F80FF]/20 px-3.5 text-xs font-semibold text-[#EAF4FF] hover:bg-[#2F80FF]/35 disabled:opacity-50 min-h-[44px] shrink-0 cursor-pointer"
              >
                {testingServer ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Test'}
              </button>
            </div>
            {serverStatus && (
              <p
                className={`text-[11px] leading-snug ${
                  serverStatus.ok ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {serverStatus.message}
              </p>
            )}
            {isGitHubPages && !serverUrl && !serverStatus && (
              <p className="text-[11px] text-[#EAF4FF]/60 leading-snug">
                GitHub Pages hosts only the interface. Paste a public JARVIS server URL above, or open your live AI Studio app link.
              </p>
            )}
          </div>

          {/* Clear History */}
          <div className="pt-1 border-t border-[#4FC3FF]/15 flex flex-wrap items-center justify-between gap-3">
            {!confirmClear ? (
              <button
                type="button"
                disabled={historyCount === 0}
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-2 rounded-2xl border border-rose-400/35 bg-rose-950/30 px-4 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-950/60 disabled:opacity-40 min-h-[44px] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Clear History ({historyCount})
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                    onClose();
                  }}
                  className="rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 min-h-[44px] cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-2xl border border-[#4FC3FF]/25 px-3.5 py-2.5 text-xs text-[#EAF4FF]/80 min-h-[44px] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <PWAInstallButton />
          </div>
        </div>
      </motion.div>
    </div>
  );
};
