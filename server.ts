import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  Content,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Part,
  ThinkingLevel,
} from '@google/genai';
import {
  buildJarvisSystemInstruction,
  executeJarvisTool,
  JARVIS_TOOL_DECLARATIONS,
  MemoryItem,
  UiAction,
} from './server/jarvisTools.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'jarvis-server' });
});

// Fast text & memory tool-calling chat endpoint
app.post('/api/jarvis/chat', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const { message, history = [], userName, memories = [], localTime, fastMode = true } =
      req.body as {
        message?: string;
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        userName?: string;
        memories?: MemoryItem[];
        localTime?: string;
        fastMode?: boolean;
      };

    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const systemInstruction = buildJarvisSystemInstruction({
      userName,
      memories,
      isLiveVoice: false,
      localTime,
    });

    const contents: Content[] = [
      ...history.slice(-12).map((h) => ({
        role: h.role,
        parts: [{ text: h.text }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const allUiActions: UiAction[] = [];
    const toolLogs: string[] = [];

    let finalReply = '';
    for (let step = 0; step < 4; step++) {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: fastMode ? ThinkingLevel.LOW : ThinkingLevel.HIGH,
          },
          tools: [{ functionDeclarations: JARVIS_TOOL_DECLARATIONS }],
        },
      });

      const candidateContent = response.candidates?.[0]?.content;
      const calls = response.functionCalls;

      if (!calls || calls.length === 0) {
        finalReply = response.text || 'At your service.';
        break;
      }

      if (candidateContent) {
        contents.push(candidateContent);
      }

      const functionResponseParts: Part[] = [];
      for (const call of calls) {
        const toolName = call.name || '';
        toolLogs.push(toolName);
        const execResult = await executeJarvisTool(
          toolName,
          (call.args as Record<string, unknown>) || {}
        );
        allUiActions.push(...execResult.uiActions);
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: execResult.response,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }

    res.json({
      reply: finalReply || 'Understood.',
      uiActions: allUiActions,
      toolLogs,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unexpected server error';
    console.error('Chat endpoint error:', errMsg);
    res.status(500).json({ error: errMsg });
  }
});

async function startServer() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath === '/api/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    const safeSend = (data: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(data));
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          userName?: string;
          memories?: MemoryItem[];
          voiceName?: string;
          localTime?: string;
        };

        if (msg.type === 'init') {
          if (!process.env.GEMINI_API_KEY) {
            safeSend({ type: 'error', message: 'GEMINI_API_KEY is not configured on the server.' });
            return;
          }

          const systemInstruction = buildJarvisSystemInstruction({
            userName: msg.userName,
            memories: msg.memories || [],
            isLiveVoice: true,
            localTime: msg.localTime,
          });

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.MINIMAL,
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: msg.voiceName || 'Charon',
                  },
                },
              },
              tools: [{ functionDeclarations: JARVIS_TOOL_DECLARATIONS }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                safeSend({ type: 'ready' });
              },
              onmessage: async (liveMsg: LiveServerMessage) => {
                const content = liveMsg.serverContent;
                if (content?.inputTranscription?.text) {
                  safeSend({ type: 'input_transcript', text: content.inputTranscription.text });
                }
                if (content?.outputTranscription?.text) {
                  safeSend({ type: 'output_transcript', text: content.outputTranscription.text });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (content?.interrupted) {
                  safeSend({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  safeSend({ type: 'turn_complete' });
                }

                const calls = liveMsg.toolCall?.functionCalls;
                if (calls && calls.length > 0 && liveSession) {
                  const functionResponses = [];
                  for (const call of calls) {
                    const toolName = call.name || '';
                    safeSend({ type: 'tool_start', name: toolName });
                    const execResult = await executeJarvisTool(
                      toolName,
                      (call.args as Record<string, unknown>) || {}
                    );
                    for (const action of execResult.uiActions) {
                      safeSend({ type: 'ui_action', action });
                    }
                    functionResponses.push({
                      id: call.id,
                      name: toolName,
                      response: execResult.response,
                    });
                  }
                  liveSession.sendToolResponse({ functionResponses });
                }
              },
              onerror: (err: unknown) => {
                const errText = err instanceof Error ? err.message : 'Live session error';
                safeSend({ type: 'error', message: errText });
              },
              onclose: () => {
                safeSend({ type: 'closed' });
              },
            },
          });
        } else if (msg.type === 'audio' && msg.audio && liveSession) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'text' && msg.text && liveSession) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        }
      } catch (err) {
        safeSend({
          type: 'error',
          message: err instanceof Error ? err.message : 'Live message processing failed',
        });
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
