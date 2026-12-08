import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { OrbState } from '../types/jarvis';

interface ArcReactorOrbProps {
  state: OrbState;
  inputAnalyserRef: React.RefObject<AnalyserNode | null>;
  outputAnalyserRef: React.RefObject<AnalyserNode | null>;
  onToggleVoice: () => void;
}

const STATE_LABEL: Record<OrbState, string> = {
  idle: 'Standby — Tap orb to speak',
  wake_standby: 'Listening for "Hey Jarvis"',
  listening: 'Listening — Speak naturally',
  thinking: 'Processing request',
  speaking: 'JARVIS speaking — Tap to end',
};

export const ArcReactorOrb: React.FC<ArcReactorOrbProps> = ({
  state,
  inputAnalyserRef,
  outputAnalyserRef,
  onToggleVoice,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 320;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const freqData = new Uint8Array(64);
    let phase = 0;
    let smoothedLevel = 0;

    const render = () => {
      const currentState = stateRef.current;
      phase += currentState === 'thinking' ? 0.045 : 0.018;

      const analyser =
        currentState === 'speaking'
          ? outputAnalyserRef.current
          : currentState === 'listening'
          ? inputAnalyserRef.current
          : null;

      let targetLevel = 0.06;
      if (analyser) {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < 32; i++) {
          sum += freqData[i];
        }
        targetLevel = Math.min(1, sum / (32 * 165));
      } else if (currentState === 'thinking') {
        targetLevel = 0.35 + Math.sin(phase * 3) * 0.12;
      } else if (currentState === 'wake_standby') {
        targetLevel = 0.14 + Math.sin(phase * 1.5) * 0.05;
      } else {
        targetLevel = 0.08 + Math.sin(phase) * 0.03;
      }

      smoothedLevel += (targetLevel - smoothedLevel) * 0.22;

      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;

      const primaryRgb = '34, 211, 238';
      const coreRgb = '224, 247, 250';

      // Ambient reactor aura
      const auraRadius = 118 + smoothedLevel * 38;
      const aura = ctx.createRadialGradient(cx, cy, 18, cx, cy, auraRadius);
      aura.addColorStop(0, `rgba(${coreRgb}, ${0.32 + smoothedLevel * 0.3})`);
      aura.addColorStop(0.35, `rgba(${primaryRgb}, ${0.24 + smoothedLevel * 0.25})`);
      aura.addColorStop(0.75, `rgba(${primaryRgb}, 0.05)`);
      aura.addColorStop(1, 'rgba(4, 7, 13, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
      ctx.fill();

      // 64-bar radial holographic waveform
      const bars = 64;
      const baseR = 68;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
        let binValue = 0;
        if (analyser) {
          const binIdx = i % 32;
          binValue = freqData[binIdx] / 255;
        } else {
          binValue =
            smoothedLevel *
            (0.45 + 0.55 * Math.abs(Math.sin(phase * 2 + i * 0.35)));
        }

        const barLen = 5 + binValue * (currentState === 'speaking' ? 42 : 28);
        const x1 = cx + Math.cos(angle) * baseR;
        const y1 = cy + Math.sin(angle) * baseR;
        const x2 = cx + Math.cos(angle) * (baseR + barLen);
        const y2 = cy + Math.sin(angle) * (baseR + barLen);

        ctx.strokeStyle = `rgba(${primaryRgb}, ${0.35 + binValue * 0.65})`;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Luminous Inner Arc Core
      const coreR = 34 + smoothedLevel * 8;
      const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coreR);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.45, `rgba(${coreRgb}, 0.95)`);
      coreGrad.addColorStop(0.85, `rgba(${primaryRgb}, 0.75)`);
      coreGrad.addColorStop(1, `rgba(${primaryRgb}, 0)`);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [inputAnalyserRef, outputAnalyserRef]);

  const ringStroke = '#22D3EE';
  const ringSpeed = state === 'thinking' ? 3.5 : state === 'speaking' ? 8 : 18;

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={STATE_LABEL[state]}
        className="group relative flex h-[280px] w-[280px] sm:h-[320px] sm:w-[320px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-4 focus-visible:ring-offset-[#04070D] cursor-pointer"
      >
        {/* Geometric SVG HUD rings */}
        <svg
          viewBox="0 0 320 320"
          className="absolute inset-0 h-full w-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Outer degree compass hairline */}
          <circle
            cx="160"
            cy="160"
            r="148"
            fill="none"
            stroke={ringStroke}
            strokeOpacity="0.18"
            strokeWidth="1"
          />

          {/* Rotating segmented outer stator */}
          <motion.g
            style={{ originX: '160px', originY: '160px' }}
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, ease: 'linear', duration: ringSpeed }}
          >
            <circle
              cx="160"
              cy="160"
              r="138"
              fill="none"
              stroke={ringStroke}
              strokeOpacity="0.45"
              strokeWidth="2.5"
              strokeDasharray="34 18 10 18"
            />
          </motion.g>

          {/* Counter-rotating inner gyroscopic segments */}
          <motion.g
            style={{ originX: '160px', originY: '160px' }}
            animate={{ rotate: -360 }}
            transition={{ repeat: Infinity, ease: 'linear', duration: ringSpeed * 0.65 }}
          >
            <circle
              cx="160"
              cy="160"
              r="114"
              fill="none"
              stroke={ringStroke}
              strokeOpacity="0.65"
              strokeWidth="3"
              strokeDasharray="22 14"
            />
            <circle
              cx="160"
              cy="160"
              r="54"
              fill="none"
              stroke={ringStroke}
              strokeOpacity="0.85"
              strokeWidth="2"
              strokeDasharray="12 8"
            />
          </motion.g>

          {/* Inner precision core housing */}
          <circle
            cx="160"
            cy="160"
            r="44"
            fill="none"
            stroke="#E0F2FE"
            strokeOpacity="0.5"
            strokeWidth="1.25"
          />
        </svg>

        {/* Real-time audio-reactive waveform canvas */}
        <canvas
          ref={canvasRef}
          className="relative z-10 h-full w-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.02] group-active:scale-[0.98]"
        />
      </button>

      {/* Clear state label below orb */}
      <p className="mt-2 text-xs font-mono tracking-wider uppercase text-cyan-300/90">
        {STATE_LABEL[state]}
      </p>
    </div>
  );
};
