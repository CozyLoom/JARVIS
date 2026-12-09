import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Phone, Settings } from 'lucide-react';
import { CallScreen } from './components/CallScreen';
import { ConnectionsScreen } from './components/ConnectionsScreen';
import { MessagesScreen } from './components/MessagesScreen';
import { OfflineIndicator, PWAInstallButton } from './components/PWABannerControls';
import { SettingsModal } from './components/SettingsModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  clearChatHistoryStorage,
  loadChatHistory,
  saveChatHistory,
} from './modules/chat/chatStore';
import { useJarvisLiveCall } from './modules/live/useJarvisLiveCall';
import { ChatMessage, JarvisSettings, MainTab } from './types/jarvis';

const LS_SETTINGS = 'jarvis_assistant_settings_v2';

const DEFAULT_SETTINGS: JarvisSettings = {
  userName: '',
  voiceName: 'Zephyr',
  speechAccent: 'en-US',
};

function loadSettings(): JarvisSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<JarvisSettings>) };
    }
  } catch {
    // ignore corrupted settings
  }
  return DEFAULT_SETTINGS;
}

export function App() {
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<MainTab>('call');
  const [settings, setSettings] = useState<JarvisSettings>(() => loadSettings());
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadChatHistory());
  const [showSettings, setShowSettings] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const lastHandledTranscriptIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    saveChatHistory(messages);
  }, [messages]);

  const handleAppendMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const handleUpdateMessageText = useCallback((id: string, text: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text } : m))
    );
  }, []);

  const liveCall = useJarvisLiveCall({
    voiceName: settings.voiceName,
    userName: settings.userName,
    speechAccent: settings.speechAccent,
    onSaveCallRecord: handleAppendMessage,
  });

  useEffect(() => {
    const latestUserLine = [...liveCall.transcript]
      .reverse()
      .find((line) => line.speaker === 'user');
    if (!latestUserLine || latestUserLine.id === lastHandledTranscriptIdRef.current) return;
    const lower = latestUserLine.text.toLowerCase();
    if (
      lower.includes('connect my accounts') ||
      lower.includes('open connections') ||
      lower.includes('connect accounts')
    ) {
      lastHandledTranscriptIdRef.current = latestUserLine.id;
      setShowConnections(true);
    }
  }, [liveCall.transcript]);

  const handleClearHistory = () => {
    setMessages([]);
    clearChatHistoryStorage();
  };

  const inCall = liveCall.callState === 'connected' || liveCall.callState === 'connecting';

  return (
    <div className="jarvis-bg h-dvh overflow-hidden text-[#EAF4FF] flex flex-col">
      {/* Top Bar: JARVIS Title + Glowing Online Dot + Settings Gear */}
      <header className="shrink-0 z-20 border-b border-[#4FC3FF]/15 bg-[#050B1A]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-2 sm:py-2.5">
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold tracking-[0.16em] text-[#EAF4FF]">
              JARVIS
            </h1>
            <span
              aria-label={isOnline ? 'Online' : 'Offline'}
              title={inCall ? 'Live call active' : isOnline ? 'Online' : 'Offline'}
              className={`h-2.5 w-2.5 rounded-full ${
                inCall
                  ? 'bg-emerald-400 shadow-[0_0_10px_#34D399] animate-pulse'
                  : isOnline
                  ? 'bg-[#4FC3FF] shadow-[0_0_10px_#4FC3FF]'
                  : 'bg-slate-400'
              }`}
            />
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Open Settings"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#4FC3FF]/25 bg-[#0B1736]/70 text-[#EAF4FF] hover:border-[#4FC3FF] transition-colors cursor-pointer"
            >
              <Settings className="h-5 w-5 text-[#4FC3FF]" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-2xl flex-1 min-h-0 overflow-hidden px-4 py-2">
        {activeTab === 'call' ? (
          <CallScreen
            callState={liveCall.callState}
            orbMode={liveCall.orbMode}
            isMuted={liveCall.isMuted}
            speakerOn={liveCall.speakerOn}
            elapsedSec={liveCall.elapsedSec}
            micLevel={liveCall.micLevel}
            outputBars={liveCall.outputBars}
            transcript={liveCall.transcript}
            errorMessage={liveCall.errorMessage}
            savingSummary={liveCall.savingSummary}
            onStartCall={() => void liveCall.startCall()}
            onEndCall={liveCall.endCall}
            onToggleMute={liveCall.toggleMute}
            onToggleSpeaker={liveCall.toggleSpeaker}
            onClearError={liveCall.clearError}
            onOpenSettings={() => setShowSettings(true)}
          />
        ) : (
          <MessagesScreen
            messages={messages}
            userName={settings.userName}
            speechAccent={settings.speechAccent}
            onAppendMessage={handleAppendMessage}
            onUpdateMessageText={handleUpdateMessageText}
            onOpenConnections={() => setShowConnections(true)}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
      </main>

      {/* Bottom Two-Tab Bar: CALL and MESSAGES only */}
      <nav
        aria-label="Primary navigation"
        className="shrink-0 z-30 border-t border-[#4FC3FF]/20 bg-[#050B1A]/95 backdrop-blur-md pb-safe"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-2 gap-3 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('call')}
            className={`flex h-12 items-center justify-center gap-2.5 rounded-2xl font-display text-xs sm:text-sm font-bold tracking-wider transition-all cursor-pointer ${
              activeTab === 'call'
                ? 'bg-[#2F80FF] text-white shadow-[0_0_20px_rgba(47,128,255,0.45)]'
                : 'text-[#EAF4FF]/70 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Phone className="h-4 w-4" />
            CALL
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('messages')}
            className={`flex h-12 items-center justify-center gap-2.5 rounded-2xl font-display text-xs sm:text-sm font-bold tracking-wider transition-all cursor-pointer ${
              activeTab === 'messages'
                ? 'bg-[#2F80FF] text-white shadow-[0_0_20px_rgba(47,128,255,0.45)]'
                : 'text-[#EAF4FF]/70 hover:bg-white/5 hover:text-white'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            MESSAGES
          </button>
        </div>
      </nav>

      {/* Compact Settings Modal */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          historyCount={messages.length}
          onChangeSettings={setSettings}
          onClearHistory={handleClearHistory}
          onOpenConnections={() => {
            setShowSettings(false);
            setShowConnections(true);
          }}
          onServerUrlChanged={liveCall.clearError}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showConnections && (
        <ConnectionsScreen onClose={() => setShowConnections(false)} />
      )}

      <OfflineIndicator />
    </div>
  );
}

export default App;
