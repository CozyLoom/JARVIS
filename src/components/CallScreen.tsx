import React, { useEffect, useRef, useState } from 'react';
import {
  Captions,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CallState, OrbMode, TranscriptLine } from '../types/jarvis';
import { CallOrb } from './CallOrb';

interface CallScreenProps {
  callState: CallState;
  orbMode: OrbMode;
  isMuted: boolean;
  speakerOn: boolean;
  elapsedSec: number;
  micLevel: number;
  outputBars: number[];
  transcript: TranscriptLine[];
  errorMessage: string | null;
  savingSummary: boolean;
  onStartCall: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onClearError: () => void;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CallScreen: React.FC<CallScreenProps> = ({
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
  onStartCall,
  onEndCall,
  onToggleMute,
  onToggleSpeaker,
  onClearError,
}) => {
  const [showCaptions, setShowCaptions] = useState(true);
  const captionsBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = captionsBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript]);

  const inCall = callState === 'connected' || callState === 'connecting';

  const statusText =
    callState === 'connecting'
      ? 'Connecting...'
      : callState === 'connected'
      ? isMuted
        ? 'Microphone muted'
        : orbMode === 'speaking'
        ? 'JARVIS is speaking'
        : orbMode === 'thinking'
        ? 'Thinking...'
        : 'Listening — interrupt anytime'
      : savingSummary
      ? 'Saving call summary...'
      : 'Tap Call JARVIS to talk';

  return (
    <div className="flex flex-col items-center justify-between h-full min-h-0 px-1 py-1 sm:py-2 gap-1 sm:gap-2">
      {/* Top Call Header: Name + Timer + Status */}
      <div className="text-center space-y-0.5 shrink-0">
        <h2 className="font-display text-sm sm:text-xl font-bold tracking-[0.16em] text-[#EAF4FF] leading-tight">
          JARVIS
        </h2>
        <p className="font-display text-base sm:text-xl font-semibold tabular-nums text-[#4FC3FF] leading-tight">
          {inCall ? formatTimer(elapsedSec) : '00:00'}
        </p>
        <p className="text-xs sm:text-sm text-[#EAF4FF]/70 leading-tight">{statusText}</p>
      </div>

      {/* Center Orb + Captions + Optional Error Banner */}
      <div className="flex-1 min-h-0 w-full max-w-md flex flex-col items-center justify-center gap-1.5 sm:gap-3">
        <div className="flex flex-col items-center shrink-0">
          <CallOrb
            callState={callState}
            orbMode={orbMode}
            micLevel={micLevel}
            outputBars={outputBars}
            isMuted={isMuted}
            compact={Boolean(errorMessage)}
          />
        </div>

        <div className="w-full space-y-1.5 sm:space-y-2 shrink-0">
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#4FC3FF]/25 bg-[#0D1B3A]/70 px-3 py-1 text-xs font-medium text-[#EAF4FF]/80 hover:border-[#4FC3FF] hover:text-white transition-colors min-h-[30px] sm:min-h-[36px] cursor-pointer"
            >
              <Captions className="h-3.5 w-3.5 text-[#4FC3FF]" />
              {showCaptions ? 'Hide captions' : 'Show captions'}
            </button>
          </div>

          {showCaptions && (
            <div
              ref={captionsBoxRef}
              className="glass-panel rounded-3xl px-3.5 py-2 h-14 sm:h-24 overflow-y-auto text-xs sm:text-sm space-y-1"
            >
              {transcript.length === 0 ? (
                <p className="text-center text-xs text-[#EAF4FF]/50 pt-2.5 sm:pt-5">
                  {inCall
                    ? 'Live captions will appear here as you speak...'
                    : 'Start a call to see live captions.'}
                </p>
              ) : (
                transcript.slice(-12).map((line) => (
                  <p key={line.id} className="leading-snug">
                    <span
                      className={`font-semibold mr-1.5 ${
                        line.speaker === 'user' ? 'text-[#4FC3FF]' : 'text-[#EAF4FF]'
                      }`}
                    >
                      {line.speaker === 'user' ? 'You:' : 'JARVIS:'}
                    </span>
                    <span className="text-[#EAF4FF]/85">{line.text}</span>
                  </p>
                ))
              )}
            </div>
          )}

          {errorMessage && (
            <div className="rounded-2xl border border-rose-400/45 bg-rose-950/65 px-3 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs text-rose-100 flex items-start justify-between gap-2 max-h-16 overflow-y-auto">
              <p className="leading-snug">{errorMessage}</p>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Dismiss error"
                className="shrink-0 text-rose-200 hover:text-white cursor-pointer pt-0.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Pinned Bottom Call Action Controls */}
      <div className="w-full max-w-md flex items-center justify-center pb-0.5 sm:pb-1 shrink-0">
        {!inCall ? (
          <button
            type="button"
            onClick={onStartCall}
            className="flex h-13 sm:h-16 w-full max-w-xs items-center justify-center gap-3 rounded-full bg-emerald-500 px-8 text-base font-bold text-[#050B1A] shadow-[0_0_28px_rgba(16,185,129,0.45)] hover:bg-emerald-400 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Phone className="h-6 w-6" />
            Call JARVIS
          </button>
        ) : (
          <div className="flex items-center justify-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className="flex flex-col items-center gap-1 cursor-pointer"
            >
              <span
                className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border transition-colors ${
                  isMuted
                    ? 'border-[#4FC3FF] bg-[#4FC3FF] text-[#050B1A]'
                    : 'border-[#4FC3FF]/30 bg-[#0D1B3A]/85 text-[#EAF4FF] hover:border-[#4FC3FF]'
                }`}
              >
                {isMuted ? <MicOff className="h-5 w-5 sm:h-6 sm:w-6" /> : <Mic className="h-5 w-5 sm:h-6 sm:w-6" />}
              </span>
              <span className="text-[11px] font-medium text-[#EAF4FF]/75">
                {isMuted ? 'Unmute' : 'Mute'}
              </span>
            </button>

            <button
              type="button"
              onClick={onEndCall}
              aria-label="End call"
              className="flex flex-col items-center gap-1 cursor-pointer"
            >
              <span className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-[0_0_24px_rgba(225,29,72,0.5)] hover:bg-rose-500 active:scale-95 transition-all">
                <PhoneOff className="h-6 w-6 sm:h-7 sm:w-7" />
              </span>
              <span className="text-[11px] font-semibold text-rose-300">End call</span>
            </button>

            <button
              type="button"
              onClick={onToggleSpeaker}
              aria-label={speakerOn ? 'Mute speaker' : 'Unmute speaker'}
              className="flex flex-col items-center gap-1 cursor-pointer"
            >
              <span
                className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border transition-colors ${
                  !speakerOn
                    ? 'border-[#4FC3FF]/60 bg-[#2F80FF]/25 text-[#4FC3FF]'
                    : 'border-[#4FC3FF]/30 bg-[#0D1B3A]/85 text-[#EAF4FF] hover:border-[#4FC3FF]'
                }`}
              >
                {speakerOn ? (
                  <Volume2 className="h-5 w-5 sm:h-6 sm:w-6" />
                ) : (
                  <VolumeX className="h-5 w-5 sm:h-6 sm:w-6" />
                )}
              </span>
              <span className="text-[11px] font-medium text-[#EAF4FF]/75">
                {speakerOn ? 'Speaker' : 'Muted'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
