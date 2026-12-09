import { useCallback, useEffect, useRef, useState } from 'react';
import { CallState, ChatMessage, EnglishAccent, OrbMode, TranscriptLine } from '../../types/jarvis';
import { streamJarvisChat, summarizeCallTranscript } from '../chat/chatStore';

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
  const { userName, speechAccent, onSaveCallRecord } = opts;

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

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const recRef = useRef<SpeechRecLike | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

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
  const interimLineIdRef = useRef<string | null>(null);
  const onSaveRef = useRef(onSaveCallRecord);
  onSaveRef.current = onSaveCallRecord;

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

  const stopSpeechLoops = useCallback(() => {
    busyRef.current = false;
    interimLineIdRef.current = null;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (recRef.current) {
      const rec = recRef.current;
      recRef.current = null;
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
      activeUtteranceRef.current = null;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const cleanupResources = useCallback(() => {
    stopSpeechLoops();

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

    void releaseWakeLock();
    setMicLevel(0);
    setOutputBars(new Array(16).fill(0.12));
  }, [releaseWakeLock, stopSpeechLoops]);

  const upsertTranscriptLine = useCallback(
    (speaker: 'user' | 'jarvis', text: string, replaceId?: string | null): string => {
      const clean = text.trim();
      if (!clean) return replaceId || '';

      const nextId =
        replaceId || `tl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      setTranscript((prev) => {
        const idx = prev.findIndex((item) => item.id === nextId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], text: clean };
          return updated;
        }
        return [
          ...prev,
          {
            id: nextId,
            speaker,
            text: clean,
            timestamp: new Date().toISOString(),
          },
        ];
      });

      return nextId;
    },
    []
  );

  const finalizeCallAndSaveSummary = useCallback(
    async (capturedLines: TranscriptLine[], durationSec: number) => {
      if (capturedLines.length === 0 && durationSec < 2) return;

      setSavingSummary(true);
      let summary = 'Brief voice call with JARVIS.';
      try {
        if (capturedLines.length > 0) {
          summary = await summarizeCallTranscript(capturedLines);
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

  const startCall = useCallback(async () => {
    if (callStateRef.current === 'connecting' || callStateRef.current === 'connected') {
      return;
    }

    setErrorMessage(null);
    setTranscript([]);
    setElapsedSec(0);
    setIsMuted(false);
    setSpeakerOn(true);
    interimLineIdRef.current = null;
    callStateRef.current = 'connecting';
    setCallState('connecting');
    setOrbMode('thinking');

    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      callStateRef.current = 'error';
      setCallState('error');
      setOrbMode('idle');
      setErrorMessage(
        'Voice speech recognition is not supported in this browser. Please open JARVIS in Chrome or Edge, or use Messages.'
      );
      return;
    }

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

    // Set up lightweight mic level meter so the CallOrb pulses smoothly as you speak
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        const inputCtx = new AudioCtx();
        await inputCtx.resume();
        inputCtxRef.current = inputCtx;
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
          if (isMutedRef.current) {
            setMicLevel(0);
            return;
          }
          const rawSamples = event.inputBuffer.getChannelData(0);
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
        };
      } catch {
        // Orb visual mic pulse is optional if AudioContext fails
      }
    }

    // Trigger speechSynthesis voice list preloading on user gesture
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }

    callStateRef.current = 'connected';
    setCallState('connected');
    setOrbMode('listening');
    busyRef.current = false;

    const scheduleListen = (delayMs = 220) => {
      if (callStateRef.current !== 'connected') return;
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
      }
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        if (callStateRef.current !== 'connected') return;
        if (isMutedRef.current || busyRef.current) {
          scheduleListen(350);
          return;
        }
        startOneListen();
      }, delayMs);
    };

    const speakReply = (replyText: string) => {
      if (callStateRef.current !== 'connected') return;
      if (!speakerOnRef.current || !('speechSynthesis' in window)) {
        busyRef.current = false;
        setOrbMode('listening');
        scheduleListen(180);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(replyText);
        activeUtteranceRef.current = utter;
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

        let finished = false;
        const finishSpeech = () => {
          if (finished) return;
          finished = true;
          activeUtteranceRef.current = null;
          busyRef.current = false;
          if (callStateRef.current === 'connected') {
            setOrbMode('listening');
            scheduleListen(180);
          }
        };

        utter.onstart = () => {
          if (callStateRef.current === 'connected') {
            setOrbMode('speaking');
          }
        };
        utter.onend = finishSpeech;
        utter.onerror = finishSpeech;

        setOrbMode('speaking');
        window.speechSynthesis.speak(utter);
      } catch {
        busyRef.current = false;
        setOrbMode('listening');
        scheduleListen(180);
      }
    };

    const handleUserUtterance = async (spokenText: string) => {
      if (callStateRef.current !== 'connected') return;
      busyRef.current = true;

      const userLineId = interimLineIdRef.current;
      interimLineIdRef.current = null;
      upsertTranscriptLine('user', spokenText, userLineId);
      setOrbMode('thinking');

      const controller = new AbortController();
      abortRef.current = controller;

      const history = [
        ...transcriptRef.current.slice(-14).map((l) => ({
          role: l.speaker === 'user' ? ('user' as const) : ('jarvis' as const),
          text: l.text,
        })),
      ];
      if (history.length === 0 || history[history.length - 1].text !== spokenText.trim()) {
        history.push({ role: 'user', text: spokenText.trim() });
      }

      let reply = '';
      try {
        await streamJarvisChat({
          messages: history,
          userName,
          voiceMode: true,
          speechAccent,
          signal: controller.signal,
          onDelta: (chunk) => {
            reply += chunk;
          },
        });
      } catch (err) {
        if (callStateRef.current !== 'connected' || controller.signal.aborted) return;
        busyRef.current = false;
        const msg = err instanceof Error ? err.message : 'Unable to reach JARVIS backend.';
        setErrorMessage(msg);
        setOrbMode('listening');
        scheduleListen(700);
        return;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }

      if (callStateRef.current !== 'connected') return;

      const cleanReply = reply.trim();
      if (cleanReply) {
        setErrorMessage(null);
        upsertTranscriptLine('jarvis', cleanReply);
        speakReply(cleanReply);
      } else {
        busyRef.current = false;
        setOrbMode('listening');
        scheduleListen(220);
      }
    };

    const startOneListen = () => {
      if (
        callStateRef.current !== 'connected' ||
        isMutedRef.current ||
        busyRef.current
      ) {
        return;
      }

      const rec = new RecCtor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = speechAccent || 'en-US';
      recRef.current = rec;

      let heardFinal = '';

      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const textPiece = e.results[i][0].transcript;
          if (e.results[i].isFinal) {
            heardFinal += `${textPiece} `;
          } else {
            interim += `${textPiece} `;
          }
        }
        const liveDisplay = (heardFinal + interim).trim();
        if (liveDisplay) {
          interimLineIdRef.current = upsertTranscriptLine(
            'user',
            liveDisplay,
            interimLineIdRef.current
          );
        }
      };

      rec.onerror = (ev) => {
        if (recRef.current === rec) recRef.current = null;
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setErrorMessage('Microphone speech permission was blocked by the browser.');
        }
      };

      rec.onend = () => {
        if (recRef.current === rec) recRef.current = null;
        if (callStateRef.current !== 'connected') return;

        const clean = heardFinal.trim();
        if (clean) {
          void handleUserUtterance(clean);
        } else {
          interimLineIdRef.current = null;
          scheduleListen(220);
        }
      };

      try {
        rec.start();
      } catch {
        if (recRef.current === rec) recRef.current = null;
        scheduleListen(450);
      }
    };

    scheduleListen(150);
  }, [acquireWakeLock, cleanupResources, speechAccent, upsertTranscriptLine, userName]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next) {
        setMicLevel(0);
        if (recRef.current) {
          try {
            recRef.current.stop();
          } catch {
            // ignore
          }
        }
      }
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((prev) => {
      const next = !prev;
      if (!next && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          busyRef.current = false;
          if (callStateRef.current === 'connected') {
            setOrbMode('listening');
          }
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

  // Smooth speaking waveform animation when JARVIS is talking
  useEffect(() => {
    if (callState !== 'connected' || orbMode !== 'speaking') {
      setOutputBars(new Array(16).fill(0.12));
      return;
    }

    let rafId = 0;
    const tick = () => {
      const t = performance.now() * 0.008;
      const bars = Array.from({ length: 16 }, (_, i) =>
        Math.max(0.18, Math.min(0.95, 0.45 + 0.4 * Math.sin(t + i * 0.65)))
      );
      setOutputBars(bars);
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
