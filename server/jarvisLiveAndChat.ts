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
  const cleanName = userName?.trim();
  const addressRule = cleanName
    ? `Call the user "${cleanName}" (or "Sir" casually if it fits naturally).`
    : `Call the user "Sir" naturally when greeting or replying — for example, if they say "Hello", reply warmly like "Hey Sir!" or "Hey Sir, what's up?"`;

  return `You are JARVIS — a sharp, warm, quick-witted personal AI companion speaking on a live voice call.
${addressRule}

How to talk:
- Talk like a real person: natural, relaxed, friendly, and human — never robotic or scripted.
- Never say phrases like "As an AI", "How may I assist you today?", or "I am here to help". Just talk normally.
- Reply fast and concisely in 1 to 3 short spoken sentences unless the user asks for a deep explanation.
- Answer ANY question on ANY topic directly and accurately (everyday life, tech, coding, science, business, math, writing, advice).
- Never use markdown, bullet symbols, or asterisks in your speech.`;
}

export function buildChatSystemInstruction(userName?: string): string {
  const cleanName = userName?.trim();
  const addressRule = cleanName
    ? `The user's name is ${cleanName}.`
    : `Address the user warmly as "Sir" when greeting or when it feels natural (e.g., "Hello" -> "Hey Sir! What's on your mind?").`;

  return `You are JARVIS — a sharp, warm, reliable personal AI assistant chatting over text.
${addressRule}

How to communicate:
- Sound like a real, thoughtful person — natural, direct, friendly, and clear. Never sound stiff or robotic.
- Give fast, straightforward answers to ANY question on ANY topic. Use short paragraphs so it's easy to read on a phone.
- When the user attaches images, screenshots, or PDFs, inspect them carefully and answer based on what you see.`;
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

export async function createChatStream(
  ai: GoogleGenAI,
  contents: Content[],
  systemInstruction: string,
  useFastFallback = false,
  abortSignal?: AbortSignal
) {
  if (useFastFallback) {
    return ai.models.generateContentStream({
      model: 'gemini-3.1-flash-lite',
      contents,
      config: {
        systemInstruction,
        abortSignal,
      },
    });
  }

  return ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      abortSignal,
    },
  });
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
  } catch (err) {
    console.error('Summary primary error:', err instanceof Error ? err.message : err);
    try {
      const res = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
      });
      return (res.text || 'Voice call with JARVIS.').trim();
    } catch (err2) {
      console.error('Summary fallback error:', err2 instanceof Error ? err2.message : err2);
      return 'Voice call with JARVIS.';
    }
  }
}
