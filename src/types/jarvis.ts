export type MainTab = 'call' | 'messages';

export type CallState = 'idle' | 'connecting' | 'connected' | 'error';

export type OrbMode = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface VoiceOption {
  id: string;
  label: string;
  hint: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'Zephyr', label: 'Zephyr', hint: 'Calm, bright & balanced' },
  { id: 'Puck', label: 'Puck', hint: 'Warm & conversational' },
  { id: 'Charon', label: 'Charon', hint: 'Deep & steady' },
  { id: 'Kore', label: 'Kore', hint: 'Clear & gentle' },
  { id: 'Fenrir', label: 'Fenrir', hint: 'Crisp & energetic' },
  { id: 'Aoede', label: 'Aoede', hint: 'Soft & expressive' },
];

export interface TranscriptLine {
  id: string;
  speaker: 'user' | 'jarvis';
  text: string;
  timestamp: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // base64 without data-URI prefix
  size: number;
  previewUrl?: string; // only kept in-memory or lightweight thumbnail for images
}

export interface ChatMessage {
  id: string;
  kind: 'text' | 'call-record';
  role: 'user' | 'jarvis';
  text: string;
  timestamp: string;
  attachments?: Array<{
    id: string;
    name: string;
    mimeType: string;
    data?: string;
  }>;
  callTitle?: string; // e.g. "Call, Dec 8, 6:52 AM"
  callDurationSec?: number;
  callTranscript?: TranscriptLine[];
}

export type EnglishAccent = 'en-US' | 'en-GB' | 'en-UG';

export interface AccentOption {
  id: EnglishAccent;
  label: string;
  hint: string;
}

export const ENGLISH_ACCENT_OPTIONS: AccentOption[] = [
  { id: 'en-US', label: 'English (US)', hint: 'Default en-US' },
  { id: 'en-GB', label: 'English (UK)', hint: 'British en-GB' },
  { id: 'en-UG', label: 'English (Uganda)', hint: 'East African en-UG' },
];

export interface JarvisSettings {
  userName: string;
  voiceName: string;
  speechAccent: EnglishAccent;
}

export type GoogleServiceId = 'youtube' | 'gmail' | 'calendar' | 'drive' | 'contacts';

export type ConnectionStatus = 'connected' | 'not_connected' | 'needs_attention';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  service: string;
  action: string;
  detail: string;
  status: 'ok' | 'cancelled' | 'error';
}

export interface PendingConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}
