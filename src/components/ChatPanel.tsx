import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  Blocks,
  Check,
  Copy,
  ExternalLink,
  Globe,
  LayoutTemplate,
  Link2,
  Loader2,
  MapPin,
  Mic,
  RotateCcw,
  Search,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DictationAction } from '../hooks/useVoiceAssistant.ts';
import type { ChatMessage, CoreState, LanguageMode, PluginId } from '../types/ultron.ts';
import { UltronCore } from './UltronCore.tsx';

interface ChatPanelProps {
  messages: ChatMessage[];
  inputValue: string;
  onInputChange: (val: string) => void;
  coreState: CoreState;
  isListening: boolean;
  isSpeaking: boolean;
  isTranscribing: boolean;
  recordingSeconds: number;
  frequencyBars: number[];
  languageMode: LanguageMode;
  activePlugins: PluginId[];
  errorMessage: string | null;
  onDismissError: () => void;
  onSendMessage: (text: string) => void;
  onRegenerateLast: () => void;
  onStartDictation: () => void;
  onStopDictation: (action: DictationAction) => void;
  onOpenVoiceMode: () => void;
  onOpenWebStudio: () => void;
  onTogglePlugin: (plugin: PluginId) => void;
  onSpeakMessage: (text: string) => void;
  onStopSpeaking: () => void;
  onSelectLanguage: (mode: LanguageMode) => void;
}

const SUGGESTION_CHIPS: { label: string; prompt: string }[] = [
  {
    label: 'What can you do?',
    prompt: 'Introduce yourself and explain what you can help me with today.',
  },
  {
    label: 'हिन्दी में बात करें',
    prompt: 'नमस्ते उल्ट्रॉन, आज आप मेरी किस तरह मदद कर सकते हैं?',
  },
  {
    label: 'ਪੰਜਾਬੀ ਵਿੱਚ ਗੱਲ ਕਰੋ',
    prompt: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਅਲਟ੍ਰੋਨ, ਤੁਸੀਂ ਮੇਰੀ ਕੀ ਮਦਦ ਕਰ ਸਕਦੇ ਹੋ?',
  },
  {
    label: 'Plan in Hinglish',
    prompt: 'Yaar, mujhe aaj ke liye ek high-productivity schedule plan karke do.',
  },
];

const LANGUAGE_LABELS: { id: LanguageMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'pa', label: 'ਪੰਜਾਬੀ' },
  { id: 'hinglish', label: 'Hinglish' },
];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const lang = match ? match[1] : '';
  const codeText = String(children ?? '').replace(/\n$/, '');

  const isInline = !match && !codeText.includes('\n');
  if (isInline) {
    return (
      <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px] text-red-300">
        {children}
      </code>
    );
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/10 bg-[#0d0e13]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.04] px-3.5 py-2 text-xs text-zinc-400">
        <span className="font-mono">{lang || 'code'}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(codeText);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              // Ignore
            }
          }}
          className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-red-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy code
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-zinc-100">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

const PLUGIN_OPTIONS: {
  id: PluginId;
  name: string;
  description: string;
  icon: typeof Search;
}[] = [
  {
    id: 'web_search',
    name: 'Web Search',
    description: 'Live Google search & source links',
    icon: Search,
  },
  {
    id: 'url_reader',
    name: 'URL Reader',
    description: 'Read & analyze any website URL',
    icon: Link2,
  },
  {
    id: 'maps',
    name: 'Local Places',
    description: 'Find places & directions via Maps',
    icon: MapPin,
  },
];

export function ChatPanel({
  messages,
  inputValue,
  onInputChange,
  coreState,
  isListening,
  isSpeaking,
  isTranscribing,
  recordingSeconds,
  frequencyBars,
  languageMode,
  activePlugins,
  errorMessage,
  onDismissError,
  onSendMessage,
  onRegenerateLast,
  onStartDictation,
  onStopDictation,
  onOpenVoiceMode,
  onOpenWebStudio,
  onTogglePlugin,
  onSpeakMessage,
  onStopSpeaking,
  onSelectLanguage,
}: ChatPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [pluginsMenuOpen, setPluginsMenuOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const pluginsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: coreState === 'thinking' ? 'auto' : 'smooth',
    });
  }, [messages, coreState]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  }, [inputValue]);

  useEffect(() => {
    if (!langMenuOpen && !pluginsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
      if (pluginsMenuRef.current && !pluginsMenuRef.current.contains(e.target as Node)) {
        setPluginsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [langMenuOpen, pluginsMenuOpen]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || coreState === 'thinking') return;
    onSendMessage(trimmed);
    onInputChange('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore
    }
  };

  const currentLangLabel =
    LANGUAGE_LABELS.find((l) => l.id === languageMode)?.label ?? 'Auto';

  const composerBox = (
    <form
      onSubmit={handleSubmit}
      className="pointer-events-auto relative w-full rounded-[26px] border border-white/[0.12] bg-[#13141c]/95 px-4 pt-3 pb-2.5 shadow-[0_0_50px_rgba(220,38,38,0.1),0_20px_55px_rgba(0,0,0,0.8)] transition-all focus-within:border-red-500/55 focus-within:shadow-[0_0_55px_rgba(220,38,38,0.2),0_20px_55px_rgba(0,0,0,0.85)] before:pointer-events-none before:absolute before:inset-x-8 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-red-500/55 before:to-transparent"
    >
      {isListening ? (
        <div className="flex items-center justify-between gap-3 py-1.5">
          <button
            type="button"
            onClick={() => onStopDictation('cancel')}
            aria-label="Cancel voice recording"
            title="Cancel"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-zinc-300 transition-colors hover:bg-white/[0.15] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-1 items-center justify-center gap-1 h-8 px-2 overflow-hidden">
            {Array.from({ length: 24 }, (_, idx) => {
              const barVal = frequencyBars[idx] ?? 0.08;
              const hPct = Math.min(100, Math.max(14, Math.round(barVal * 135)));
              return (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-red-400 transition-all duration-75"
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
            <span className="ml-2 font-mono text-xs text-zinc-300 tabular-nums shrink-0">
              {formatDuration(recordingSeconds)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onStopDictation('insert')}
              aria-label="Insert transcribed text"
              title="Finish and edit text"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.1] text-zinc-100 transition-colors hover:bg-white/[0.2] cursor-pointer"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onStopDictation('send')}
              aria-label="Transcribe and send"
              title="Transcribe and send"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-500 cursor-pointer"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <>
          {isTranscribing && (
            <div className="mb-2 flex items-center gap-2 text-xs text-red-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Transcribing your voice...</span>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message ULTRON AI"
            className="max-h-[180px] min-h-[28px] w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="relative" ref={langMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setLangMenuOpen((prev) => !prev);
                    setPluginsMenuOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-white whitespace-nowrap cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5 text-red-400" />
                  {currentLangLabel}
                </button>

                {langMenuOpen && (
                  <div className="absolute bottom-11 left-0 z-30 w-40 rounded-xl border border-white/12 bg-[#171821] p-1.5 shadow-2xl">
                    {LANGUAGE_LABELS.map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => {
                          onSelectLanguage(lang.id);
                          setLangMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          languageMode === lang.id
                            ? 'bg-red-600/25 text-red-200 font-medium'
                            : 'text-zinc-300 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span>{lang.label}</span>
                        {languageMode === lang.id && <Check className="h-3.5 w-3.5 text-red-400" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative" ref={pluginsMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setPluginsMenuOpen((prev) => !prev);
                    setLangMenuOpen(false);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    activePlugins.length > 0
                      ? 'border-red-500/45 bg-red-950/35 text-red-200 hover:bg-red-950/50'
                      : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                  }`}
                >
                  <Blocks className="h-3.5 w-3.5 text-red-400" />
                  <span>
                    Plugins{activePlugins.length > 0 ? ` (${activePlugins.length})` : ''}
                  </span>
                </button>

                {pluginsMenuOpen && (
                  <div className="absolute bottom-11 left-0 z-30 w-64 rounded-2xl border border-white/12 bg-[#171821] p-2 shadow-2xl">
                    <p className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                      ULTRON Plugins & Tools
                    </p>
                    <div className="space-y-1">
                      {PLUGIN_OPTIONS.map((plugin) => {
                        const Icon = plugin.icon;
                        const enabled = activePlugins.includes(plugin.id);
                        return (
                          <button
                            key={plugin.id}
                            type="button"
                            onClick={() => onTogglePlugin(plugin.id)}
                            className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              enabled
                                ? 'bg-red-600/20 text-zinc-100'
                                : 'text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  enabled ? 'text-red-400' : 'text-zinc-400'
                                }`}
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-medium">{plugin.name}</p>
                                <p className="truncate text-[11px] text-zinc-400">
                                  {plugin.description}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                enabled
                                  ? 'border-red-500 bg-red-600 text-white'
                                  : 'border-zinc-600'
                              }`}
                            >
                              {enabled && <Check className="h-3 w-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="my-1.5 border-t border-white/[0.08]" />

                    <button
                      type="button"
                      onClick={() => {
                        setPluginsMenuOpen(false);
                        onOpenWebStudio();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-zinc-200 transition-colors hover:bg-white/[0.08] cursor-pointer"
                    >
                      <LayoutTemplate className="h-4 w-4 shrink-0 text-red-400" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium">Web Studio Builder</p>
                        <p className="truncate text-[11px] text-zinc-400">
                          Build & host sites + custom domain
                        </p>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isSpeaking && (
                <button
                  type="button"
                  onClick={onStopSpeaking}
                  aria-label="Stop speaking"
                  title="Stop voice"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-red-500/45 bg-red-950/60 text-red-300 transition-colors hover:bg-red-900/70 cursor-pointer"
                >
                  <VolumeX className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                disabled={isTranscribing}
                onClick={onStartDictation}
                aria-label="Dictate with microphone"
                title="Dictate"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <Mic className="h-4 w-4" />
              </button>

              {inputValue.trim() || coreState === 'thinking' ? (
                <button
                  type="submit"
                  aria-label={coreState === 'thinking' ? 'Generating' : 'Send message'}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer ${
                    coreState === 'thinking'
                      ? 'bg-zinc-200 text-zinc-900'
                      : 'bg-red-600 text-white hover:bg-red-500'
                  }`}
                >
                  {coreState === 'thinking' ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenVoiceMode}
                  aria-label="Call ULTRON AI"
                  title="Call ULTRON"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-950 transition-transform hover:scale-105 cursor-pointer"
                >
                  <AudioLines className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </form>
  );

  const lastModelIndex = messages.map((m) => m.role).lastIndexOf('model');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {errorMessage && (
        <div className="mx-auto mt-2 w-full max-w-[768px] px-4">
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/90 px-4 py-2.5 text-xs text-red-200"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {messages.some((m) => m.role === 'user') && (
                <button
                  type="button"
                  onClick={onRegenerateLast}
                  className="inline-flex items-center gap-1 rounded-md bg-red-500/20 px-2.5 py-1 font-medium text-red-100 hover:bg-red-500/35 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDismissError}
                className="text-red-300 hover:text-white whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {messages.length === 0 ? (
        /* Centered ChatGPT Home View with Animated ULTRON Core Emblem */
        <div className="flex flex-1 flex-col items-center justify-center px-4 pb-10">
          <div className="mx-auto flex w-full max-w-[768px] flex-col items-center">
            <div className="mb-4">
              <UltronCore
                coreState={coreState}
                audioLevel={0}
                frequencyBars={frequencyBars}
                size="sm"
                onClick={onOpenVoiceMode}
              />
            </div>

            <h1 className="font-display mb-6 text-center text-2xl font-semibold tracking-tight text-zinc-100 sm:text-[32px] text-balance">
              What can I help with?
            </h1>

            {composerBox}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {SUGGESTION_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => onSendMessage(chip.prompt)}
                  className="rounded-full border border-white/[0.1] bg-[#16171e] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-red-500/45 hover:bg-[#1e202a] hover:text-white whitespace-nowrap cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Clean Full-Height ChatGPT Conversation Thread */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-8">
            <div className="mx-auto max-w-[768px] space-y-6">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] sm:max-w-[72%] rounded-3xl bg-[#272832] px-5 py-3 text-[15px] leading-relaxed text-zinc-100">
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      </div>
                    </div>
                  );
                }

                const isLastModel = idx === lastModelIndex;

                return (
                  <div key={msg.id} className="flex items-start gap-3.5 sm:gap-4">
                    <div
                      aria-hidden="true"
                      className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-700/80 bg-black shadow-[0_0_12px_rgba(220,38,38,0.28)] ${
                        msg.isStreaming ? 'border-red-500/75' : ''
                      }`}
                    >
                      <span className="flex items-center gap-0.5">
                        <span className="h-1 w-1.5 rounded-full bg-red-500" />
                        <span className="h-1 w-1.5 rounded-full bg-red-500" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      {msg.content ? (
                        <div className="prose prose-invert max-w-none text-[15.5px] leading-7 text-zinc-100 prose-p:my-2 prose-pre:my-0 prose-pre:bg-transparent prose-pre:p-0 prose-headings:font-display prose-headings:text-zinc-100 prose-li:my-1">
                          <Markdown
                            components={{
                              code: ({ className, children }) => (
                                <CodeBlock className={className}>{children}</CodeBlock>
                              ),
                            }}
                          >
                            {msg.content}
                          </Markdown>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 py-2.5" aria-label="Thinking">
                          <span className="h-2 w-2 rounded-full bg-red-500 animate-bounce" />
                          <span
                            className="h-2 w-2 rounded-full bg-red-400 animate-bounce"
                            style={{ animationDelay: '120ms' }}
                          />
                          <span
                            className="h-2 w-2 rounded-full bg-zinc-400 animate-bounce"
                            style={{ animationDelay: '240ms' }}
                          />
                        </div>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {msg.sources.slice(0, 6).map((src, sIdx) => (
                            <a
                              key={`${msg.id}-src-${sIdx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-red-500/40 hover:text-white"
                            >
                              <ExternalLink className="h-3 w-3 text-red-400 shrink-0" />
                              <span className="max-w-[200px] truncate">
                                {src.title || src.url.replace(/^https?:\/\//, '')}
                              </span>
                            </a>
                          ))}
                        </div>
                      )}

                      {msg.places && msg.places.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {msg.places.slice(0, 6).map((place, pIdx) => (
                            <a
                              key={`${msg.id}-plc-${pIdx}`}
                              href={place.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-red-500/40 hover:text-white"
                            >
                              <MapPin className="h-3 w-3 text-red-400 shrink-0" />
                              <span className="max-w-[200px] truncate">
                                {place.name || 'Open in Maps'}
                              </span>
                            </a>
                          ))}
                        </div>
                      )}

                      {msg.content && !msg.isStreaming && (
                        <div className="mt-2 flex items-center gap-1 text-zinc-500">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            title="Copy"
                            aria-label="Copy response"
                            className="rounded-lg p-1.5 transition-colors hover:bg-white/[0.08] hover:text-zinc-200 cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-4 w-4 text-red-400" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onSpeakMessage(msg.content)}
                            title="Read aloud"
                            aria-label="Read response aloud"
                            className="rounded-lg p-1.5 transition-colors hover:bg-white/[0.08] hover:text-red-300 cursor-pointer"
                          >
                            <Volume2 className="h-4 w-4" />
                          </button>

                          {isLastModel && (
                            <button
                              type="button"
                              onClick={onRegenerateLast}
                              title="Regenerate response"
                              aria-label="Regenerate response"
                              className="rounded-lg p-1.5 transition-colors hover:bg-white/[0.08] hover:text-zinc-200 cursor-pointer"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className="mx-auto w-full max-w-[768px] px-4 pb-2 pt-1">
            {composerBox}
          </div>
        </div>
      )}
    </div>
  );
}
