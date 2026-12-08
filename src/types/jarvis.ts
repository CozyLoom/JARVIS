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

export interface JarvisSettings {
  userName: string;
  voiceName: string;
}
