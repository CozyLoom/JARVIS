import { ChatAttachment, ChatMessage, EnglishAccent, TranscriptLine } from '../../types/jarvis';
import { callGeminiBackend, GeminiContent, GeminiPart } from '../ai/geminiBackendClient';
import {
  buildChatSystemInstruction,
  buildVoiceCallSystemInstruction,
} from '../ai/jarvisPrompts';

const LS_CHAT_HISTORY = 'jarvis_chat_history_v2';

export function loadChatHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(LS_CHAT_HISTORY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatMessage[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

export function saveChatHistory(messages: ChatMessage[]): void {
  try {
    // Keep up to 60 messages and omit large base64 payloads from persistent storage
    const lightweight = messages.slice(-60).map((m) => ({
      ...m,
      attachments: m.attachments?.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
      })),
    }));
    localStorage.setItem(LS_CHAT_HISTORY, JSON.stringify(lightweight));
  } catch {
    // ignore storage quota errors
  }
}

export function clearChatHistoryStorage(): void {
  localStorage.removeItem(LS_CHAT_HISTORY);
}

export async function readAttachmentFile(file: File): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      const mimeType = file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      resolve({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType,
        data: base64,
        size: file.size,
        previewUrl: mimeType.startsWith('image/') ? result : undefined,
      });
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function toGeminiContents(
  messages: Array<{
    role: 'user' | 'jarvis';
    text: string;
    attachments?: Array<{ name: string; mimeType: string; data?: string }>;
  }>
): GeminiContent[] {
  const trimmed = messages.slice(-24);
  const contents: GeminiContent[] = [];

  for (const msg of trimmed) {
    const parts: GeminiPart[] = [];

    if (msg.attachments && msg.attachments.length > 0) {
      for (const att of msg.attachments) {
        if (att.data && att.mimeType) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.data,
            },
          });
        } else if (att.name) {
          parts.push({ text: `[Attached file: ${att.name}]` });
        }
      }
    }

    if (msg.text && msg.text.trim()) {
      parts.push({ text: msg.text.trim() });
    }

    if (parts.length === 0) continue;

    contents.push({
      role: msg.role === 'user' ? 'user' : 'model',
      parts,
    });
  }

  return contents;
}

export async function streamJarvisChat(opts: {
  messages: Array<{
    role: 'user' | 'jarvis';
    text: string;
    attachments?: Array<{ name: string; mimeType: string; data?: string }>;
  }>;
  userName?: string;
  voiceMode?: boolean;
  speechAccent?: EnglishAccent;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const contents = toGeminiContents(opts.messages);
  if (contents.length === 0) {
    throw new Error('Message content cannot be empty.');
  }

  const systemPrompt = opts.voiceMode
    ? buildVoiceCallSystemInstruction(opts.userName, opts.speechAccent)
    : buildChatSystemInstruction(opts.userName);

  const reply = await callGeminiBackend({
    body: {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
    },
    signal: opts.signal,
  });

  opts.onDelta(reply);
}

export async function summarizeCallTranscript(
  transcript: TranscriptLine[]
): Promise<string> {
  if (!transcript || transcript.length === 0) {
    return 'Brief voice call with JARVIS.';
  }

  const lines = transcript
    .map((t) => `${t.speaker === 'user' ? 'User' : 'JARVIS'}: ${t.text}`)
    .join('\n')
    .slice(0, 6000);

  const prompt = `Write ONE short, plain-English sentence (maximum 18 words) summarizing what was discussed in this call. Do not use quotes or bullet points.\n\nTranscript:\n${lines}`;

  try {
    return await callGeminiBackend({
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 64 },
      },
    });
  } catch {
    return 'Voice call with JARVIS.';
  }
}
