import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  InteractionStatus,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
} from '@google/genai';
import {
  buildChatSystemInstruction,
  buildLiveSystemInstruction,
  createChatStream,
  IncomingChatMessage,
  summarizeCallTranscript,
  toGeminiContents,
  TranscriptEntry,
} from './server/jarvisLiveAndChat.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Standard client for text chat streaming and call summaries
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client required for Gemini Live API (BidiGenerateContent)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const app = express();
app.use(express.json({ limit: '25mb' }));

// Allow cross-origin requests from static deployments (e.g., GitHub Pages) when VITE_API_BASE_URL is configured
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'jarvis-live-and-chat' });
});

// Streaming text + multimodal (images, PDFs) chat endpoint (SSE)
app.post('/api/jarvis/chat', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    return;
  }

  const { messages, userName } = req.body as {
    messages?: IncomingChatMessage[];
    userName?: string;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'Please enter a message or attach a file.' });
    return;
  }

  const contents = toGeminiContents(messages);
  if (contents.length === 0) {
    res.status(400).json({ error: 'Message content cannot be empty.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': ok\n\n');

  let sentAnyDelta = false;
  const sysPrompt = buildChatSystemInstruction(userName);

  const attempts: Array<{ fastFallback: boolean; timeoutMs: number }> = [
    { fastFallback: false, timeoutMs: 12000 },
    { fastFallback: true, timeoutMs: 10000 },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      const stream = await createChatStream(
        ai,
        contents,
        sysPrompt,
        attempt.fastFallback,
        AbortSignal.timeout(attempt.timeoutMs)
      );
      for await (const chunk of stream) {
        const delta = chunk.text;
        if (delta) {
          sentAnyDelta = true;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    } catch (err) {
      lastErr = err;
      const raw = err instanceof Error ? err.message : String(err);
      console.error(`Chat attempt (fallback=${attempt.fastFallback}) error:`, raw);
      if (sentAnyDelta) break;
    }
  }

  // Last-resort non-streaming generateContent if stream timed out or returned 503
  if (!sentAnyDelta) {
    try {
      const single = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents,
        config: {
          systemInstruction: sysPrompt,
          abortSignal: AbortSignal.timeout(10000),
        },
      });
      if (single.text) {
        res.write(`data: ${JSON.stringify({ delta: single.text })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
        return;
      }
    } catch (singleErr) {
      lastErr = singleErr;
      console.error(
        'Non-stream chat error:',
        singleErr instanceof Error ? singleErr.message : singleErr
      );
    }
  }

  const raw = lastErr instanceof Error ? lastErr.message : 'Unable to reach JARVIS.';
  const isTransient =
    raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand');
  const friendly = isTransient
    ? 'AI service is briefly busy. Please try again in a moment.'
    : `Unable to get a response right now (${raw.slice(0, 120)}).`;
  res.write(`data: ${JSON.stringify({ error: friendly })}\n\n`);
  res.end();
});

// One-line call summary endpoint
app.post('/api/jarvis/summarize-call', async (req, res) => {
  try {
    const { transcript } = req.body as { transcript?: TranscriptEntry[] };
    const summary = await summarizeCallTranscript(ai, Array.isArray(transcript) ? transcript : []);
    res.json({ summary });
  } catch {
    res.json({ summary: 'Voice call with JARVIS.' });
  }
});

const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede']);

async function startServer() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/api/jarvis/live') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({ type: 'error', message: 'GEMINI_API_KEY is missing on the server.' })
      );
      clientWs.close();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const requestedVoice = reqUrl.searchParams.get('voice') || 'Zephyr';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Zephyr';
    const userName = reqUrl.searchParams.get('name') || '';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    const pingTimer = setInterval(() => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.ping();
      }
    }, 25000);

    const sendToClient = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: buildLiveSystemInstruction(userName),
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (!content) return;

            if (content.interrupted) {
              sendToClient({ type: 'interrupted' });
            }

            if (content.inputTranscription?.text) {
              sendToClient({
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              sendToClient({
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content.turnComplete) {
              sendToClient({ type: 'turnComplete' });
            }

            if (content.interactionStatus === InteractionStatus.IN_PROGRESS) {
              sendToClient({ type: 'interactionStatus', status: 'in_progress' });
            } else if (content.interactionStatus === InteractionStatus.IDLE) {
              sendToClient({ type: 'interactionStatus', status: 'idle' });
            }
          },
          onerror: (err) => {
            console.error('Gemini Live callback error:', err);
            sendToClient({
              type: 'error',
              message: 'Voice call connection interrupted. Please try calling again.',
            });
          },
          onclose: () => {
            if (!isClosed) {
              sendToClient({ type: 'closed' });
            }
          },
        },
      });

      if (isClosed) {
        clearInterval(pingTimer);
        session.close();
        return;
      }

      sendToClient({ type: 'ready' });
    } catch (err) {
      clearInterval(pingTimer);
      const msg = err instanceof Error ? err.message : 'Unable to start Gemini Live call.';
      console.error('Gemini Live connect failed:', msg);
      sendToClient({
        type: 'error',
        message: 'Could not connect to live voice service right now. Please try again.',
      });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string; audio?: string };
        if (parsed.type === 'audio' && parsed.audio) {
          session.sendRealtimeInput({
            audio: {
              data: parsed.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      clearInterval(pingTimer);
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : { server },
        ...(disableHmr ? { ws: false } : {}),
      },
      plugins: disableHmr
        ? [
            {
              name: 'disable-hmr-client-ws',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                    'const transport = normalizeModuleRunnerTransport({ connect() {}, async disconnect() {}, send() {} });'
                  );
                }
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
