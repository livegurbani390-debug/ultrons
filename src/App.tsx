import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Check,
  ChevronDown,
  Eraser,
  LayoutTemplate,
  LogIn,
  PanelLeft,
  PhoneCall,
  Settings,
  SquarePen,
} from 'lucide-react';
import { auth, authFetch, getAuthHeaders, logOut, signInWithGoogle } from './lib/firebase.ts';
import { ParticleField } from './components/ParticleField.tsx';
import { UltronCore } from './components/UltronCore.tsx';
import { ChatSidebar } from './components/ChatSidebar.tsx';
import { ChatPanel } from './components/ChatPanel.tsx';
import { LiveCallOverlay } from './components/LiveCallOverlay.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { WebStudioModal } from './components/WebStudioModal.tsx';
import { useLiveCall } from './hooks/useLiveCall.ts';
import { useVoiceAssistant, type DictationAction } from './hooks/useVoiceAssistant.ts';
import type {
  ChatMessage,
  ChatSession,
  CoreState,
  GroundingPlace,
  GroundingSource,
  LanguageMode,
  PluginId,
  UltronSettings,
  VoiceName,
} from './types/ultron.ts';

const SETTINGS_STORAGE_KEY = 'ultron_ai_settings_v1';

const DEFAULT_SETTINGS: UltronSettings = {
  preferredLanguage: 'auto',
  voiceEnabled: false,
  voiceName: 'Fenrir',
  particlesEnabled: true,
};

function loadLocalSettings(): UltronSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UltronSettings>;
    return {
      preferredLanguage: parsed.preferredLanguage ?? 'auto',
      voiceEnabled: parsed.voiceEnabled ?? false,
      voiceName: parsed.voiceName ?? 'Fenrir',
      particlesEnabled: parsed.particlesEnabled ?? true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected interface error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ULTRON AI render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090d] p-6 text-center text-zinc-100">
          <h1 className="font-display text-2xl font-semibold text-red-400">ULTRON AI Recovery</h1>
          <p className="mt-2 max-w-md text-sm text-zinc-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-500 cursor-pointer"
          >
            Reload Interface
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function UltronDashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');

  const [isThinking, setIsThinking] = useState(false);
  const [isWaking, setIsWaking] = useState(true);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [webStudioOpen, setWebStudioOpen] = useState(false);
  const [activePlugins, setActivePlugins] = useState<PluginId[]>([]);
  const [settings, setSettings] = useState<UltronSettings>(loadLocalSettings);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const activeSessionRef = useRef<number | null>(activeSessionId);
  activeSessionRef.current = activeSessionId;
  const settingsRef = useRef<UltronSettings>(settings);
  settingsRef.current = settings;
  const activePluginsRef = useRef<PluginId[]>(activePlugins);
  activePluginsRef.current = activePlugins;
  const callActiveRef = useRef<boolean>(false);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setIsWaking(false), 1200);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.content = canonicalUrl;
  }, []);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [headerMenuOpen]);

  const loadUserSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await authFetch('/api/sessions');
      if (!res.ok) throw new Error('Failed to load conversation history.');
      const data = (await res.json()) as { sessions: ChatSession[] };
      setSessions(data.sessions || []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load history.');
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);

      if (firebaseUser) {
        try {
          const res = await authFetch('/api/user/settings');
          if (res.ok) {
            const data = (await res.json()) as {
              user?: {
                preferredLanguage?: LanguageMode;
                voiceEnabled?: boolean;
                voiceName?: VoiceName;
              };
            };
            if (data.user) {
              setSettings((prev) => {
                const next: UltronSettings = {
                  ...prev,
                  preferredLanguage: data.user?.preferredLanguage ?? prev.preferredLanguage,
                  voiceEnabled: data.user?.voiceEnabled ?? prev.voiceEnabled,
                  voiceName: data.user?.voiceName ?? prev.voiceName,
                };
                localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
                return next;
              });
            }
          }
        } catch {
          // Keep local settings if background sync fails
        }
        await loadUserSessions();
      } else {
        setSessions([]);
        setActiveSessionId(null);
      }
    });

    return () => unsubscribe();
  }, [loadUserSessions]);

  const sendMessageRef = useRef<(text: string, customHistory?: ChatMessage[]) => Promise<void>>(
    async () => {},
  );

  const {
    isListening,
    isSpeaking,
    isTranscribing,
    recordingSeconds,
    frequencyBars,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  } = useVoiceAssistant({
    languageMode: settings.preferredLanguage,
    voiceName: settings.voiceName,
    onTranscriptReady: (transcript, action) => {
      if (action === 'insert') {
        setInputValue((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      } else {
        void sendMessageRef.current(transcript);
      }
    },
    onError: (msg) => {
      setErrorMessage(msg);
    },
  });

  const {
    callStatus,
    isMuted: isCallMuted,
    isAiSpeaking: isCallAiSpeaking,
    callSeconds,
    liveUserTranscript,
    liveAiTranscript,
    callAudioLevel,
    callFrequencyBars,
    startCall,
    endCall,
    toggleMute: toggleCallMute,
    interruptAi: interruptCallAi,
  } = useLiveCall({
    languageMode: settings.preferredLanguage,
    voiceName: settings.voiceName,
    onError: (msg) => {
      setErrorMessage(msg);
    },
    onCallEndedWithTurns: (turns) => {
      const nowTime = Date.now();
      const callMsgs: ChatMessage[] = [];
      turns.forEach((turn, idx) => {
        if (turn.userText) {
          callMsgs.push({
            id: `call-u-${nowTime}-${idx}`,
            role: 'user',
            content: turn.userText,
            createdAt: new Date(nowTime + idx * 2).toISOString(),
          });
        }
        if (turn.aiText) {
          callMsgs.push({
            id: `call-m-${nowTime}-${idx}`,
            role: 'model',
            content: turn.aiText,
            createdAt: new Date(nowTime + idx * 2 + 1).toISOString(),
          });
        }
      });
      if (callMsgs.length > 0) {
        setMessages((prev) => [...prev, ...callMsgs]);
      }
    },
  });

  callActiveRef.current = callStatus !== 'idle';

  const handleSendMessage = useCallback(
    async (rawText: string, overrideHistory?: ChatMessage[]) => {
      const text = rawText.trim();
      if (!text || isThinking) return;

      setErrorMessage(null);
      stopSpeaking();

      const userMsgId = `u-${Date.now()}`;
      const modelMsgId = `m-${Date.now() + 1}`;
      const nowIso = new Date().toISOString();

      const sourceHistory = overrideHistory ?? messagesRef.current;
      const historyPayload = sourceHistory
        .filter((m) => m.content.trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      setMessages([
        ...sourceHistory,
        { id: userMsgId, role: 'user', content: text, createdAt: nowIso },
        { id: modelMsgId, role: 'model', content: '', createdAt: nowIso, isStreaming: true },
      ]);
      setIsThinking(true);

      try {
        const authHeaders = await getAuthHeaders();
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            sessionId: activeSessionRef.current,
            languageMode: settingsRef.current.preferredLanguage,
            plugins: activePluginsRef.current,
          }),
        });

        if (!response.ok) {
          const errJson = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Server error (${response.status})`);
        }

        if (!response.body) {
          throw new Error('Response stream unavailable.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;

            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;

            const payload = JSON.parse(jsonStr) as {
              type: 'session' | 'chunk' | 'grounding' | 'done' | 'error';
              sessionId?: number;
              isNew?: boolean;
              text?: string;
              sources?: GroundingSource[];
              places?: GroundingPlace[];
              error?: string;
            };

            if (payload.type === 'session' && payload.sessionId) {
              setActiveSessionId(payload.sessionId);
            } else if (payload.type === 'chunk' && payload.text) {
              accumulated += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId ? { ...m, content: accumulated } : m,
                ),
              );
            } else if (payload.type === 'grounding') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId
                    ? {
                        ...m,
                        sources: payload.sources?.length ? payload.sources : m.sources,
                        places: payload.places?.length ? payload.places : m.places,
                      }
                    : m,
                ),
              );
            } else if (payload.type === 'error') {
              throw new Error(payload.error || 'AI generation failed.');
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === modelMsgId ? { ...m, isStreaming: false } : m,
          ),
        );

        if (auth.currentUser) {
          void loadUserSessions();
        }

        if (
          accumulated.trim() &&
          settingsRef.current.voiceEnabled &&
          !callActiveRef.current
        ) {
          void speakText(accumulated);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach ULTRON AI.';
        setErrorMessage(msg);
        setMessages((prev) => prev.filter((m) => m.id !== modelMsgId));
      } finally {
        setIsThinking(false);
      }
    },
    [isThinking, loadUserSessions, speakText, stopSpeaking],
  );

  sendMessageRef.current = handleSendMessage;

  const handleRegenerateLast = () => {
    if (isThinking) return;
    const current = messagesRef.current;
    const lastUserIdx = current.map((m) => m.role).lastIndexOf('user');
    if (lastUserIdx === -1) return;
    const lastUserText = current[lastUserIdx].content;
    const priorHistory = current.slice(0, lastUserIdx);
    void handleSendMessage(lastUserText, priorHistory);
  };

  const coreState: CoreState = useMemo(() => {
    if (isWaking) return 'waking';
    if (isListening || isTranscribing) return 'listening';
    if (isThinking) return 'thinking';
    if (isSpeaking) return 'speaking';
    return 'idle';
  }, [isListening, isSpeaking, isThinking, isTranscribing, isWaking]);

  const handleStartVoiceCall = () => {
    setErrorMessage(null);
    stopSpeaking();
    if (isListening) {
      stopListening('cancel');
    }
    void startCall();
  };

  const handleTogglePlugin = useCallback((plugin: PluginId) => {
    setActivePlugins((prev) => {
      if (prev.includes(plugin)) {
        return prev.filter((p) => p !== plugin);
      }
      if (plugin === 'maps') {
        return ['maps'];
      }
      return [...prev.filter((p) => p !== 'maps'), plugin];
    });
  }, []);

  const handleSelectSession = async (sessionId: number) => {
    setErrorMessage(null);
    stopSpeaking();
    setActiveSessionId(sessionId);
    try {
      const res = await authFetch(`/api/sessions/${sessionId}/messages`);
      if (!res.ok) throw new Error('Unable to load selected conversation.');
      const data = (await res.json()) as {
        messages: { id: number; role: 'user' | 'model'; content: string; createdAt: string }[];
      };
      setMessages(
        (data.messages || []).map((m) => ({
          id: `db-${m.id}`,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt,
        })),
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load messages.');
    }
  };

  const handleNewChat = () => {
    stopSpeaking();
    setActiveSessionId(null);
    setMessages([]);
    setErrorMessage(null);
  };

  const handleDeleteSession = async (sessionId: number) => {
    try {
      const res = await authFetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete conversation.');
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete session.');
    }
  };

  const handleClearAllHistory = async () => {
    try {
      const res = await authFetch('/api/sessions', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to clear history.');
      setSessions([]);
      setActiveSessionId(null);
      setMessages([]);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to clear history.');
    }
  };

  const handleUpdateSettings = async (partial: Partial<UltronSettings>) => {
    const next: UltronSettings = { ...settings, ...partial };
    setSettings(next);
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));

    if (user) {
      try {
        await authFetch('/api/user/settings', {
          method: 'PUT',
          body: JSON.stringify({
            preferredLanguage: next.preferredLanguage,
            voiceEnabled: next.voiceEnabled,
            voiceName: next.voiceName,
          }),
        });
      } catch {
        // Keep local preference
      }
    }
  };

  const handleSignIn = async () => {
    setErrorMessage(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage(msg);
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await logOut();
      setActiveSessionId(null);
      setMessages([]);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  };

  const formattedTime = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const formattedDate = now.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="relative flex h-screen w-full overflow-hidden bg-[#09090d] text-zinc-100">
      {/* Subtle Futuristic Crimson/Silver Ambient Glow & Particles */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(circle_at_55%_20%,rgba(220,38,38,0.12),transparent_55%)]"
      />
      <ParticleField coreState={coreState} enabled={settings.particlesEnabled} />

      {/* Left ChatGPT Sidebar */}
      <ChatSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        user={user}
        authLoading={authLoading}
        sessions={sessions}
        sessionsLoading={sessionsLoading}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onDeleteSession={handleDeleteSession}
        onClearAllHistory={handleClearAllHistory}
        onOpenVoiceMode={handleStartVoiceCall}
        onOpenWebStudio={() => setWebStudioOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {/* Right Main ChatGPT Viewport */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 px-3 sm:px-5">
          <div className="flex items-center gap-1 shrink-0">
            {!sidebarOpen && (
              <>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open sidebar"
                  title="Open sidebar"
                  className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <PanelLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNewChat}
                  aria-label="New chat"
                  title="New chat"
                  className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <SquarePen className="h-5 w-5" />
                </button>
              </>
            )}

            <div className="relative" ref={headerMenuRef}>
              <button
                type="button"
                onClick={() => setHeaderMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-display text-base font-semibold tracking-wide text-zinc-100 transition-colors hover:bg-white/[0.07] whitespace-nowrap shrink-0 cursor-pointer"
              >
                ULTRON <span className="text-red-500">AI</span>
                <ChevronDown className="h-4 w-4 text-zinc-400" />
              </button>

              {headerMenuOpen && (
                <div className="absolute left-0 top-11 z-40 w-64 rounded-2xl border border-white/12 bg-[#16171e] p-2 shadow-2xl">
                  <p className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                    Response Language
                  </p>
                  {(
                    [
                      { id: 'auto', label: 'Auto-Detect (All)' },
                      { id: 'en', label: 'English' },
                      { id: 'hi', label: 'Hindi (हिन्दी)' },
                      { id: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)' },
                      { id: 'hinglish', label: 'Hinglish' },
                    ] as { id: LanguageMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        void handleUpdateSettings({ preferredLanguage: opt.id });
                        setHeaderMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      {settings.preferredLanguage === opt.id && (
                        <Check className="h-3.5 w-3.5 text-red-400" />
                      )}
                    </button>
                  ))}

                  <div className="my-1.5 border-t border-white/[0.08]" />

                  <button
                    type="button"
                    onClick={() => {
                      void handleUpdateSettings({ voiceEnabled: !settings.voiceEnabled });
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-zinc-200 hover:bg-white/[0.07] cursor-pointer"
                  >
                    <span>Auto-Speak Replies</span>
                    <span className={settings.voiceEnabled ? 'text-red-400 font-medium' : 'text-zinc-500'}>
                      {settings.voiceEnabled ? 'On' : 'Off'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline px-2 font-mono text-xs text-zinc-400 tabular-nums">
              {formattedTime} <span aria-hidden="true">·</span> {formattedDate}
            </span>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleNewChat}
                title="Clear current chat"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white whitespace-nowrap cursor-pointer"
              >
                <Eraser className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setWebStudioOpen(true)}
              aria-label="Open Web Studio"
              title="Build Website & Connect Domain"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/30 hover:bg-white/[0.1] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutTemplate className="h-3.5 w-3.5 text-zinc-300" />
              <span className="hidden sm:inline">Build Site</span>
            </button>

            <button
              type="button"
              onClick={handleStartVoiceCall}
              aria-label="Call ULTRON AI"
              title="Live Voice Call with ULTRON"
              className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-950/35 px-3 py-1.5 text-xs font-medium text-red-200 transition-colors hover:border-red-400/60 hover:bg-red-600/30 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneCall className="h-3.5 w-3.5 text-red-400" />
              <span className="hidden sm:inline">Call</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              title="Settings"
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>

            {!user && (
              <button
                type="button"
                disabled={authLoading}
                onClick={handleSignIn}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                Log in
              </button>
            )}
          </div>
        </header>

        <ChatPanel
          messages={messages}
          inputValue={inputValue}
          onInputChange={setInputValue}
          coreState={coreState}
          isListening={isListening}
          isSpeaking={isSpeaking}
          isTranscribing={isTranscribing}
          recordingSeconds={recordingSeconds}
          frequencyBars={frequencyBars}
          languageMode={settings.preferredLanguage}
          activePlugins={activePlugins}
          errorMessage={errorMessage}
          onDismissError={() => setErrorMessage(null)}
          onSendMessage={(t) => void handleSendMessage(t)}
          onRegenerateLast={handleRegenerateLast}
          onStartDictation={() => void startListening('insert')}
          onStopDictation={(action: DictationAction) => stopListening(action)}
          onOpenVoiceMode={handleStartVoiceCall}
          onOpenWebStudio={() => setWebStudioOpen(true)}
          onTogglePlugin={handleTogglePlugin}
          onSpeakMessage={(t) => void speakText(t)}
          onStopSpeaking={stopSpeaking}
          onSelectLanguage={(lang) => void handleUpdateSettings({ preferredLanguage: lang })}
        />

        {/* Quiet Footer */}
        <footer className="shrink-0 py-1.5 text-center text-[11px] text-zinc-400">
          Created with AI technology. <span aria-hidden="true">·</span> Made by Tamanpreet Singh
        </footer>
      </div>

      <LiveCallOverlay
        callStatus={callStatus}
        isMuted={isCallMuted}
        isAiSpeaking={isCallAiSpeaking}
        callSeconds={callSeconds}
        liveUserTranscript={liveUserTranscript}
        liveAiTranscript={liveAiTranscript}
        audioLevel={callAudioLevel}
        frequencyBars={callFrequencyBars}
        voiceName={settings.voiceName}
        onToggleMute={toggleCallMute}
        onInterruptAi={interruptCallAi}
        onEndCall={endCall}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={(partial) => void handleUpdateSettings(partial)}
        onTestVoice={() =>
          void speakText('ULTRON AI voice system calibrated and ready for your command.')
        }
      />

      <WebStudioModal
        isOpen={webStudioOpen}
        onClose={() => setWebStudioOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <UltronDashboard />
    </AppErrorBoundary>
  );
}
