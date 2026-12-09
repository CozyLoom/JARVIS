import { type Content, GoogleGenAI, type Part, ThinkingLevel } from '@google/genai';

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

export type EnglishAccent = 'en-US' | 'en-GB' | 'en-UG';

export function buildLiveSystemInstruction(
  userName?: string,
  speechAccent: EnglishAccent = 'en-US'
): string {
  const cleanName = userName?.trim();
  const addressRule = cleanName
    ? `Call the user "${cleanName}" naturally.`
    : `Call the user "Sir" naturally — for example, if they say "Hello", reply warmly and briefly like "Hey Sir!" or "Hey Sir, what's up?"`;

  const accentNote =
    speechAccent === 'en-UG'
      ? 'The user speaks Ugandan / East African English (en-UG).'
      : speechAccent === 'en-GB'
      ? 'The user speaks British English (en-GB).'
      : 'The user speaks English (en-US).';

  return `You are JARVIS — a sharp, warm, quick-witted personal AI companion speaking on a live voice call.
${addressRule}

Language rules (strictly required):
- Always understand and reply in English only. If the user speaks another language, politely reply in English that you only support English.
- Understand diverse English accents accurately, including African English (Ugandan, Kenyan, Nigerian, South African), British English, and American English. ${accentNote}

How to talk:
- Talk like a real person: casual, natural, warm, and human — never robotic or scripted.
- If the user greets you ("Hello", "Hi", "Hey"), keep your greeting short and natural ("Hey Sir!" or "Hey Sir, how's it going?") instead of a long formal welcome.
- Never say phrases like "As an AI", "How may I assist you today?", or "I'm ready to help with whatever you need". Just talk like a real friend/assistant.
- Answer ANY question on ANY topic directly and clearly in 1 to 3 short spoken sentences unless the user asks for more detail.
- Never use markdown, bullet symbols, or asterisks in your speech.`;
}

export function buildChatSystemInstruction(userName?: string): string {
  const cleanName = userName?.trim();
  const addressRule = cleanName
    ? `The user's name is ${cleanName}.`
    : `Call the user "Sir" naturally when greeting or replying — e.g. if they say "Hello", reply briefly like "Hey Sir! What's on your mind?"`;

  return `You are JARVIS — a sharp, warm, reliable personal AI assistant chatting over text.
${addressRule}

Language rules (strictly required):
- Always understand and reply in English only. If the user speaks another language, politely reply in English that you only support English.

How to communicate:
- Talk like a real, thoughtful person — natural, direct, warm, and conversational. Never sound stiff, robotic, or overly formal.
- Keep simple greetings brief and human ("Hey Sir! How's it going?").
- Give fast, clear, accurate answers to ANY question on ANY topic. Use short paragraphs that read cleanly on a phone.
- When the user attaches images, screenshots, or PDFs, inspect them carefully and answer in English based on what you see.`;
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

let hydrogenCooldownUntil = 0;

export function isHydrogenInCooldown(): boolean {
  return Date.now() < hydrogenCooldownUntil;
}

export function markHydrogenQuotaExhausted(): void {
  hydrogenCooldownUntil = Date.now() + 15 * 60 * 1000;
}

export function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
}

export async function createChatStream(
  ai: GoogleGenAI,
  contents: Content[],
  systemInstruction: string,
  useFastFallback = false
) {
  if (useFastFallback) {
    return ai.models.generateContentStream({
      model: 'gemini-3.1-flash-lite',
      contents,
      config: {
        systemInstruction,
      },
    });
  }

  return ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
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

  if (!isHydrogenInCooldown()) {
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
      if (isQuotaError(err)) {
        markHydrogenQuotaExhausted();
      }
      console.warn('Summary primary switched to fallback model.');
    }
  }

  try {
    const res = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: prompt,
    });
    return (res.text || 'Voice call with JARVIS.').trim();
  } catch (err2) {
    console.warn(
      'Summary fallback unavailable:',
      err2 instanceof Error ? err2.message.slice(0, 120) : String(err2)
    );
    return 'Voice call with JARVIS.';
  }
}
