import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LayoutTemplate,
  LogIn,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PhoneCall,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession } from '../types/ultron.ts';

interface ChatSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  authLoading: boolean;
  sessions: ChatSession[];
  sessionsLoading: boolean;
  activeSessionId: number | null;
  onSelectSession: (sessionId: number) => void;
  onNewChat: () => void;
  onDeleteSession: (sessionId: number) => void;
  onClearAllHistory: () => void;
  onOpenVoiceMode: () => void;
  onOpenWebStudio: () => void;
  onOpenSettings: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

function getDateBucket(iso: string): 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older' {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Older';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 7) return 'Previous 7 Days';
  return 'Older';
}

export function ChatSidebar({
  isOpen,
  onClose,
  user,
  authLoading,
  sessions,
  sessionsLoading,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onClearAllHistory,
  onOpenVoiceMode,
  onOpenWebStudio,
  onOpenSettings,
  onSignIn,
  onSignOut,
}: ChatSidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const groupedSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? sessions.filter((s) => s.title.toLowerCase().includes(q))
      : sessions;

    const buckets: Record<'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older', ChatSession[]> = {
      Today: [],
      Yesterday: [],
      'Previous 7 Days': [],
      Older: [],
    };

    for (const session of filtered) {
      buckets[getDateBucket(session.updatedAt)].push(session);
    }

    return (['Today', 'Yesterday', 'Previous 7 Days', 'Older'] as const)
      .map((label) => ({ label, items: buckets[label] }))
      .filter((group) => group.items.length > 0);
  }, [sessions, searchQuery]);

  return (
    <>
      {isOpen && (
        <div
          onClick={onClose}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/75 md:hidden"
        />
      )}

      <aside
        aria-label="Chat History"
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r border-white/[0.08] bg-[#0a0b10]/96 transition-transform duration-200 ease-out md:static md:z-auto ${
          isOpen ? 'translate-x-0' : '-translate-x-full md:hidden'
        }`}
      >
        {/* Top Header: ULTRON Icon + Sidebar Close */}
        <div className="flex h-14 items-center justify-between px-3">
          <div className="flex items-center gap-2.5 pl-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-700/80 bg-black shadow-[0_0_14px_rgba(220,38,38,0.28)]">
              <span className="flex items-center gap-0.5">
                <span className="h-1 w-1.5 rounded-full bg-red-500" />
                <span className="h-1 w-1.5 rounded-full bg-red-500" />
              </span>
            </span>
            <span className="font-display text-sm font-semibold tracking-wider text-zinc-100">
              ULTRON <span className="text-red-500">AI</span>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            title="Close sidebar"
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4 hidden md:block" />
            <X className="h-4 w-4 md:hidden" />
          </button>
        </div>

        {/* ChatGPT-style Primary Sidebar Actions */}
        <div className="space-y-0.5 px-2 pb-2">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 768) onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.07] cursor-pointer"
          >
            <SquarePen className="h-4 w-4 text-zinc-300" />
            New chat
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.07] cursor-pointer"
          >
            <Search className="h-4 w-4 text-zinc-400" />
            Search chats
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenVoiceMode();
              if (window.innerWidth < 768) onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.07] cursor-pointer"
          >
            <PhoneCall className="h-4 w-4 text-red-400" />
            Voice Call
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenWebStudio();
              if (window.innerWidth < 768) onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.07] cursor-pointer"
          >
            <LayoutTemplate className="h-4 w-4 text-zinc-300" />
            Web Studio
          </button>
        </div>

        {searchOpen && (
          <div className="px-3 pb-2">
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter conversations..."
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-red-500/50 focus:outline-none"
            />
          </div>
        )}

        {/* Grouped Chat History */}
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {!user ? (
            <div className="mx-1 mt-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
              <p className="text-xs font-medium text-zinc-200">Save your chat history</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Sign in with Google to save conversations and access them anytime.
              </p>
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignIn}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                {authLoading ? 'Connecting...' : 'Sign in with Google'}
              </button>
            </div>
          ) : sessionsLoading ? (
            <div className="space-y-2 px-1 py-2">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="h-8 rounded-lg bg-white/[0.06]" />
              ))}
            </div>
          ) : groupedSessions.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <MessageSquare className="mx-auto h-5 w-5 text-zinc-600" />
              <p className="mt-2 text-xs text-zinc-400">
                {searchQuery ? 'No matching chats.' : 'Your chats will appear here.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedSessions.map((group) => (
                <div key={group.label}>
                  <p className="px-2.5 pb-1 text-[11px] font-medium text-zinc-500">
                    {group.label}
                  </p>
                  <ul className="space-y-0.5">
                    {group.items.map((session) => {
                      const isActive = session.id === activeSessionId;
                      return (
                        <li key={session.id} className="group relative">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSession(session.id);
                              if (window.innerWidth < 768) onClose();
                            }}
                            className={`flex w-full items-center rounded-lg px-2.5 py-2 pr-8 text-left text-[13px] transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white/[0.1] text-white font-medium'
                                : 'text-zinc-300 hover:bg-white/[0.05] hover:text-zinc-100'
                            }`}
                          >
                            <span className="truncate">{session.title}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${session.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSession(session.id);
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-zinc-700/70 hover:text-red-400 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="border-t border-white/[0.07] p-2 space-y-1">
          {user && sessions.length > 0 && (
            <div>
              {!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-red-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear all chats
                </button>
              ) : (
                <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-2.5">
                  <p className="text-[11px] text-red-200">Delete all saved chats?</p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllHistory();
                        setConfirmClearAll(false);
                      }}
                      className="flex-1 rounded-md bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500 cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="flex-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 text-zinc-400" />
            Settings
          </button>

          {user && (
            <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 hover:bg-white/[0.05]">
              <div className="flex min-w-0 items-center gap-2.5">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User profile'}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full border border-zinc-700 object-cover shrink-0"
                  />
                ) : (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600/25 text-xs font-semibold text-red-300 shrink-0">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-zinc-200">
                    {user.displayName || 'User'}
                  </p>
                  <p className="truncate text-[10px] text-zinc-500">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 shrink-0 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
