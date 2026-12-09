import { ChatAttachment, ChatMessage } from '../../types/jarvis';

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

const LS_SERVER_URL = 'jarvis_server_url_v1';

export function getSavedServerUrl(): string {
  try {
    return (localStorage.getItem(LS_SERVER_URL) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(LS_SERVER_URL, clean);
    } else {
      localStorage.removeItem(LS_SERVER_URL);
    }
  } catch {
    // ignore storage errors
  }
}

export function getApiBaseUrl(): string {
  const saved = getSavedServerUrl();
  if (saved) return saved;
  return (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
}

export function getWsBaseUrl(): string {
  const apiBase = getApiBaseUrl();
  if (apiBase) {
    return apiBase.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export async function checkJarvisServerHealth(customUrl?: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const base =
    customUrl !== undefined
      ? customUrl.trim().replace(/\/+$/, '')
      : getApiBaseUrl();

  try {
    const res = await fetch(`${base}/api/health`);
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean };
      if (data.ok) {
        return { ok: true, message: 'Connected to JARVIS server.' };
      }
    }
    return {
      ok: false,
      message:
        'No JARVIS server responded at this address. Static hosts like GitHub Pages do not run the backend.',
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach that server URL. Check the address and try again.',
    };
  }
}

export async function streamJarvisChat(opts: {
  messages: Array<{
    role: 'user' | 'jarvis';
    text: string;
    attachments?: Array<{ name: string; mimeType: string; data?: string }>;
  }>;
  userName?: string;
  voiceMode?: boolean;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/api/jarvis/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: opts.messages,
      userName: opts.userName,
      voiceMode: opts.voiceMode,
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    let errText =
      res.status === 404 || res.status === 405
        ? 'GitHub Pages only hosts the screen — no JARVIS backend is connected. Open your live app URL or set a Server URL in Settings.'
        : 'Could not reach JARVIS.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) errText = data.error;
    } catch {
      // ignore non-JSON error bodies (e.g., GitHub Pages 404 HTML)
    }
    throw new Error(errText);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    throw new Error(
      'GitHub Pages only hosts the screen — no JARVIS backend is connected. Open your live app URL or set a Server URL in Settings.'
    );
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming is unavailable in this browser.');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    for (const evt of events) {
      for (const line of evt.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;
        const payload = JSON.parse(jsonStr) as {
          delta?: string;
          done?: boolean;
          error?: string;
        };
        if (payload.error) {
          throw new Error(payload.error);
        }
        if (payload.delta) {
          opts.onDelta(payload.delta);
        }
      }
    }
  }
}
