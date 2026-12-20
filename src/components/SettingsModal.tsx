import { useEffect } from 'react';
import { Volume2, X } from 'lucide-react';
import type { LanguageMode, UltronSettings, VoiceName } from '../types/ultron.ts';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UltronSettings;
  onUpdateSettings: (partial: Partial<UltronSettings>) => void;
  onTestVoice: () => void;
}

const VOICE_OPTIONS: { id: VoiceName; label: string; description: string }[] = [
  { id: 'Fenrir', label: 'Fenrir', description: 'Deep, authoritative tactical cadence' },
  { id: 'Charon', label: 'Charon', description: 'Calm, poised analytical delivery' },
  { id: 'Kore', label: 'Kore', description: 'Crisp, precision neutral articulation' },
  { id: 'Puck', label: 'Puck', description: 'Energetic, responsive conversational tone' },
  { id: 'Zephyr', label: 'Zephyr', description: 'Warm, approachable assistant presence' },
];

const LANGUAGE_OPTIONS: { id: LanguageMode; label: string }[] = [
  { id: 'auto', label: 'Auto-Detect (English / Hindi / Punjabi / Hinglish)' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi (हिन्दी)' },
  { id: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { id: 'hinglish', label: 'Hinglish' },
];

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onTestVoice,
}: SettingsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ultron-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#0b0c10] shadow-2xl">
        {/* Pinned Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
          <h2 id="ultron-settings-title" className="font-display text-lg font-semibold text-zinc-100">
            Assistant Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Language Mode */}
          <div>
            <label
              htmlFor="ultron-lang-select"
              className="block text-xs font-medium text-zinc-300"
            >
              Language & Script Preference
            </label>
            <select
              id="ultron-lang-select"
              value={settings.preferredLanguage}
              onChange={(e) =>
                onUpdateSettings({ preferredLanguage: e.target.value as LanguageMode })
              }
              className="mt-2 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-red-500/60 focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Voice Response Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/45 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-100">Auto-Speak Responses</p>
              <p className="text-xs text-zinc-400">
                Automatically vocalize ULTRON AI replies using text-to-speech
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.voiceEnabled}
              onClick={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.voiceEnabled ? 'bg-red-600' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.voiceEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Voice Persona */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Voice Persona</span>
              <button
                type="button"
                onClick={onTestVoice}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Test Voice
              </button>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VOICE_OPTIONS.map((voice) => {
                const selected = settings.voiceName === voice.id;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    onClick={() => onUpdateSettings({ voiceName: voice.id })}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-red-500/60 bg-red-950/30 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <p className="text-xs font-semibold text-zinc-200">{voice.label}</p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">{voice.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ambient Particles Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/45 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-zinc-100">Ambient Particle Field</p>
              <p className="text-xs text-zinc-400">
                Display animated neural particles in the background
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.particlesEnabled}
              onClick={() =>
                onUpdateSettings({ particlesEnabled: !settings.particlesEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.particlesEnabled ? 'bg-red-600' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  settings.particlesEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Pinned Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-zinc-800/80 bg-[#0b0c10] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-800 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-red-500 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
