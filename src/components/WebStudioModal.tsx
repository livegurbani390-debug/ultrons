import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  LayoutTemplate,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/firebase.ts';
import type { HostedSite } from '../types/ultron.ts';

interface WebStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const OWNER_KEY_STORAGE = 'ultron_site_owner_key_v1';

function getOrCreateOwnerKey(): string {
  try {
    let key = localStorage.getItem(OWNER_KEY_STORAGE);
    if (!key) {
      key = `owner_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      localStorage.setItem(OWNER_KEY_STORAGE, key);
    }
    return key;
  } catch {
    return 'anonymous';
  }
}

const QUICK_TEMPLATES = [
  {
    label: 'Startup Landing Page',
    mode: 'prompt' as const,
    prompt:
      'Build a sleek dark-mode SaaS startup landing page with hero, interactive pricing toggle, feature cards, testimonials, and contact form.',
    sourceUrl: '',
  },
  {
    label: 'Creator Portfolio',
    mode: 'prompt' as const,
    prompt:
      'Build a modern personal developer & designer portfolio website with project showcase cards, skills grid, and contact modal.',
    sourceUrl: '',
  },
  {
    label: 'Gym & Fitness Studio',
    mode: 'prompt' as const,
    prompt:
      'Build a bold dark-and-crimson fitness & gym website with membership plans, class schedule tabs, and free trial booking form.',
    sourceUrl: '',
  },
];

export function WebStudioModal({ isOpen, onClose }: WebStudioModalProps) {
  const [sites, setSites] = useState<HostedSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);
  const [activeSite, setActiveSite] = useState<HostedSite | null>(null);

  const [buildMode, setBuildMode] = useState<'prompt' | 'url'>('prompt');
  const [promptInput, setPromptInput] = useState('');
  const [sourceUrlInput, setSourceUrlInput] = useState('');
  const [customSlugInput, setCustomSlugInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [refineExisting, setRefineExisting] = useState(false);

  const [viewTab, setViewTab] = useState<'preview' | 'code' | 'domain'>('preview');
  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>('desktop');
  const [codeDraft, setCodeDraft] = useState('');
  const [slugDraft, setSlugDraft] = useState('');
  const [domainDraft, setDomainDraft] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  const ownerKey = getOrCreateOwnerKey();

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const syncDraftsFromSite = useCallback((site: HostedSite | null) => {
    setCodeDraft(site?.htmlContent || '');
    setSlugDraft(site?.slug || '');
    setDomainDraft(site?.customDomain || '');
  }, []);

  const fetchSites = useCallback(async () => {
    setLoadingSites(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`/api/sites?ownerKey=${encodeURIComponent(ownerKey)}`, {
        headers: {
          ...authHeaders,
          'x-owner-key': ownerKey,
        },
      });
      if (!res.ok) throw new Error('Could not load saved websites.');
      const data = (await res.json()) as { sites: HostedSite[] };
      const list = data.sites || [];
      setSites(list);
      setActiveSite((prev) => {
        const matched = prev ? list.find((s) => s.id === prev.id) : list[0];
        const next = matched ?? list[0] ?? null;
        syncDraftsFromSite(next);
        return next;
      });
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Failed to load websites.');
    } finally {
      setLoadingSites(false);
    }
  }, [ownerKey, syncDraftsFromSite]);

  useEffect(() => {
    if (isOpen) {
      setStudioError(null);
      setStudioNotice(null);
      void fetchSites();
    }
  }, [fetchSites, isOpen]);

  if (!isOpen) return null;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleGenerateSite = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isGenerating) return;

    const cleanPrompt = promptInput.trim();
    const cleanUrl = buildMode === 'url' ? sourceUrlInput.trim() : '';

    if (!cleanPrompt && !cleanUrl) {
      setStudioError(
        buildMode === 'url'
          ? 'Please enter a website URL to build from.'
          : 'Describe the website you want to build.',
      );
      return;
    }

    setStudioError(null);
    setStudioNotice(null);
    setIsGenerating(true);

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/sites/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-owner-key': ownerKey,
          ...authHeaders,
        },
        body: JSON.stringify({
          prompt: cleanPrompt,
          sourceUrl: cleanUrl || undefined,
          customSlug: !refineExisting ? customSlugInput.trim() || undefined : undefined,
          siteId: refineExisting && activeSite ? activeSite.id : undefined,
          existingHtml: refineExisting && activeSite ? activeSite.htmlContent : undefined,
          ownerKey,
        }),
      });

      const data = (await res.json()) as { site?: HostedSite; error?: string };
      if (!res.ok || !data.site) {
        throw new Error(data.error || 'Website generation failed.');
      }

      const generated = data.site;
      setSites((prev) => [generated, ...prev.filter((s) => s.id !== generated.id)]);
      setActiveSite(generated);
      syncDraftsFromSite(generated);
      setViewTab('preview');
      setRefineExisting(false);
      setPromptInput('');
      setCustomSlugInput('');
      setStudioNotice(`Published live at /site/${generated.slug}`);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Unable to generate website.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveSiteUpdates = async (updates: {
    htmlContent?: string;
    slug?: string;
    customDomain?: string | null;
  }) => {
    if (!activeSite || savingSettings) return;
    setStudioError(null);
    setStudioNotice(null);
    setSavingSettings(true);

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`/api/sites/${activeSite.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-owner-key': ownerKey,
          ...authHeaders,
        },
        body: JSON.stringify({
          ...updates,
          ownerKey,
        }),
      });

      const data = (await res.json()) as { site?: HostedSite; error?: string };
      if (!res.ok || !data.site) {
        throw new Error(data.error || 'Failed to save changes.');
      }

      const updated = data.site;
      setSites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setActiveSite(updated);
      syncDraftsFromSite(updated);
      setStudioNotice('Website settings saved and live!');
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteSite = async (siteId: number) => {
    setStudioError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`/api/sites/${siteId}?ownerKey=${encodeURIComponent(ownerKey)}`, {
        method: 'DELETE',
        headers: {
          'x-owner-key': ownerKey,
          ...authHeaders,
        },
      });
      if (!res.ok) throw new Error('Failed to delete site.');
      const nextList = sites.filter((s) => s.id !== siteId);
      setSites(nextList);
      if (activeSite?.id === siteId) {
        const nextActive = nextList[0] ?? null;
        setActiveSite(nextActive);
        syncDraftsFromSite(nextActive);
      }
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not delete site.');
    }
  };

  const handleDownloadHtml = () => {
    if (!activeSite) return;
    const blob = new Blob([activeSite.htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'index.html';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const liveSiteUrl = activeSite ? `${window.location.origin}/site/${activeSite.slug}` : '';
  const currentAppHost = window.location.host;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ultron-web-studio-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 backdrop-blur-sm sm:p-4"
    >
      <div className="flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#0b0c10] shadow-2xl">
        {/* Top Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-red-500/40 bg-red-950/40 text-red-400">
              <LayoutTemplate className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="ultron-web-studio-title"
                className="font-display text-base font-semibold text-zinc-100"
              >
                ULTRON Web Studio
              </h2>
              <p className="text-[11px] text-zinc-400">
                Build from prompt or URL, host on our URL, or connect a custom domain
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeSite && (
              <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900/70 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewTab('preview')}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                    viewTab === 'preview'
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('code')}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                    viewTab === 'code' ? 'bg-red-600 text-white' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('domain')}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                    viewTab === 'domain'
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  Domain & GitHub
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Web Studio"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Status / Error Bar */}
        {(studioError || studioNotice) && (
          <div className="shrink-0 border-b border-zinc-800/80 px-4 py-2 text-xs">
            {studioError && (
              <div className="rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-1.5 text-red-200">
                {studioError}
              </div>
            )}
            {studioNotice && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/50 px-3 py-1.5 text-emerald-200">
                {studioNotice}
              </div>
            )}
          </div>
        )}

        {/* Main Split Layout */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Left Column: Builder Form + Saved Sites */}
          <div className="flex w-full shrink-0 flex-col border-b border-zinc-800/80 bg-[#0d0e14] lg:w-[340px] lg:border-b-0 lg:border-r">
            <form onSubmit={handleGenerateSite} className="space-y-3 border-b border-zinc-800/80 p-4">
              {/* Mode Switcher: Prompt vs URL */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setBuildMode('prompt')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors cursor-pointer ${
                    buildMode === 'prompt'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5 text-red-400" />
                  Prompt
                </button>
                <button
                  type="button"
                  onClick={() => setBuildMode('url')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors cursor-pointer ${
                    buildMode === 'url'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5 text-red-400" />
                  From URL
                </button>
              </div>

              {buildMode === 'url' && (
                <div>
                  <label className="block text-[11px] font-medium text-zinc-300">
                    Reference Website URL
                  </label>
                  <input
                    type="url"
                    value={sourceUrlInput}
                    onChange={(e) => setSourceUrlInput(e.target.value)}
                    placeholder="https://example.com"
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-red-500/60 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-zinc-300">
                  {buildMode === 'url'
                    ? 'What should ULTRON build from this URL?'
                    : 'Describe your website'}
                </label>
                <textarea
                  rows={3}
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder={
                    buildMode === 'url'
                      ? 'e.g. Redesign this site with a dark futuristic theme and Hindi/English toggle...'
                      : 'e.g. Build a modern photography portfolio with dark theme, gallery, and booking form...'
                  }
                  className="mt-1 w-full resize-none rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              {!refineExisting && (
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400">
                    Optional URL Path (/site/...)
                  </label>
                  <input
                    type="text"
                    value={customSlugInput}
                    onChange={(e) => setCustomSlugInput(e.target.value)}
                    placeholder="my-awesome-site"
                    className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-red-500/60 focus:outline-none"
                  />
                </div>
              )}

              {activeSite && (
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refineExisting}
                    onChange={(e) => setRefineExisting(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 text-red-600 focus:ring-red-500"
                  />
                  <span>Update &ldquo;{activeSite.title}&rdquo; instead of creating new</span>
                </label>
              )}

              <button
                type="submit"
                disabled={isGenerating}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-60 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Building & Publishing...</span>
                  </>
                ) : (
                  <>
                    {refineExisting ? (
                      <RefreshCw className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>{refineExisting ? 'Update Website' : 'Generate & Publish Site'}</span>
                  </>
                )}
              </button>
            </form>

            {/* Saved Hosted Websites List */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[11px] font-medium text-zinc-400">
                  Your Hosted Websites ({sites.length})
                </span>
              </div>

              {loadingSites ? (
                <div className="flex items-center gap-2 px-2 py-4 text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Loading sites...</span>
                </div>
              ) : sites.length === 0 ? (
                <p className="px-2 py-4 text-xs leading-relaxed text-zinc-500">
                  Generate your first website above to get a live hosted link on our URL.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {sites.map((site) => {
                    const selected = activeSite?.id === site.id;
                    return (
                      <li
                        key={site.id}
                        className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                          selected
                            ? 'border-red-500/50 bg-red-950/25 text-white'
                            : 'border-zinc-800/80 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSite(site);
                            syncDraftsFromSite(site);
                            setRefineExisting(false);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="truncate text-xs font-semibold">{site.title}</p>
                          <p className="truncate text-[11px] text-zinc-400">
                            /site/{site.slug}
                            {site.customDomain ? ` · ${site.customDomain}` : ''}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSite(site.id)}
                          aria-label={`Delete ${site.title}`}
                          className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Right Column: Live Preview / Code / Domain & GitHub */}
          <div className="flex min-h-0 flex-1 flex-col bg-[#08090d]">
            {!activeSite ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                <Globe className="mb-3 h-10 w-10 text-red-400/80" />
                <h3 className="font-display text-lg font-semibold text-zinc-100">
                  Build & Host Websites in Seconds
                </h3>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
                  Create a website from your prompt or any reference URL, publish instantly on our
                  hosted link, attach your custom domain, or download for GitHub Pages.
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        setBuildMode(tpl.mode);
                        setPromptInput(tpl.prompt);
                        setSourceUrlInput(tpl.sourceUrl);
                      }}
                      className="rounded-full border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-red-500/50 hover:text-white cursor-pointer"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* Hosted URL Action Bar */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-[#0d0e14] px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                      {liveSiteUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('liveUrl', liveSiteUrl)}
                      title="Copy hosted URL"
                      className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'liveUrl' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <a
                      href={liveSiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600/20 border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-600/35"
                    >
                      <span>Open Live</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="flex items-center gap-2">
                    {viewTab === 'preview' && (
                      <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
                        <button
                          type="button"
                          onClick={() => setViewportMode('desktop')}
                          title="Desktop view"
                          className={`rounded p-1 cursor-pointer ${
                            viewportMode === 'desktop'
                              ? 'bg-zinc-700 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <Laptop className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewportMode('mobile')}
                          title="Mobile view"
                          className={`rounded p-1 cursor-pointer ${
                            viewportMode === 'mobile'
                              ? 'bg-zinc-700 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleDownloadHtml}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-red-400" />
                      <span>Download HTML</span>
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                {viewTab === 'preview' && (
                  <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#050508] p-3">
                    <iframe
                      title={activeSite.title}
                      srcDoc={activeSite.htmlContent}
                      sandbox="allow-scripts allow-forms allow-popups"
                      className={`h-full rounded-xl border border-zinc-800 bg-white transition-all ${
                        viewportMode === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
                      }`}
                    />
                  </div>
                )}

                {viewTab === 'code' && (
                  <div className="flex min-h-0 flex-1 flex-col p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                        <Code2 className="h-4 w-4 text-red-400" />
                        index.html (Editable)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy('htmlCode', codeDraft)}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                        >
                          {copiedKey === 'htmlCode' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>Copy HTML</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() => void handleSaveSiteUpdates({ htmlContent: codeDraft })}
                          className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60 cursor-pointer"
                        >
                          {savingSettings ? 'Saving...' : 'Save & Publish Code'}
                        </button>
                      </div>
                    </div>
                    <textarea
                      value={codeDraft}
                      onChange={(e) => setCodeDraft(e.target.value)}
                      spellCheck={false}
                      className="min-h-0 flex-1 resize-none rounded-xl border border-zinc-800 bg-[#050609] p-3 font-mono text-xs leading-relaxed text-zinc-200 focus:border-red-500/60 focus:outline-none"
                    />
                  </div>
                )}

                {viewTab === 'domain' && (
                  <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                    {/* Hosted Slug */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
                      <h3 className="text-sm font-semibold text-zinc-100">
                        1. Hosted Link on Our URL
                      </h3>
                      <p className="mt-1 text-xs text-zinc-400">
                        Your website is immediately hosted on our server at this path:
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <div className="flex flex-1 min-w-[220px] items-center rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                          <span className="text-zinc-500 shrink-0">
                            {window.location.origin}/site/
                          </span>
                          <input
                            type="text"
                            value={slugDraft}
                            onChange={(e) => setSlugDraft(e.target.value)}
                            className="min-w-0 flex-1 bg-transparent font-mono text-zinc-100 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() => void handleSaveSiteUpdates({ slug: slugDraft })}
                          className="rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-60 cursor-pointer"
                        >
                          Save URL
                        </button>
                      </div>
                    </div>

                    {/* Custom Domain */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
                      <h3 className="text-sm font-semibold text-zinc-100">
                        2. Connect Your Custom Domain
                      </h3>
                      <p className="mt-1 text-xs text-zinc-400">
                        Link your own domain name (like <code className="text-zinc-200">www.yourdomain.com</code>)
                        to this website.
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={domainDraft}
                          onChange={(e) => setDomainDraft(e.target.value)}
                          placeholder="www.yourdomain.com"
                          className="flex-1 min-w-[220px] rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-red-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() =>
                            void handleSaveSiteUpdates({
                              customDomain: domainDraft.trim() || null,
                            })
                          }
                          className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60 cursor-pointer"
                        >
                          Connect Domain
                        </button>
                        {activeSite.customDomain && (
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() => {
                              setDomainDraft('');
                              void handleSaveSiteUpdates({ customDomain: null });
                            }}
                            className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                          >
                            Disconnect
                          </button>
                        )}
                      </div>

                      <div className="mt-4 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3 text-xs text-zinc-300 space-y-1.5">
                        <p className="font-semibold text-zinc-200">DNS Setup Instructions:</p>
                        <p className="text-zinc-400">
                          In your domain registrar (GoDaddy, Namecheap, Cloudflare):
                        </p>
                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-black/50 p-2 font-mono text-[11px]">
                          <span>Type: CNAME</span>
                          <span>Host: www</span>
                          <span className="truncate">Target: {currentAppHost}</span>
                        </div>
                        <p className="text-[11px] text-zinc-400">
                          Note: Custom domain SSL/routing requires pointing DNS and mapping the
                          domain in your Cloud Run / Cloudflare host settings.
                        </p>
                      </div>
                    </div>

                    {/* GitHub Pages Deployment */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
                      <h3 className="text-sm font-semibold text-zinc-100">
                        3. Deploy to GitHub Pages
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                        Download your standalone <code className="text-zinc-200">index.html</code>{' '}
                        file and push it to any GitHub repository to host free on GitHub Pages.
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleDownloadHtml}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download index.html for GitHub</span>
                        </button>
                      </div>
                      <pre className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-black/60 p-3 font-mono text-[11px] text-zinc-300">
{`git init && git add index.html
git commit -m "Deploy site from ULTRON Web Studio"
git branch -M main && git push -u origin main`}
                      </pre>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
