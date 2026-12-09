import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Mic,
  MicOff,
  Paperclip,
  PhoneCall,
  Send,
  X,
} from 'lucide-react';
import { readAttachmentFile, streamJarvisChat } from '../modules/chat/chatStore';
import { ChatAttachment, ChatMessage, EnglishAccent } from '../types/jarvis';

interface MessagesScreenProps {
  messages: ChatMessage[];
  userName: string;
  speechAccent: EnglishAccent;
  onAppendMessage: (msg: ChatMessage) => void;
  onUpdateMessageText: (id: string, text: string) => void;
  onOpenConnections?: () => void;
  onOpenSettings?: () => void;
}

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_CHIPS = [
  { label: 'Summarize this', prompt: 'Summarize this clearly.' },
  { label: 'Explain simply', prompt: 'Explain this in simple terms.' },
  { label: 'Draft a reply', prompt: 'Draft a short, polite reply to this.' },
  { label: 'Help me plan', prompt: 'Help me make a simple step-by-step plan.' },
];

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const MessagesScreen: React.FC<MessagesScreenProps> = ({
  messages,
  userName,
  speechAccent,
  onAppendMessage,
  onUpdateMessageText,
  onOpenConnections,
  onOpenSettings,
}) => {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [typingOnly, setTypingOnly] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [expandedCalls, setExpandedCalls] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const speechRef = useRef<SpeechRecLike | null>(null);

  useEffect(() => {
    const el = timelineRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, typingOnly]);

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setChatError(null);
    const chosen = Array.from(fileList).slice(0, 4);
    try {
      const readAll = await Promise.all(
        chosen.map(async (f) => {
          if (f.size > 12 * 1024 * 1024) {
            throw new Error(`${f.name} is larger than 12 MB.`);
          }
          return readAttachmentFile(f);
        })
      );
      setAttachments((prev) => [...prev, ...readAll].slice(0, 5));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not attach file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleDictation = () => {
    if (isDictating && speechRef.current) {
      speechRef.current.stop();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setChatError('Voice dictation is not supported in this browser.');
      return;
    }

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = speechAccent || 'en-US';
    const baseText = input.trim();

    rec.onresult = (e) => {
      let spoken = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) spoken += e.results[i][0].transcript;
      }
      if (spoken.trim()) {
        setInput(baseText ? `${baseText} ${spoken.trim()}` : spoken.trim());
      }
    };
    rec.onerror = () => setIsDictating(false);
    rec.onend = () => {
      setIsDictating(false);
      speechRef.current = null;
    };

    speechRef.current = rec;
    setIsDictating(true);
    try {
      rec.start();
    } catch {
      setIsDictating(false);
    }
  };

  const sendMessage = async (overrideText?: string) => {
    const textToSend = (overrideText ?? input).trim();
    if ((!textToSend && attachments.length === 0) || isStreaming) return;

    const lower = textToSend.toLowerCase();
    if (
      onOpenConnections &&
      (lower.includes('connect my accounts') ||
        lower.includes('open connections') ||
        lower.includes('connect accounts'))
    ) {
      if (overrideText === undefined) setInput('');
      onOpenConnections();
      return;
    }

    setChatError(null);
    const currentAttachments = [...attachments];
    if (overrideText === undefined) setInput('');
    setAttachments([]);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      kind: 'text',
      role: 'user',
      text: textToSend || (currentAttachments.length > 0 ? 'Please inspect this attachment.' : ''),
      timestamp: new Date().toISOString(),
      attachments: currentAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        data: a.data,
      })),
    };

    const assistantId = `j_${Date.now() + 1}`;
    onAppendMessage(userMsg);
    setIsStreaming(true);
    setTypingOnly(true);

    let accumulated = '';
    let createdAssistantBubble = false;

    const historyPayload = [
      ...messages
        .filter((m) => m.kind === 'text' || m.kind === 'call-record')
        .slice(-16)
        .map((m) => ({
          role: m.role,
          text:
            m.kind === 'call-record'
              ? `[Previous ${m.callTitle || 'Call'} summary: ${m.text}]`
              : m.text,
        })),
      {
        role: 'user' as const,
        text: userMsg.text,
        attachments: currentAttachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          data: a.data,
        })),
      },
    ];

    try {
      await streamJarvisChat({
        messages: historyPayload,
        userName,
        onDelta: (delta) => {
          accumulated += delta;
          if (!createdAssistantBubble) {
            createdAssistantBubble = true;
            setTypingOnly(false);
            onAppendMessage({
              id: assistantId,
              kind: 'text',
              role: 'jarvis',
              text: accumulated,
              timestamp: new Date().toISOString(),
            });
          } else {
            onUpdateMessageText(assistantId, accumulated);
          }
        },
      });

      if (!createdAssistantBubble) {
        setTypingOnly(false);
        onAppendMessage({
          id: assistantId,
          kind: 'text',
          role: 'jarvis',
          text: 'Done.',
          timestamp: new Date().toISOString(),
        });
      }
    } catch (err) {
      setTypingOnly(false);
      const errMsg = err instanceof Error ? err.message : 'Unable to send message.';
      setChatError(errMsg);
    } finally {
      setIsStreaming(false);
    }
  };

  const handleQuickChip = (chip: { label: string; prompt: string }) => {
    if (attachments.length > 0 || input.trim().length > 0) {
      const combined = input.trim() ? `${chip.label}: ${input.trim()}` : chip.prompt;
      setInput('');
      void sendMessage(combined);
    } else {
      setInput(`${chip.label}: `);
      textareaRef.current?.focus();
    }
  };

  return (
    <div className="flex flex-col h-full max-w-2xl mx-auto">
      {/* Chat Timeline */}
      <div ref={timelineRef} className="flex-1 min-h-0 overflow-y-auto px-1 py-2 space-y-3">
        {messages.length === 0 && !typingOnly && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <div className="glass-panel rounded-3xl p-6 max-w-sm space-y-2">
              <p className="font-display text-sm font-bold text-[#4FC3FF]">
                MESSAGE JARVIS
              </p>
              <p className="text-sm text-[#EAF4FF]/75 leading-relaxed">
                Ask anything, dictate a note, or attach a photo or PDF for JARVIS to read and explain.
              </p>
            </div>
          </div>
        )}

        {messages.map((msg) => {
          if (msg.kind === 'call-record') {
            const isOpen = Boolean(expandedCalls[msg.id]);
            const hasTranscript = (msg.callTranscript?.length || 0) > 0;
            return (
              <div key={msg.id} className="flex justify-start">
                <div className="glass-panel max-w-[88%] sm:max-w-[80%] rounded-3xl rounded-bl-lg px-4 py-3 text-sm text-[#EAF4FF] space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#4FC3FF]">
                      <PhoneCall className="h-3.5 w-3.5" />
                      <span>{msg.callTitle || 'Call'}</span>
                    </div>
                    <span className="font-display text-[11px] text-[#EAF4FF]/60 tabular-nums">
                      {formatDuration(msg.callDurationSec)}
                    </span>
                  </div>

                  <p className="text-sm text-[#EAF4FF]/90 leading-relaxed">{msg.text}</p>

                  {hasTranscript && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCalls((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#4FC3FF] hover:underline cursor-pointer"
                      >
                        {isOpen ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Hide transcript
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            View transcript ({msg.callTranscript?.length})
                          </>
                        )}
                      </button>

                      {isOpen && (
                        <div className="mt-2 rounded-2xl border border-[#4FC3FF]/20 bg-[#050B1A]/75 p-3 space-y-1.5 max-h-52 overflow-y-auto text-xs">
                          {msg.callTranscript?.map((line) => (
                            <p key={line.id} className="leading-relaxed">
                              <span
                                className={`font-semibold mr-1.5 ${
                                  line.speaker === 'user' ? 'text-[#4FC3FF]' : 'text-[#EAF4FF]'
                                }`}
                              >
                                {line.speaker === 'user' ? 'You:' : 'JARVIS:'}
                              </span>
                              <span className="text-[#EAF4FF]/80">{line.text}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }

          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[86%] sm:max-w-[78%] rounded-3xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                  isUser
                    ? 'bg-[#2F80FF] text-white rounded-br-lg shadow-[0_4px_18px_rgba(47,128,255,0.35)]'
                    : 'glass-panel text-[#EAF4FF] rounded-bl-lg'
                }`}
              >
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {msg.attachments.map((att) =>
                      att.data && att.mimeType.startsWith('image/') ? (
                        <img
                          key={att.id}
                          src={`data:${att.mimeType};base64,${att.data}`}
                          alt={att.name}
                          className="max-h-40 rounded-2xl object-cover border border-white/20"
                        />
                      ) : (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-black/25 px-2.5 py-1 text-xs"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {att.name}
                        </span>
                      )
                    )}
                  </div>
                )}
                {msg.text}
              </div>
            </div>
          );
        })}

        {/* Typing Indicator */}
        {typingOnly && (
          <div className="flex justify-start">
            <div className="glass-panel rounded-3xl rounded-bl-lg px-4 py-3.5 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#4FC3FF] animate-bounce [animation-delay:-0.2s]" />
              <span className="h-2 w-2 rounded-full bg-[#4FC3FF] animate-bounce [animation-delay:-0.1s]" />
              <span className="h-2 w-2 rounded-full bg-[#4FC3FF] animate-bounce" />
            </div>
          </div>
        )}

      </div>

      {/* Bottom Composer */}
      <div className="pt-2 space-y-2">
        {chatError && (
          <div className="rounded-2xl border border-rose-400/40 bg-rose-950/60 px-3.5 py-2 text-xs text-rose-100 flex items-start justify-between gap-2">
            <div className="space-y-1.5">
              <p className="leading-snug">{chatError}</p>
              {onOpenSettings && /settings|server url|github pages|static/i.test(chatError) && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center rounded-xl border border-[#4FC3FF]/50 bg-[#050B1A]/80 px-2.5 py-1 text-[11px] font-semibold text-[#4FC3FF] hover:bg-[#2F80FF]/25 cursor-pointer"
                >
                  Open Settings
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setChatError(null)}
              aria-label="Dismiss error"
              className="text-rose-200 hover:text-white cursor-pointer shrink-0 pt-0.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Quick-Start Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={isStreaming}
              onClick={() => handleQuickChip(chip)}
              className="shrink-0 rounded-full border border-[#4FC3FF]/25 bg-[#0D1B3A]/75 px-3.5 py-1.5 text-xs font-medium text-[#EAF4FF] hover:border-[#4FC3FF] hover:bg-[#2F80FF]/25 transition-colors disabled:opacity-45 min-h-[36px] cursor-pointer"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Pending Attachment Previews */}
        {attachments.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="relative flex items-center gap-2 rounded-2xl border border-[#4FC3FF]/35 bg-[#0D1B3A]/90 px-2.5 py-1.5 shrink-0"
              >
                {att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="h-9 w-9 rounded-xl object-cover"
                  />
                ) : (
                  <FileText className="h-5 w-5 text-[#4FC3FF]" />
                )}
                <span className="max-w-[120px] truncate text-xs text-[#EAF4FF]">
                  {att.name}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  aria-label={`Remove ${att.name}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[#EAF4FF]/80 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Input Row */}
        <div className="glass-panel rounded-3xl p-2 flex items-end gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf,.txt,.md,.csv"
            onChange={(e) => void handleAttachFiles(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo or PDF"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#4FC3FF] hover:bg-white/5 transition-colors cursor-pointer"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Message JARVIS..."
            className="flex-1 min-w-0 max-h-28 bg-transparent py-2.5 px-1 text-sm text-[#EAF4FF] placeholder:text-[#EAF4FF]/45 focus:outline-none resize-none"
          />

          <button
            type="button"
            onClick={toggleDictation}
            aria-label={isDictating ? 'Stop voice dictation' : 'Dictate message'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors cursor-pointer ${
              isDictating
                ? 'bg-[#4FC3FF] text-[#050B1A]'
                : 'text-[#EAF4FF]/75 hover:text-[#4FC3FF] hover:bg-white/5'
            }`}
          >
            {isDictating ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          <button
            type="button"
            disabled={isStreaming || (!input.trim() && attachments.length === 0)}
            onClick={() => void sendMessage()}
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#2F80FF] text-white hover:bg-[#4FC3FF] hover:text-[#050B1A] transition-colors disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
