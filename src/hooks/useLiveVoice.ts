import { useCallback, useEffect, useRef, useState } from 'react';
import { MemoryItem, UiAction } from '../types/jarvis';

export type LiveConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking';

interface UseLiveVoiceOptions {
  userName: string;
  memories: MemoryItem[];
  voiceName: string;
  wakeWordEnabled: boolean;
  onUserTranscript: (text: string) => void;
  onJarvisTranscript: (text: string) => void;
  onUiAction: (action: UiAction) => void;
  onError: (message: string) => void;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm24k(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer((bytes.byteLength / 2) * 4));
  for (let i = 0; i < float32.length; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function useLiveVoice(options: UseLiveVoiceOptions) {
  const [liveState, setLiveState] = useState<LiveConnectionState>('disconnected');
  const [isMuted, setIsMuted] = useState(false);
  const [wakeSupported, setWakeSupported] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);

  const isMutedRef = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const inputTranscriptBufferRef = useRef('');
  const outputTranscriptBufferRef = useRef('');

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const stopSession = useCallback(() => {
    stopPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    inputTranscriptBufferRef.current = '';
    outputTranscriptBufferRef.current = '';
    setLiveState('disconnected');
  }, [stopPlaybackQueue]);

  const startSession = useCallback(
    async (initialMuted = false) => {
      if (wsRef.current) return;
      setLiveState('connecting');
      setIsMuted(initialMuted);
      isMutedRef.current = initialMuted;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        await inputCtx.resume();
        await outputCtx.resume();
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const inputAnalyser = inputCtx.createAnalyser();
        inputAnalyser.fftSize = 256;
        inputAnalyser.smoothingTimeConstant = 0.75;
        inputAnalyserRef.current = inputAnalyser;

        const outputAnalyser = outputCtx.createAnalyser();
        outputAnalyser.fftSize = 256;
        outputAnalyser.smoothingTimeConstant = 0.75;
        outputAnalyser.connect(outputCtx.destination);
        outputAnalyserRef.current = outputAnalyser;

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(inputAnalyser);
        inputAnalyser.connect(processor);
        processor.connect(inputCtx.destination);
        processorRef.current = processor;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          const opts = optionsRef.current;
          ws.send(
            JSON.stringify({
              type: 'init',
              userName: opts.userName,
              memories: opts.memories,
              voiceName: opts.voiceName,
              localTime: new Date().toLocaleString(),
            })
          );
        };

        processor.onaudioprocess = (event) => {
          if (isMutedRef.current) return;
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          const pcm = event.inputBuffer.getChannelData(0);
          const base64 = float32ToPcm16Base64(pcm);
          wsRef.current.send(JSON.stringify({ type: 'audio', audio: base64 }));
        };

        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            name?: string;
            message?: string;
            action?: UiAction;
          };

          if (msg.type === 'ready') {
            setLiveState('listening');
          } else if (msg.type === 'input_transcript' && msg.text) {
            inputTranscriptBufferRef.current += msg.text;
          } else if (msg.type === 'output_transcript' && msg.text) {
            if (inputTranscriptBufferRef.current.trim()) {
              optionsRef.current.onUserTranscript(inputTranscriptBufferRef.current.trim());
              inputTranscriptBufferRef.current = '';
            }
            outputTranscriptBufferRef.current += msg.text;
          } else if (msg.type === 'tool_start') {
            setLiveState('thinking');
          } else if (msg.type === 'ui_action' && msg.action) {
            optionsRef.current.onUiAction(msg.action);
          } else if (msg.type === 'audio' && msg.data && outputCtxRef.current && outputAnalyserRef.current) {
            setLiveState('speaking');
            const float32 = base64ToFloat32Pcm24k(msg.data);
            const audioBuffer = outputCtxRef.current.createBuffer(1, float32.length, 24000);
            audioBuffer.copyToChannel(float32, 0);

            const bufSource = outputCtxRef.current.createBufferSource();
            bufSource.buffer = audioBuffer;
            bufSource.connect(outputAnalyserRef.current);

            const now = outputCtxRef.current.currentTime;
            const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
            bufSource.start(startAt);
            nextStartTimeRef.current = startAt + audioBuffer.duration;

            activeSourcesRef.current.add(bufSource);
            bufSource.onended = () => {
              activeSourcesRef.current.delete(bufSource);
              if (activeSourcesRef.current.size === 0 && wsRef.current) {
                setLiveState('listening');
              }
            };
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
            setLiveState('listening');
          } else if (msg.type === 'turn_complete') {
            if (inputTranscriptBufferRef.current.trim()) {
              optionsRef.current.onUserTranscript(inputTranscriptBufferRef.current.trim());
              inputTranscriptBufferRef.current = '';
            }
            if (outputTranscriptBufferRef.current.trim()) {
              optionsRef.current.onJarvisTranscript(outputTranscriptBufferRef.current.trim());
              outputTranscriptBufferRef.current = '';
            }
          } else if (msg.type === 'error') {
            optionsRef.current.onError(msg.message || 'Voice link interrupted.');
            stopSession();
          } else if (msg.type === 'closed') {
            stopSession();
          }
        };

        ws.onerror = () => {
          optionsRef.current.onError('Could not establish real-time voice link.');
          stopSession();
        };

        ws.onclose = () => {
          stopSession();
        };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Microphone access is required for voice mode.';
        optionsRef.current.onError(msg);
        stopSession();
      }
    },
    [stopPlaybackQueue, stopSession]
  );

  const sendLiveText = useCallback((text: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return true;
    }
    return false;
  }, []);

  // Wake-word ("Hey Jarvis") standby listener using Web Speech API when Live is disconnected
  useEffect(() => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    setWakeSupported(Boolean(SpeechRec));

    if (!SpeechRec || !options.wakeWordEnabled || liveState !== 'disconnected') {
      return;
    }

    let stopped = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognition = new (SpeechRec as any)();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = String(event.results[i][0]?.transcript || '').toLowerCase();
        if (transcript.includes('hey jarvis') || /\bjarvis\b/.test(transcript)) {
          stopped = true;
          try {
            recognition.stop();
          } catch {
            // ignore
          }
          startSession(false);
          break;
        }
      }
    };

    recognition.onend = () => {
      if (!stopped) {
        try {
          recognition.start();
        } catch {
          // ignore restart error
        }
      }
    };

    try {
      recognition.start();
    } catch {
      // ignore initial start error
    }

    return () => {
      stopped = true;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    };
  }, [options.wakeWordEnabled, liveState, startSession]);

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, [stopSession]);

  return {
    liveState,
    isMuted,
    setIsMuted,
    wakeSupported,
    startSession,
    stopSession,
    sendLiveText,
    inputAnalyserRef,
    outputAnalyserRef,
  };
}
