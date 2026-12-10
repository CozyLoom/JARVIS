import {
  JARVIS_BACKEND_URL,
  JARVIS_FALLBACK_MODELS,
  JARVIS_PRIMARY_MODEL,
} from '../../config/jarvisConfig';

export interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GeminiRequestBody {
  systemInstruction?: {
    parts: Array<{ text: string }>;
  };
  contents: GeminiContent[];
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
  };
}

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
  message?: string;
}

let primaryCooldownUntil = 0;

function isPrimaryInCooldown(): boolean {
  return Date.now() < primaryCooldownUntil;
}

function markPrimaryCooldown(): void {
  primaryCooldownUntil = Date.now() + 15 * 60 * 1000;
}

function shouldFallbackModel(status: number, message: string): boolean {
  const lower = message.toLowerCase();
  return (
    status === 429 ||
    status === 404 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('not found') ||
    lower.includes('not supported') ||
    lower.includes('publisher model')
  );
}

function extractTextFromGeminiResponse(raw: unknown): string {
  const extractOne = (payload: GeminiResponsePayload): string => {
    const parts = payload.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('');
  };

  if (Array.isArray(raw)) {
    return raw.map((item) => extractOne(item as GeminiResponsePayload)).join('').trim();
  }

  if (raw && typeof raw === 'object') {
    return extractOne(raw as GeminiResponsePayload).trim();
  }

  return '';
}

async function postToJarvisBackend(
  model: string,
  body: GeminiRequestBody,
  signal?: AbortSignal
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(JARVIS_BACKEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, body }),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'Backend blocked by Cloudflare Access or CORS on jarvis-api.kimanaipaulpeter.workers.dev.'
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const preview = await res.text().catch(() => '');
    if (preview.includes('cloudflareaccess.com') || res.redirected) {
      throw new Error(
        'Cloudflare Access blocked the request to the Worker. Disable Cloudflare Access on jarvis-api.kimanaipaulpeter.workers.dev.'
      );
    }
    if (res.status === 403) {
      throw new Error(
        'Worker returned 403 Forbidden for this site Origin. Allow lowercase https://cozyloom.github.io in your Worker.'
      );
    }
    throw new Error(`Unexpected backend response (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as GeminiResponsePayload | GeminiResponsePayload[];

  if (!Array.isArray(data) && data.error) {
    const errMsg = data.error.message || data.error.status || `HTTP ${res.status}`;
    const err = new Error(errMsg) as Error & { statusCode?: number };
    err.statusCode = data.error.code || res.status;
    throw err;
  }

  if (!res.ok) {
    const errMsg =
      !Array.isArray(data) && data.message
        ? data.message
        : `Backend returned HTTP ${res.status}.`;
    const err = new Error(errMsg) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  }

  const text = extractTextFromGeminiResponse(data);
  if (!text) {
    throw new Error('JARVIS returned an empty response. Please try again.');
  }
  return text;
}

export async function callGeminiBackend(opts: {
  body: GeminiRequestBody;
  signal?: AbortSignal;
}): Promise<string> {
  const modelsToTry: string[] = isPrimaryInCooldown()
    ? [...JARVIS_FALLBACK_MODELS]
    : [JARVIS_PRIMARY_MODEL, ...JARVIS_FALLBACK_MODELS];

  let lastErr: unknown = null;

  for (const model of modelsToTry) {
    try {
      return await postToJarvisBackend(model, opts.body, opts.signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      lastErr = err;
      const status = (err as { statusCode?: number })?.statusCode ?? 0;
      const msg = err instanceof Error ? err.message : String(err);

      if (model === JARVIS_PRIMARY_MODEL && shouldFallbackModel(status, msg)) {
        markPrimaryCooldown();
      }

      if (shouldFallbackModel(status, msg) || status === 503) {
        continue;
      }

      throw err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('Unable to get a response from JARVIS right now.');
}
