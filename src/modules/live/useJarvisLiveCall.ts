import { useCallback, useEffect, useRef, useState } from 'react';
import { CallState, ChatMessage, EnglishAccent, OrbMode, TranscriptLine } from '../../types/jarvis';
import { getApiBaseUrl, getWsBaseUrl, streamJarvisChat } from '../chat/chatStore';

function float32ToInt16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    result[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
  }
  return result;
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useJarvisLiveCall(opts: {
  voiceName: string;
  userName: string;
  speechAccent: EnglishAccent;
  onSaveCallRecord: (record: ChatMessage) => void;
}) {
  const { voiceName, userName, speechAccent, onSaveCallRecord } = opts;

  const [callState, setCallState] = useState<CallState>('idle');
  const [orbMode, setOrbMode] = useState<OrbMode>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [outputBars, setOutputBars] = useState<number[]>(() => new Array(16).fill(0.12));
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savingSummary, setSavingSummary] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  // HTTP Voice-Turn fallback refs (engaged only when WS is blocked while /api/health is OK)
  const fallbackModeRef = useRef(false);
  const fallbackRecRef = useRef<SpeechRecLike | null>(null);
  const fallbackAbortRef = useRef<AbortController | null>(null);
  const fallbackBusyRef = useRef(false);
  const fallbackRestartTimerRef = useRef<number | null>(null);

  const isMutedRef = useRef(false);
  isMutedRef.current = isMuted;
  const speakerOnRef = useRef(true);
  speakerOnRef.current = speakerOn;
  const callStateRef = useRef<CallState>('idle');
  callStateRef.current = callState;
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSec;
  const transcriptRef = useRef<TranscriptLine[]>([]);
  transcriptRef.current = transcript;
  const turnBoundaryRef = useRef<{ speaker: 'user' | 'jarvis' | null; closed: boolean }>({
    speaker: null,
    closed: true,
  });
  const thinkingHintRef = useRef(false);
  const onSaveRef = useRef(onSaveCallRecord);
  onSaveRef.current = onSaveCallRecord;

  const stopQueuedOutputAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && typeof nav.wakeLock.request === 'function') {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Wake lock optional on unsupported browsers or low-battery mode
    }
  }, []);

  const stopFallbackVoiceLoop = useCallback(() => {
    fallbackModeRef.current = false;
    fallbackBusyRef.current = false;
    if (fallbackRestartTimerRef.current !== null) {
      window.clearTimeout(fallbackRestartTimerRef.current);
      fallbackRestartTimerRef.current = null;
    }
    if (fallbackAbortRef.current) {
      fallbackAbortRef.current.abort();
      fallbackAbortRef.current = null;
    }
    if (fallbackRecRef.current) {
      const rec = fallbackRecRef.current;
      fallbackRecRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort?.() ?? rec.stop();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const cleanupResources = useCallback(() => {
    if (connectTimerRef.current !== null) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }

    stopFallbackVoiceLoop();
    stopQueuedOutputAudio();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    outputGainRef.current = null;
    outputAnalyserRef.current = null;

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }

    void releaseWakeLock();
    setMicLevel(0);
    setOutputBars(new Array(16).fill(0.12));
  }, [releaseWakeLock, stopFallbackVoiceLoop, stopQueuedOutputAudio]);

  const appendTranscriptChunk = useCallback((speaker: 'user' | 'jarvis', rawChunk: string) => {
    const chunk = rawChunk;
    if (!chunk.trim()) return;

    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      const canMerge =
        last &&
        last.speaker === speaker &&
        turnBoundaryRef.current.speaker === speaker &&
        !turnBoundaryRef.current.closed;

      if (canMerge) {
        const needsSpace =
          !/\s$/.test(last.text) && !/^\s/.test(chunk) && !/^[.,!?;:'")]/.test(chunk);
        const merged: TranscriptLine = {
          ...last,
          text: `${last.text}${needsSpace ? ' ' : ''}${chunk}`,
        };
        return [...prev.slice(0, -1), merged];
      }

      turnBoundaryRef.current = { speaker, closed: false };
      return [
        ...prev,
        {
          id: `tl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text: chunk.trimStart(),
          timestamp: new Date().toISOString(),
        },
      ];
    });
  }, []);

  const scheduleOutputAudio = useCallback((base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    const gainNode = outputGainRef.current;
    if (!ctx || !gainNode) return;

    const samples = base64PcmToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gainNode);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    thinkingHintRef.current = false;
    setOrbMode('speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && callStateRef.current === 'connected') {
        setOrbMode(thinkingHintRef.current ? 'thinking' : 'listening');
      }
    };

    source.start(startAt);
  }, []);

  const finalizeCallAndSaveSummary = useCallback(
    async (capturedLines: TranscriptLine[], durationSec: number) => {
      if (capturedLines.length === 0 && durationSec < 2) return;

      setSavingSummary(true);
      let summary = 'Brief voice call with JARVIS.';
      try {
        if (capturedLines.length > 0) {
          const res = await fetch(`${getApiBaseUrl()}/api/jarvis/summarize-call`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              transcript: capturedLines.map((l) => ({
                speaker: l.speaker,
                text: l.text,
              })),
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { summary?: string };
            if (data.summary) summary = data.summary;
          }
        }
      } catch {
        // keep clean fallback summary
      } finally {
        setSavingSummary(false);
      }

      const now = new Date();
      const dateLabel = now.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });

      const record: ChatMessage = {
        id: `callrec_${Date.now()}`,
        kind: 'call-record',
        role: 'jarvis',
        text: summary,
        timestamp: now.toISOString(),
        callTitle: `Call, ${dateLabel}`,
        callDurationSec: durationSec,
        callTranscript: capturedLines,
      };
      onSaveRef.current(record);
    },
    []
  );

  const endCall = useCallback(() => {
    const captured = [...transcriptRef.current];
    const duration = elapsedRef.current;
    const wasActive =
      callStateRef.current === 'connected' || callStateRef.current === 'connecting';

    cleanupResources();
    callStateRef.current = 'idle';
    setCallState('idle');
    setOrbMode('idle');
    setElapsedSec(0);
    setIsMuted(false);

    if (wasActive) {
      void finalizeCallAndSaveSummary(captured, duration);
    }
  }, [cleanupResources, finalizeCallAndSaveSummary]);

  const startHttpVoiceTurnMode = useCallback((): boolean => {
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) return false;

    fallbackModeRef.current = true;
    fallbackBusyRef.current = false;
    callStateRef.current = 'connected';
    setCallState('connected');
    setOrbMode('listening');

    const scheduleListen = (delayMs = 250) => {
      if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;
      if (fallbackRestartTimerRef.current !== null) {
        window.clearTimeout(fallbackRestartTimerRef.current);
      }
      fallbackRestartTimerRef.current = window.setTimeout(() => {
        fallbackRestartTimerRef.current = null;
        if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;
        if (isMutedRef.current || fallbackBusyRef.current) {
          scheduleListen(400);
          return;
        }
        startOneListen();
      }, delayMs);
    };

    const speakReply = (replyText: string) => {
      if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;
      if (!speakerOnRef.current || !('speechSynthesis' in window)) {
        fallbackBusyRef.current = false;
        setOrbMode('listening');
        scheduleListen(200);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(replyText);
        const targetLang = speechAccent || 'en-US';
        utter.lang = targetLang;
        const voices = window.speechSynthesis.getVoices?.() ?? [];
        const englishVoice =
          voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('en-')) ||
          voices.find((v) => v.lang.toLowerCase() === 'en');
        if (englishVoice) utter.voice = englishVoice;
        utter.rate = 1.04;
        utter.pitch = 1.0;
        utter.onstart = () => {
          if (fallbackModeRef.current && callStateRef.current === 'connected') {
            setOrbMode('speaking');
          }
        };
        const finishSpeech = () => {
          fallbackBusyRef.current = false;
          if (fallbackModeRef.current && callStateRef.current === 'connected') {
            setOrbMode('listening');
            scheduleListen(200);
          }
        };
        utter.onend = finishSpeech;
        utter.onerror = finishSpeech;
        setOrbMode('speaking');
        window.speechSynthesis.speak(utter);
      } catch {
        fallbackBusyRef.current = false;
        setOrbMode('listening');
        scheduleListen(200);
      }
    };

    const handleUserUtterance = async (spokenText: string) => {
      if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;
      fallbackBusyRef.current = true;
      turnBoundaryRef.current.closed = true;
      appendTranscriptChunk('user', spokenText);
      turnBoundaryRef.current.closed = true;
      setOrbMode('thinking');

      const controller = new AbortController();
      fallbackAbortRef.current = controller;

      const history = transcriptRef.current.slice(-14).map((l) => ({
        role: l.speaker === 'user' ? ('user' as const) : ('jarvis' as const),
        text: l.text,
      }));

      let reply = '';
      try {
        await streamJarvisChat({
          messages: history,
          userName,
          voiceMode: true,
          signal: controller.signal,
          onDelta: (chunk) => {
            reply += chunk;
          },
        });
      } catch (err) {
        if (!fallbackModeRef.current || controller.signal.aborted) return;
        fallbackBusyRef.current = false;
        const msg = err instanceof Error ? err.message : 'Unable to reach JARVIS.';
        setErrorMessage(msg);
        setOrbMode('listening');
        scheduleListen(600);
        return;
      } finally {
        if (fallbackAbortRef.current === controller) {
          fallbackAbortRef.current = null;
        }
      }

      if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;

      const cleanReply = reply.trim();
      if (cleanReply) {
        appendTranscriptChunk('jarvis', cleanReply);
        turnBoundaryRef.current.closed = true;
        speakReply(cleanReply);
      } else {
        fallbackBusyRef.current = false;
        setOrbMode('listening');
        scheduleListen(250);
      }
    };

    const startOneListen = () => {
      if (
        !fallbackModeRef.current ||
        callStateRef.current !== 'connected' ||
        isMutedRef.current ||
        fallbackBusyRef.current
      ) {
        return;
      }

      const rec = new RecCtor();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = speechAccent || 'en-US';
      fallbackRecRef.current = rec;

      let heardFinal = '';

      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) {
            heardFinal += `${e.results[i][0].transcript} `;
          }
        }
      };

      rec.onerror = () => {
        if (fallbackRecRef.current === rec) fallbackRecRef.current = null;
      };

      rec.onend = () => {
        if (fallbackRecRef.current === rec) fallbackRecRef.current = null;
        if (!fallbackModeRef.current || callStateRef.current !== 'connected') return;

        const clean = heardFinal.trim();
        if (clean) {
          void handleUserUtterance(clean);
        } else {
          scheduleListen(250);
        }
      };

      try {
        rec.start();
      } catch {
        if (fallbackRecRef.current === rec) fallbackRecRef.current = null;
        scheduleListen(500);
      }
    };

    scheduleListen(150);
    return true;
  }, [appendTranscriptChunk, speechAccent, userName]);

  const startCall = useCallback(async () => {
    if (callStateRef.current === 'connecting' || callStateRef.current === 'connected') {
      return;
    }

    setErrorMessage(null);
    setTranscript([]);
    setElapsedSec(0);
    setIsMuted(false);
    setSpeakerOn(true);
    turnBoundaryRef.current = { speaker: null, closed: true };
    callStateRef.current = 'connecting';
    setCallState('connecting');
    setOrbMode('thinking');

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      callStateRef.current = 'error';
      setCallState('error');
      setOrbMode('idle');
      setErrorMessage('Live audio calls are not supported in this browser.');
      return;
    }

    const createAudioCtx = (preferredRate: number): AudioContext => {
      try {
        return new AudioCtx({ sampleRate: preferredRate });
      } catch {
        return new AudioCtx();
      }
    };

    let inputCtx: AudioContext;
    let outputCtx: AudioContext;
    try {
      inputCtx = createAudioCtx(16000);
      outputCtx = createAudioCtx(24000);
      await inputCtx.resume();
      await outputCtx.resume();
    } catch {
      callStateRef.current = 'error';
      setCallState('error');
      setOrbMode('idle');
      setErrorMessage('Could not initialize audio playback.');
      return;
    }

    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;

    const gainNode = outputCtx.createGain();
    gainNode.gain.value = 1;
    const analyser = outputCtx.createAnalyser();
    analyser.fftSize = 64;
    gainNode.connect(analyser);
    analyser.connect(outputCtx.destination);
    outputGainRef.current = gainNode;
    outputAnalyserRef.current = analyser;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cleanupResources();
      callStateRef.current = 'error';
      setCallState('error');
      setOrbMode('idle');
      setErrorMessage(
        'Microphone access is unavailable here. Please open JARVIS over HTTPS on a supported browser.'
      );
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      cleanupResources();
      callStateRef.current = 'error';
      setCallState('error');
      setOrbMode('idle');
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMessage(
          'Microphone permission was denied. Allow microphone access in your browser settings, then tap Call JARVIS again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMessage('No microphone was found on this device.');
      } else {
        setErrorMessage(
          'Could not access your microphone. Check that no other app is using it and try again.'
        );
      }
      return;
    }

    mediaStreamRef.current = stream;
    void acquireWakeLock();

    const params = new URLSearchParams({
      voice: voiceName,
      name: userName,
      accent: speechAccent || 'en-US',
    });
    const ws = new WebSocket(`${getWsBaseUrl()}/api/jarvis/live?${params.toString()}`);
    wsRef.current = ws;

    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    const silentMonitor = inputCtx.createGain();
    silentMonitor.gain.value = 0;

    source.connect(processor);
    processor.connect(silentMonitor);
    silentMonitor.connect(inputCtx.destination);
    processorRef.current = processor;

    let lastMicUiUpdate = 0;

    processor.onaudioprocess = (event) => {
      if (callStateRef.current !== 'connected') return;

      const rawSamples = event.inputBuffer.getChannelData(0);
      if (isMutedRef.current) {
        setMicLevel(0);
        return;
      }

      let sumSq = 0;
      for (let i = 0; i < rawSamples.length; i++) {
        sumSq += rawSamples[i] * rawSamples[i];
      }
      const rms = Math.sqrt(sumSq / rawSamples.length);

      const now = performance.now();
      if (now - lastMicUiUpdate > 65) {
        lastMicUiUpdate = now;
        setMicLevel(Math.min(1, rms * 6.5));
      }

      if (!fallbackModeRef.current && ws.readyState === WebSocket.OPEN) {
        const pcm16k = downsampleTo16k(rawSamples, inputCtx.sampleRate);
        const b64 = float32ToInt16Base64(pcm16k);
        ws.send(JSON.stringify({ type: 'audio', audio: b64 }));
      }
    };

    let handledConnectFailure = false;

    const handleConnectFailure = async (serverErrorMessage?: string) => {
      if (handledConnectFailure) return;
      handledConnectFailure = true;

      if (connectTimerRef.current !== null) {
        window.clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
      }

      if (wsRef.current === ws) {
        wsRef.current = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch {
          // ignore
        }
      }

      if (serverErrorMessage) {
        cleanupResources();
        callStateRef.current = 'error';
        setCallState('error');
        setOrbMode('idle');
        setErrorMessage(serverErrorMessage);
        return;
      }

      try {
        const res = await fetch(`${getApiBaseUrl()}/api/health`);
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean };
          if (data.ok && startHttpVoiceTurnMode()) {
            return;
          }
          cleanupResources();
          callStateRef.current = 'error';
          setCallState('error');
          setOrbMode('idle');
          setErrorMessage('Live voice socket could not connect. Please tap Call JARVIS to retry.');
          return;
        }
        cleanupResources();
        callStateRef.current = 'error';
        setCallState('error');
        setOrbMode('idle');
        setErrorMessage(
          'No JARVIS server is running on this static page (such as GitHub Pages). Open your live JARVIS app URL, or enter your Server URL in Settings.'
        );
      } catch {
        cleanupResources();
        callStateRef.current = 'error';
        setCallState('error');
        setOrbMode('idle');
        setErrorMessage(
          'Could not reach the JARVIS server. Check your internet connection or Server URL in Settings.'
        );
      }
    };

    connectTimerRef.current = window.setTimeout(() => {
      if (callStateRef.current === 'connecting') {
        void handleConnectFailure();
      }
    }, 8000);

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          data?: string;
          text?: string;
          status?: string;
          message?: string;
        };

        switch (msg.type) {
          case 'connecting':
            break;

          case 'ready':
            if (connectTimerRef.current !== null) {
              window.clearTimeout(connectTimerRef.current);
              connectTimerRef.current = null;
            }
            callStateRef.current = 'connected';
            setCallState('connected');
            setOrbMode('listening');
            break;

          case 'audio':
            if (msg.data) scheduleOutputAudio(msg.data);
            break;

          case 'interrupted':
            stopQueuedOutputAudio();
            turnBoundaryRef.current.closed = true;
            setOrbMode('listening');
            break;

          case 'inputTranscript':
            if (msg.text) {
              appendTranscriptChunk('user', msg.text);
              if (activeSourcesRef.current.size === 0) {
                setOrbMode('listening');
              }
            }
            break;

          case 'outputTranscript':
            if (msg.text) {
              appendTranscriptChunk('jarvis', msg.text);
            }
            break;

          case 'turnComplete':
            turnBoundaryRef.current.closed = true;
            thinkingHintRef.current = false;
            if (activeSourcesRef.current.size === 0 && callStateRef.current === 'connected') {
              setOrbMode('listening');
            }
            break;

          case 'interactionStatus':
            if (msg.status === 'in_progress') {
              thinkingHintRef.current = true;
              if (activeSourcesRef.current.size === 0) setOrbMode('thinking');
            } else if (msg.status === 'idle') {
              thinkingHintRef.current = false;
              if (activeSourcesRef.current.size === 0) setOrbMode('listening');
            }
            break;

          case 'error':
            if (callStateRef.current === 'connecting') {
              void handleConnectFailure(msg.message || 'Voice call error.');
            } else {
              callStateRef.current = 'error';
              setErrorMessage(msg.message || 'Voice call error.');
              cleanupResources();
              setCallState('error');
              setOrbMode('idle');
            }
            break;

          case 'closed':
            if (callStateRef.current === 'connecting') {
              void handleConnectFailure();
            } else if (callStateRef.current === 'connected') {
              endCall();
            }
            break;
        }
      } catch {
        // ignore parse issues
      }
    };

    ws.onerror = () => {
      if (callStateRef.current === 'connecting') {
        void handleConnectFailure();
      } else if (callStateRef.current === 'connected') {
        callStateRef.current = 'error';
        cleanupResources();
        setCallState('error');
        setOrbMode('idle');
        setErrorMessage('Could not maintain live voice connection. Please try again.');
      }
    };

    ws.onclose = () => {
      if (callStateRef.current === 'connecting') {
        void handleConnectFailure();
      } else if (callStateRef.current === 'connected' && !fallbackModeRef.current) {
        endCall();
      }
    };
  }, [
    acquireWakeLock,
    appendTranscriptChunk,
    cleanupResources,
    endCall,
    scheduleOutputAudio,
    speechAccent,
    startHttpVoiceTurnMode,
    stopQueuedOutputAudio,
    userName,
    voiceName,
  ]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next) setMicLevel(0);
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((prev) => {
      const next = !prev;
      if (outputGainRef.current) {
        outputGainRef.current.gain.value = next ? 1 : 0;
      }
      if (!next && fallbackModeRef.current && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, []);

  // Call duration timer
  useEffect(() => {
    if (callState !== 'connected') return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  // Real-time audio waveform sampling when JARVIS is speaking
  useEffect(() => {
    if (callState !== 'connected' || orbMode !== 'speaking') {
      setOutputBars(new Array(16).fill(0.12));
      return;
    }

    let rafId = 0;
    const freqData = new Uint8Array(32);

    const tick = () => {
      if (fallbackModeRef.current) {
        const t = performance.now() * 0.008;
        const bars = Array.from({ length: 16 }, (_, i) =>
          Math.max(0.18, Math.min(0.95, 0.45 + 0.4 * Math.sin(t + i * 0.65)))
        );
        setOutputBars(bars);
      } else {
        const analyser = outputAnalyserRef.current;
        if (analyser) {
          analyser.getByteFrequencyData(freqData);
          const bars: number[] = [];
          for (let i = 0; i < 16; i++) {
            const val = freqData[i] / 255;
            bars.push(Math.max(0.14, Math.min(1, val * 1.35)));
          }
          setOutputBars(bars);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [callState, orbMode]);

  // Re-acquire Wake Lock if screen returns to foreground mid-call
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && callStateRef.current === 'connected') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [acquireWakeLock]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  return {
    callState,
    orbMode,
    isMuted,
    speakerOn,
    elapsedSec,
    micLevel,
    outputBars,
    transcript,
    errorMessage,
    savingSummary,
    clearError: () => setErrorMessage(null),
    startCall,
    endCall,
    toggleMute,
    toggleSpeaker,
  };
}
