import React from 'react';
import { motion } from 'motion/react';
import { prefersReducedMotion } from '../modules/theme/blueTheme';
import { CallState, OrbMode } from '../types/jarvis';

interface CallOrbProps {
  callState: CallState;
  orbMode: OrbMode;
  micLevel: number;
  outputBars: number[];
  isMuted: boolean;
  compact?: boolean;
}

export const CallOrb: React.FC<CallOrbProps> = ({
  callState,
  orbMode,
  micLevel,
  outputBars,
  isMuted,
  compact = false,
}) => {
  const reduced = prefersReducedMotion();
  const isConnected = callState === 'connected';
  const isConnecting = callState === 'connecting';

  const pulseScale =
    !reduced && isConnected && orbMode === 'listening' && !isMuted
      ? 1 + micLevel * 0.22
      : 1;

  const rippleScale =
    !reduced && isConnected && orbMode === 'listening' && !isMuted
      ? 1.08 + micLevel * 0.48
      : 1.04;

  const rippleOpacity =
    isConnected && orbMode === 'listening' && !isMuted
      ? Math.min(0.65, 0.14 + micLevel * 0.65)
      : 0.08;

  return (
    <div
      className={`relative flex items-center justify-center select-none transition-all duration-150 ${
        compact ? 'h-24 w-24 sm:h-40 sm:w-40' : 'h-28 w-28 sm:h-44 sm:w-44'
      }`}
    >
      {/* Outer Voice Ripple Halo (Listening) */}
      <div
        className="absolute inset-1.5 sm:inset-2 rounded-full border border-[#4FC3FF]/45 transition-transform duration-100 pointer-events-none"
        style={{
          transform: `scale(${rippleScale})`,
          opacity: rippleOpacity,
          boxShadow: '0 0 36px rgba(79, 195, 255, 0.35)',
        }}
      />

      {/* Secondary Ambient Ring */}
      <div
        className={`absolute inset-3 sm:inset-4 rounded-full border transition-all duration-200 pointer-events-none ${
          isConnected
            ? 'border-[#4FC3FF]/40'
            : 'border-[#2F80FF]/25'
        }`}
        style={{
          transform: `scale(${pulseScale})`,
        }}
      />

      {/* Spinning Thinking Arcs */}
      {(orbMode === 'thinking' || isConnecting) && (
        <motion.div
          animate={reduced ? undefined : { rotate: 360 }}
          transition={{ repeat: Infinity, duration: 2.2, ease: 'linear' }}
          className="absolute inset-2.5 sm:inset-3 rounded-full border-2 border-transparent border-t-[#4FC3FF] border-r-[#2F80FF]/70 pointer-events-none"
        />
      )}

      {/* Core Glowing Blue Orb */}
      <motion.div
        animate={
          reduced
            ? undefined
            : callState === 'idle'
            ? { scale: [1, 1.03, 1] }
            : { scale: pulseScale }
        }
        transition={
          callState === 'idle'
            ? { repeat: Infinity, duration: 3.6, ease: 'easeInOut' }
            : { duration: 0.08 }
        }
        className={`relative flex items-center justify-center rounded-full border border-[#4FC3FF]/55 overflow-hidden ${
          compact ? 'h-16 w-16 sm:h-28 sm:w-28' : 'h-20 w-20 sm:h-32 sm:w-32'
        }`}
        style={{
          background:
            'radial-gradient(circle at 35% 30%, rgba(79, 195, 255, 0.52) 0%, rgba(47, 128, 255, 0.34) 48%, rgba(5, 11, 26, 0.94) 100%)',
          boxShadow: isConnected
            ? '0 0 42px rgba(47, 128, 255, 0.65), inset 0 0 28px rgba(79, 195, 255, 0.35)'
            : '0 0 28px rgba(47, 128, 255, 0.38), inset 0 0 22px rgba(79, 195, 255, 0.2)',
        }}
      >
        {/* Inner Speaking Waveform */}
        {orbMode === 'speaking' ? (
          <div className="flex items-center justify-center gap-1 h-12 sm:h-16 px-3 sm:px-4" aria-hidden="true">
            {outputBars.map((level, idx) => (
              <span
                key={idx}
                className="w-1 sm:w-1.5 rounded-full bg-[#EAF4FF] transition-all duration-75"
                style={{
                  height: `${Math.round(14 + (reduced ? 0.35 : level) * 44)}%`,
                  opacity: 0.72 + level * 0.28,
                  boxShadow: '0 0 8px rgba(79, 195, 255, 0.85)',
                }}
              />
            ))}
          </div>
        ) : (
          <div className="h-14 w-14 sm:h-20 sm:w-20 rounded-full bg-[#4FC3FF]/20 blur-xl pointer-events-none" />
        )}
      </motion.div>
    </div>
  );
};
