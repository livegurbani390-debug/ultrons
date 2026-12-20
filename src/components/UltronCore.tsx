import type { CoreState } from '../types/ultron.ts';

interface UltronCoreProps {
  coreState: CoreState;
  audioLevel: number;
  frequencyBars: number[];
  size?: 'sm' | 'lg';
  onClick?: () => void;
}

export function UltronCore({
  coreState,
  audioLevel,
  frequencyBars,
  size = 'lg',
  onClick,
}: UltronCoreProps) {
  const isLarge = size === 'lg';
  const dim = isLarge ? 236 : 64;
  const scaleBoost =
    coreState === 'speaking' || coreState === 'listening'
      ? 1 + audioLevel * (isLarge ? 0.12 : 0.08)
      : coreState === 'waking'
        ? 1.08
        : 1;

  const isActive = coreState !== 'idle';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={onClick ? 'Activate ULTRON AI Voice' : 'ULTRON AI Core'}
      style={{ width: dim, height: dim, transform: `scale(${scaleBoost})` }}
      className={`relative flex items-center justify-center rounded-full transition-transform duration-150 select-none ${
        onClick ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {/* Ambient crimson reactor glow */}
      <span
        aria-hidden="true"
        className={`absolute inset-0 rounded-full blur-2xl transition-opacity duration-300 ${
          isActive ? 'bg-red-600/45 opacity-100' : 'bg-red-700/20 opacity-70'
        }`}
      />

      {/* Wake-up expanding shockwave ring */}
      {coreState === 'waking' && (
        <span
          aria-hidden="true"
          className="animate-wake-wave absolute inset-2 rounded-full border-2 border-red-400/80"
        />
      )}

      {/* Outer rotating silver/crimson segmented ring */}
      <svg
        viewBox="0 0 200 200"
        className={`absolute inset-0 h-full w-full ${
          coreState === 'thinking' || coreState === 'waking'
            ? 'animate-spin-medium'
            : 'animate-spin-slow'
        }`}
      >
        <circle
          cx="100"
          cy="100"
          r="92"
          fill="none"
          stroke="rgba(212, 212, 216, 0.22)"
          strokeWidth="1.5"
          strokeDasharray="24 14 6 14"
        />
        <circle
          cx="100"
          cy="100"
          r="82"
          fill="none"
          stroke={isActive ? 'rgba(239, 68, 68, 0.78)' : 'rgba(239, 68, 68, 0.4)'}
          strokeWidth="2"
          strokeDasharray="48 26"
        />
      </svg>

      {/* Inner counter-rotating ring */}
      <svg viewBox="0 0 200 200" className="animate-spin-reverse absolute inset-0 h-full w-full">
        <circle
          cx="100"
          cy="100"
          r="66"
          fill="none"
          stroke="rgba(244, 244, 245, 0.28)"
          strokeWidth="1.25"
          strokeDasharray="10 12"
        />
      </svg>

      {/* Audio-reactive radial equalizer bars in large Voice Mode */}
      {isLarge && (
        <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full">
          {Array.from({ length: 32 }, (_, idx) => {
            const angle = (idx / 32) * Math.PI * 2;
            const barVal = frequencyBars[idx % Math.max(1, frequencyBars.length)] ?? 0;
            const extra =
              coreState === 'speaking' || coreState === 'listening'
                ? barVal * 20
                : coreState === 'thinking'
                  ? 5
                  : 2;
            const r1 = 52;
            const r2 = r1 + 4 + extra;
            const x1 = 100 + Math.cos(angle) * r1;
            const y1 = 100 + Math.sin(angle) * r1;
            const x2 = 100 + Math.cos(angle) * r2;
            const y2 = 100 + Math.sin(angle) * r2;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isActive ? '#f87171' : '#71717a'}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      )}

      {/* Center metallic core + ULTRON dual optical eyes */}
      <span
        className={`relative flex items-center justify-center rounded-full border bg-gradient-to-b from-zinc-900 to-black shadow-[inset_0_0_18px_rgba(239,68,68,0.45),0_0_24px_rgba(220,38,38,0.35)] ${
          isLarge ? 'h-24 w-24 border-red-500/60' : 'h-9 w-9 border-red-500/45'
        }`}
      >
        <span className={`flex items-center ${isLarge ? 'gap-2.5' : 'gap-1'}`}>
          <span
            className={`rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.95)] transition-all ${
              isLarge ? 'h-2 w-5' : 'h-1 w-2'
            }`}
          />
          <span
            className={`rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.95)] transition-all ${
              isLarge ? 'h-2 w-5' : 'h-1 w-2'
            }`}
          />
        </span>
      </span>
    </button>
  );
}
