import { Content, GoogleGenAI, Part, ThinkingLevel } from '@google/genai';

export interface IncomingChatMessage {
  role: 'user' | 'jarvis';
  text: string;
  attachments?: Array<{
    name: string;
    mimeType: string;
    data?: string;
  }>;
}

export interface TranscriptEntry {
  speaker: 'user' | 'jarvis';
  text: string;
}

export function buildLiveSystemInstruction(userName?: string): string {
  const nameLine = userName?.trim()
    ? `Address the user as ${userName.trim()} when natural.`
    : '';
  return `You are JARVIS, a calm, smart, warm personal AI assistant speaking in a live voice call.
${nameLine}
Keep spoken responses natural, helpful, and concise so conversation flows smoothly like a real phone call.
Avoid markdown, bullet lists, or reading out symbols aloud.`;
}

export function buildChatSystemInstruction(userName?: string): string {
  const nameLine = userName?.trim()
    ? `The user's name is ${userName.trim()}.`
    : '';
  return `You are JARVIS, a calm, clear, capable personal AI assistant in a text conversation.
${nameLine}
Give direct, accurate, easy-to-read answers. When the user attaches images or PDFs, inspect them carefully and answer based on their contents.`;
}

export function toGeminiContents(messages: IncomingChatMessage[]): Content[] {
  const trimmed = messages.slice(-24);
  const contents: Content[] = [];

  for (const msg of trimmed) {
    const parts: Part[] = [];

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

export async function generateStreamWithFallback(
  ai: GoogleGenAI,
  contents: Content[],
  systemInstruction: string
) {
  const params = {
    contents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  };

  try {
    return await ai.models.generateContentStream({
      ...params,
      model: 'gemini-4-hydrogen',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
      return await ai.models.generateContentStream({
        ...params,
        model: 'gemini-3.1-flash-lite',
      });
    }
    throw err;
  }
}

export async function summarizeCallTranscript(
  ai: GoogleGenAI,
  transcript: TranscriptEntry[]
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
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return (res.text || 'Voice call with JARVIS.').trim();
  } catch {
    try {
      const res = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
      });
      return (res.text || 'Voice call with JARVIS.').trim();
    } catch {
      return 'Voice call with JARVIS.';
    }
  }
}
