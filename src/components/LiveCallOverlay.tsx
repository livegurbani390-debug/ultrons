import { useState } from 'react';
import { Captions, Mic, MicOff, PhoneOff, VolumeX } from 'lucide-react';
import type { LiveCallStatus } from '../hooks/useLiveCall.ts';
import type { CoreState, VoiceName } from '../types/ultron.ts';
import { UltronCore } from './UltronCore.tsx';

interface LiveCallOverlayProps {
  callStatus: LiveCallStatus;
  isMuted: boolean;
  isAiSpeaking: boolean;
  callSeconds: number;
  liveUserTranscript: string;
  liveAiTranscript: string;
  audioLevel: number;
  frequencyBars: number[];
  voiceName: VoiceName;
  onToggleMute: () => void;
  onInterruptAi: () => void;
  onEndCall: () => void;
}

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function LiveCallOverlay({
  callStatus,
  isMuted,
  isAiSpeaking,
  callSeconds,
  liveUserTranscript,
  liveAiTranscript,
  audioLevel,
  frequencyBars,
  voiceName,
  onToggleMute,
  onInterruptAi,
  onEndCall,
}: LiveCallOverlayProps) {
  const [showCaptions, setShowCaptions] = useState(true);

  if (callStatus === 'idle') return null;

  const coreState: CoreState =
    callStatus === 'connecting'
      ? 'waking'
      : isAiSpeaking
        ? 'speaking'
        : isMuted
          ? 'idle'
          : 'listening';

  const statusLabel =
    callStatus === 'connecting'
      ? 'Connecting to ULTRON...'
      : isMuted
        ? 'Microphone muted'
        : isAiSpeaking
          ? 'ULTRON is speaking · Speak anytime to interrupt'
          : 'Connected · Speak naturally';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON AI Live Call"
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#07070b]/97 px-5 py-6 backdrop-blur-md"
    >
      {/* Top Call Bar */}
      <div className="flex w-full max-w-2xl items-center justify-between">
        <div className="flex items-center gap-2.5 text-xs text-zinc-300">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              callStatus === 'connected'
                ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)] animate-pulse'
                : 'bg-amber-400 animate-pulse'
            }`}
          />
          <span className="font-display text-sm font-semibold tracking-wide text-zinc-100">
            ULTRON Call
          </span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="font-mono text-xs text-zinc-300 tabular-nums">
            {callStatus === 'connected' ? formatCallDuration(callSeconds) : 'Connecting'}
          </span>
          <span className="hidden sm:inline text-zinc-500">({voiceName})</span>
        </div>

        <button
          type="button"
          onClick={() => setShowCaptions((prev) => !prev)}
          aria-label={showCaptions ? 'Hide live captions' : 'Show live captions'}
          title={showCaptions ? 'Hide captions' : 'Show captions'}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            showCaptions
              ? 'border-red-500/45 bg-red-950/35 text-red-200'
              : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Captions className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Captions</span>
        </button>
      </div>

      {/* Center Animated Orb + Status + Live Subtitles */}
      <div className="flex w-full max-w-xl flex-col items-center gap-5">
        <UltronCore
          coreState={coreState}
          audioLevel={audioLevel}
          frequencyBars={frequencyBars}
          size="lg"
          onClick={() => {
            if (isAiSpeaking) {
              onInterruptAi();
            } else {
              onToggleMute();
            }
          }}
        />

        <p className="text-center text-sm font-medium text-zinc-300">{statusLabel}</p>

        {showCaptions && (liveUserTranscript || liveAiTranscript) && (
          <div className="w-full max-h-40 overflow-y-auto rounded-2xl border border-white/10 bg-[#12131a]/90 px-4 py-3 text-sm leading-relaxed space-y-2 shadow-xl">
            {liveUserTranscript && (
              <p className="text-zinc-300">
                <span className="font-semibold text-zinc-100">You: </span>
                {liveUserTranscript}
              </p>
            )}
            {liveAiTranscript && (
              <p className="text-red-100/95">
                <span className="font-semibold text-red-400">ULTRON: </span>
                {liveAiTranscript}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bottom ChatGPT-style Call Controls */}
      <div className="flex items-center gap-4 pb-2">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={isMuted ? 'Unmute mic' : 'Mute mic'}
          className={`flex h-14 w-14 items-center justify-center rounded-full border transition-colors cursor-pointer ${
            isMuted
              ? 'border-red-500/60 bg-red-950/60 text-red-300 hover:bg-red-900/70'
              : 'border-white/15 bg-[#191a22] text-zinc-100 hover:bg-zinc-800'
          }`}
        >
          {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        {isAiSpeaking && (
          <button
            type="button"
            onClick={onInterruptAi}
            aria-label="Interrupt ULTRON"
            title="Interrupt speaking"
            className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-[#191a22] text-zinc-100 transition-colors hover:bg-zinc-800 cursor-pointer"
          >
            <VolumeX className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          title="End Call"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-[0_0_26px_rgba(239,68,68,0.6)] transition-transform hover:scale-105 hover:bg-red-500 cursor-pointer"
        >
          <PhoneOff className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
