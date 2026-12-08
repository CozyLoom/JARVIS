import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Ear,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Send,
  Zap,
} from 'lucide-react';
import { ArcReactorOrb } from './components/ArcReactorOrb';
import { HudTelemetryStrip } from './components/HudTelemetryStrip';
import { MemoryPanel } from './components/MemoryPanel';
import { OfflineIndicator, PWAInstallButton } from './components/PWABannerControls';
import { useLiveVoice } from './hooks/useLiveVoice';
import {
  addMemory,
  clearAllMemories,
  loadMemories,
  loadProfile,
  removeMemory,
  saveProfile,
} from './services/memoryStore';
import {
  ChatMessage,
  HudTab,
  MemoryCategory,
  MemoryItem,
  OrbState,
  UiAction,
  UserProfile,
} from './types/jarvis';

export default function App() {
  const [activeTab, setActiveTab] = useState<HudTab>('jarvis');
  const [profile, setProfile] = useState<UserProfile>({
    name: '',
    voiceName: 'Charon',
    wakeWordEnabled: false,
  });
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  // Messages & Fast Reply Mode
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [textInput, setTextInput] = useState('');
  const [isThinkingText, setIsThinkingText] = useState(false);
  const [fastMode, setFastMode] = useState(true);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const appendMessage = useCallback(
    (role: 'user' | 'jarvis', text: string, via: 'voice' | 'text', toolLogs?: string[]) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role,
          text,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          via,
          toolLogs,
        },
      ]);
      if (role === 'jarvis' && activeTabRef.current !== 'messages') {
        setUnreadMessages((c) => c + 1);
      }
    },
    []
  );

  // Hydrate persistent memory and profile on boot
  useEffect(() => {
    Promise.all([loadProfile(), loadMemories()]).then(([loadedProfile, loadedMemories]) => {
      setProfile(loadedProfile);
      setMemories(loadedMemories);
      setProfileLoaded(true);

      const greeting = loadedProfile.name
        ? `At your service, ${loadedProfile.name}. All primary systems are standing by.`
        : `Good day. I am J.A.R.V.I.S. Tell me how I should address you, and we shall begin.`;
      setMessages([
        {
          id: 'msg_boot',
          role: 'jarvis',
          text: greeting,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          via: 'text',
        },
      ]);
    });
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleUiAction = useCallback(
    async (action: UiAction) => {
      const p = action.payload;
      switch (action.type) {
        case 'save_memory': {
          const category = (p.category as MemoryCategory) || 'fact';
          const content = String(p.content || '');
          if (content) {
            const item = await addMemory(category, content, 'voice');
            setMemories((prev) => [item, ...prev]);
            if (content.toLowerCase().includes('name is') && !profile.name) {
              const extracted = content.split(/name is/i)[1]?.trim().replace(/[.!?]+$/, '');
              if (extracted) {
                const next = { ...profile, name: extracted };
                setProfile(next);
                await saveProfile(next);
              }
            }
          }
          break;
        }
        case 'delete_memory': {
          const q = String(p.query || '').toLowerCase();
          if (q) {
            setMemories((prev) => {
              const match = prev.find((m) => m.content.toLowerCase().includes(q));
              if (match) {
                removeMemory(match.id);
                return prev.filter((m) => m.id !== match.id);
              }
              return prev;
            });
          }
          break;
        }
        case 'switch_tab': {
          const raw = String(p.tab || 'jarvis');
          const t = raw as HudTab;
          if (['jarvis', 'messages', 'memory'].includes(t)) {
            setActiveTab(t);
            if (t === 'messages') setUnreadMessages(0);
          }
          break;
        }
      }
    },
    [profile]
  );

  const liveVoice = useLiveVoice({
    userName: profile.name,
    memories,
    voiceName: profile.voiceName,
    wakeWordEnabled: profile.wakeWordEnabled,
    onUserTranscript: (text) => appendMessage('user', text, 'voice'),
    onJarvisTranscript: (text) => appendMessage('jarvis', text, 'voice'),
    onUiAction: handleUiAction,
    onError: (msg) => setErrorBanner(msg),
  });

  const handleToggleVoice = useCallback(() => {
    setErrorBanner(null);
    if (liveVoice.liveState === 'disconnected') {
      liveVoice.startSession(false);
    } else {
      liveVoice.stopSession();
    }
  }, [liveVoice]);

  const sendTextCommand = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setErrorBanner(null);
      appendMessage('user', trimmed, 'text');
      setTextInput('');

      if (liveVoice.liveState !== 'disconnected') {
        liveVoice.sendLiveText(trimmed);
        return;
      }

      setIsThinkingText(true);
      try {
        const res = await fetch('/api/jarvis/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: trimmed,
            history: messages.slice(-10).map((m) => ({
              role: m.role === 'jarvis' ? 'model' : 'user',
              text: m.text,
            })),
            userName: profile.name,
            memories,
            localTime: new Date().toLocaleString(),
            fastMode,
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          uiActions?: UiAction[];
          toolLogs?: string[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'JARVIS brain request failed.');
        }

        for (const action of data.uiActions || []) {
          await handleUiAction(action);
        }

        appendMessage('jarvis', data.reply || 'Very good.', 'text', data.toolLogs);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to reach JARVIS.');
      } finally {
        setIsThinkingText(false);
      }
    },
    [appendMessage, fastMode, handleUiAction, liveVoice, memories, messages, profile.name]
  );

  const orbState: OrbState = useMemo(() => {
    if (isThinkingText || liveVoice.liveState === 'thinking' || liveVoice.liveState === 'connecting') {
      return 'thinking';
    }
    if (liveVoice.liveState === 'speaking') return 'speaking';
    if (liveVoice.liveState === 'listening') return 'listening';
    if (profile.wakeWordEnabled) return 'wake_standby';
    return 'idle';
  }, [isThinkingText, liveVoice.liveState, profile.wakeWordEnabled]);

  const handleFirstLaunchName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) return;
    const next = { ...profile, name: cleaned };
    setProfile(next);
    await saveProfile(next);
    const mem = await addMemory('fact', `User's name is ${cleaned}`, 'manual');
    setMemories((prev) => [mem, ...prev]);
    setNameDraft('');
    appendMessage('jarvis', `Splendid. Pleasure to meet you, ${cleaned}. How may I assist you today?`, 'text');
  };

  return (
    <div className="min-h-screen bg-[#04070D] text-slate-100 holo-grid relative flex flex-col">
      <div className="pointer-events-none fixed inset-0 holo-radial" aria-hidden="true" />

      {/* Top Bar — Strict 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#04070D]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('jarvis')}
            className="font-display text-lg font-bold tracking-wider text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            J.A.R.V.I.S.
          </button>

          {/* Zone 2: 3 concise single-line nav links (desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'jarvis', label: 'Jarvis' },
                { id: 'messages', label: unreadMessages > 0 ? `Messages (${unreadMessages})` : 'Messages' },
                { id: 'memory', label: 'Memory' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'messages') setUnreadMessages(0);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'text-cyan-300 border-b border-cyan-400'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer ${
                liveVoice.liveState === 'disconnected'
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{liveVoice.liveState === 'disconnected' ? 'Voice Link' : 'End Voice'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pt-5 pb-24 md:pb-10">
        {errorBanner && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SECTION 1: J.A.R.V.I.S. Orb & Voice Core */}
        {activeTab === 'jarvis' && (
          <div className="mx-auto max-w-4xl">
            <section className="flex flex-col items-center rounded-2xl border border-slate-800/80 bg-[#080E1A]/85 p-5 sm:p-8">
              <div className="w-full flex flex-wrap items-center justify-between gap-3 mb-4">
                <HudTelemetryStrip wakeWordEnabled={profile.wakeWordEnabled} />
                <PWAInstallButton />
              </div>

              {/* First-launch inline name greeting */}
              {profileLoaded && !profile.name && (
                <form
                  onSubmit={handleFirstLaunchName}
                  className="mb-4 w-full max-w-xl rounded-xl border border-cyan-500/35 bg-cyan-950/20 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Enter your name so JARVIS knows how to address you..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950/90 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none min-h-[42px]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors min-h-[42px] whitespace-nowrap cursor-pointer"
                  >
                    Calibrate
                  </button>
                </form>
              )}

              {/* 4HD Animated Arc Reactor Orb */}
              <div className="py-3 sm:py-6">
                <ArcReactorOrb
                  state={orbState}
                  inputAnalyserRef={liveVoice.inputAnalyserRef}
                  outputAnalyserRef={liveVoice.outputAnalyserRef}
                  onToggleVoice={handleToggleVoice}
                />
              </div>

              {/* Voice Action Controls */}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 w-full">
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors min-h-[44px] cursor-pointer ${
                    liveVoice.liveState === 'disconnected'
                      ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                      : 'bg-rose-500/20 text-rose-200 border border-rose-500/40 hover:bg-rose-500/30'
                  }`}
                >
                  <Radio className="h-4 w-4" />
                  {liveVoice.liveState === 'disconnected' ? 'Start Voice Link' : 'End Voice Link'}
                </button>

                {liveVoice.liveState !== 'disconnected' && (
                  <button
                    type="button"
                    onClick={() => liveVoice.setIsMuted((m) => !m)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors min-h-[44px] cursor-pointer ${
                      liveVoice.isMuted
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/40'
                    }`}
                  >
                    {liveVoice.isMuted ? (
                      <>
                        <MicOff className="h-4 w-4" />
                        Unmute Mic
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4 text-cyan-300" />
                        Mute Mic
                      </>
                    )}
                  </button>
                )}

                {liveVoice.wakeSupported && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...profile, wakeWordEnabled: !profile.wakeWordEnabled };
                      setProfile(next);
                      saveProfile(next);
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium transition-colors min-h-[44px] cursor-pointer ${
                      profile.wakeWordEnabled
                        ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Ear className="h-4 w-4" />
                    Hey Jarvis: {profile.wakeWordEnabled ? 'On' : 'Off'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('messages');
                    setUnreadMessages(0);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200 transition-colors min-h-[44px] cursor-pointer"
                >
                  <MessageSquare className="h-4 w-4 text-cyan-300" />
                  <span>
                    Open Messages{unreadMessages > 0 ? ` (${unreadMessages})` : ''}
                  </span>
                </button>
              </div>

              {/* Latest Spoken/Text Caption Preview */}
              {messages.length > 0 && (
                <div className="mt-6 w-full max-w-2xl rounded-xl border border-slate-800/90 bg-slate-950/60 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-cyan-300/80">
                      Latest Response
                    </p>
                    <p className="mt-0.5 text-sm text-slate-200 truncate">
                      {messages[messages.length - 1]?.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('messages');
                      setUnreadMessages(0);
                    }}
                    className="text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    View Thread
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* SECTION 2: Dedicated Messages & Fast Replies */}
        {activeTab === 'messages' && (
          <div className="mx-auto max-w-4xl">
            <section className="flex flex-col rounded-2xl border border-slate-800/80 bg-[#080E1A]/90 overflow-hidden h-[calc(100vh-11rem)] md:h-[calc(100vh-8.5rem)] min-h-[480px]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-100">
                    Messages
                  </h2>
                  <p className="text-xs text-slate-400">
                    {liveVoice.liveState !== 'disconnected'
                      ? 'Synced with active voice link'
                      : fastMode
                      ? 'Fast reply mode active'
                      : 'Deep reasoning mode active'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFastMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] cursor-pointer ${
                      fastMode
                        ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    <Zap className="h-3.5 w-3.5" />
                    {fastMode ? 'Fast Replies: On' : 'Fast Replies: Off'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] cursor-pointer ${
                      liveVoice.liveState === 'disconnected'
                        ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/40'
                        : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    {liveVoice.liveState === 'disconnected' ? 'Voice Link' : 'End Voice'}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-50'
                          : 'bg-[#0E1729] border border-slate-800 text-slate-100'
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                        <span>{msg.role === 'jarvis' ? 'J.A.R.V.I.S.' : profile.name || 'You'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{msg.timestamp}</span>
                        {msg.via && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{msg.via}</span>
                          </>
                        )}
                        {msg.toolLogs && msg.toolLogs.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-cyan-300/80">{msg.toolLogs.join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                {isThinkingText && (
                  <div className="flex items-start">
                    <div className="rounded-xl border border-slate-800 bg-[#0E1729] px-4 py-2.5 text-xs font-mono text-cyan-300">
                      {fastMode ? 'Replying...' : 'Analyzing...'}
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* One-Tap Fast Reply Suggestions */}
              <div className="border-t border-slate-800/60 bg-[#060B15]/80 px-3 pt-2.5 pb-1.5 flex items-center gap-2 overflow-x-auto">
                {[
                  'Hello Jarvis',
                  'Give me a quick status check',
                  'What do you remember about me?',
                  'Remember that I prefer brief answers',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isThinkingText}
                    onClick={() => sendTextCommand(prompt)}
                    className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Text Chat Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendTextCommand(textInput);
                }}
                className="p-3 flex items-center gap-2 bg-[#060B15]"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type a message or command to JARVIS..."
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none min-h-[44px]"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim() || isThinkingText}
                  aria-label="Send message"
                  className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </section>
          </div>
        )}

        {/* SECTION 3: Persistent Memory */}
        {activeTab === 'memory' && (
          <div className="mx-auto max-w-4xl">
            <MemoryPanel
              profile={profile}
              memories={memories}
              onUpdateProfile={(next) => {
                setProfile(next);
                saveProfile(next);
              }}
              onAddMemory={async (cat, content) => {
                const item = await addMemory(cat, content, 'manual');
                setMemories((prev) => [item, ...prev]);
              }}
              onDeleteMemory={async (id) => {
                await removeMemory(id);
                setMemories((prev) => prev.filter((m) => m.id !== id));
              }}
              onClearAll={async () => {
                await clearAllMemories();
                setMemories([]);
              }}
            />
          </div>
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (3 sections) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/90 bg-[#04070D]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-3 h-14 items-center">
          {(
            [
              { id: 'jarvis', label: 'Jarvis', icon: Radio },
              { id: 'messages', label: 'Messages', icon: MessageSquare },
              { id: 'memory', label: 'Memory', icon: Brain },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  if (id === 'messages') setUnreadMessages(0);
                }}
                className={`relative flex flex-col items-center justify-center h-full gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-cyan-300' : 'text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
                {id === 'messages' && unreadMessages > 0 && (
                  <span className="absolute top-1.5 right-6 rounded-full bg-cyan-400 px-1.5 text-[10px] font-mono font-bold text-slate-950">
                    {unreadMessages}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
