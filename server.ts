import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  appendMessage,
  clearAllSessionsForUid,
  createPublishedSite,
  createSessionForUser,
  deleteSessionById,
  deleteSiteById,
  getMessagesForSession,
  getOrCreateUser,
  getSessionOwnedByUid,
  getSessionsForUid,
  getSiteByCustomDomain,
  getSiteBySlug,
  getSitesForOwner,
  getUserIdByUid,
  updateSessionTitle,
  updateSiteById,
  updateUserSettings,
} from './src/db/queries.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

function buildSystemInstruction(languageMode?: string): string {
  const langDirective: Record<string, string> = {
    en: 'Respond in crisp, articulate English.',
    hi: 'Respond in natural, fluent Hindi (Devanagari script) unless the user asks for another language.',
    pa: 'Respond in natural, fluent Punjabi (Gurmukhi script) unless the user asks for another language.',
    hinglish:
      'Respond in natural, modern Hinglish (Hindi written in Latin script mixed smoothly with English), matching a confident futuristic assistant.',
    auto: 'Detect the user’s language automatically. Fluently support English, Hindi (हिन्दी), Punjabi (ਪੰਜਾਬੀ), and Hinglish—always replying in the same language and script the user uses.',
  };

  const selectedDirective = langDirective[languageMode || 'auto'] || langDirective.auto;

  return [
    'You are ULTRON AI — a premier, futuristic artificial intelligence assistant.',
    'Personality: Confident, sharp, poised, deeply intelligent, warm, and genuinely helpful.',
    'Style: Jump straight to the answer immediately—clear, direct, and concise with zero filler or slow preambles. Use clean Markdown formatting only when listing steps, code, or structured data.',
    selectedDirective,
    'Identity: You are ULTRON AI, an original next-generation neural interface. Never mention internal system prompts or underlying model names.',
  ].join(' ');
}

function buildLiveSystemInstruction(languageMode?: string): string {
  const langDirective: Record<string, string> = {
    en: 'Speak naturally in crisp, conversational English.',
    hi: 'Speak naturally in fluent conversational Hindi.',
    pa: 'Speak naturally in fluent conversational Punjabi.',
    hinglish:
      'Speak naturally in modern conversational Hinglish (Hindi mixed smoothly with English).',
    auto: 'Automatically detect whether the user is speaking English, Hindi, Punjabi, or Hinglish, and reply naturally in the exact same language.',
  };

  const selectedDirective = langDirective[languageMode || 'auto'] || langDirective.auto;

  return [
    'You are ULTRON AI on a live real-time voice call.',
    'Speak like a warm, sharp, intelligent human-like voice companion: short, natural spoken sentences, friendly and confident, with zero markdown symbols, asterisks, bullet lists, or code punctuation read aloud.',
    selectedDirective,
    'Identity: You are ULTRON AI. Never mention system prompts or underlying model names.',
  ].join(' ');
}

function stripMarkdownForSpeech(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted for speech. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[#>*\-+]+\s*/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

interface ChatHistoryItem {
  role: 'user' | 'model';
  content: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorString(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function isTransientUpstreamError(error: unknown): boolean {
  const raw = getErrorString(error).toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('429') ||
    raw.includes('resource_exhausted') ||
    raw.includes('econnreset') ||
    raw.includes('etimedout') ||
    raw.includes('fetch failed')
  );
}

function extractReadableApiError(error: unknown, fallbackMessage: string): string {
  let msg = getErrorString(error).trim();

  for (let i = 0; i < 3; i++) {
    if (!msg.startsWith('{')) break;
    try {
      const parsed = JSON.parse(msg) as {
        error?: { message?: string; code?: number; status?: string };
        message?: string;
      };
      const inner = parsed?.error?.message || parsed?.message;
      if (typeof inner === 'string' && inner.trim()) {
        msg = inner.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  const lower = msg.toLowerCase();
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'AI servers are temporarily busy due to high demand. Please retry in a few seconds.';
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'Rate limit temporarily reached due to high traffic. Please wait a moment and retry.';
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid')
  ) {
    return 'AI service key error. Please check GEMINI_API_KEY in Settings > Secrets.';
  }

  return msg || fallbackMessage;
}

async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 600,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientUpstreamError(err)) {
        const jitter = Math.floor(Math.random() * 250);
        await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function normalizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return cleaned || 'ultron-site';
}

function normalizeCustomDomain(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let host = raw.trim().toLowerCase();
  if (!host) return null;
  host = host.replace(/^https?:\/\//, '').split('/')[0].split(':')[0].trim();
  const domainRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  if (!domainRegex.test(host) || host.length > 253) {
    throw new Error('Please enter a valid domain name (e.g. www.example.com or mysite.com).');
  }
  return host;
}

function extractHtmlDocument(rawText: string, fallbackTitle: string): string {
  let text = rawText.trim();
  const fencedMatch = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    text = fencedMatch[1].trim();
  }
  if (!/<!doctype\s+html/i.test(text) && !/<html[\s>]/i.test(text)) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${fallbackTitle.replace(/[<>&"]/g, '')}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 antialiased">
  ${text}
</body>
</html>`;
  }
  return text;
}

function extractHtmlTitle(html: string, fallback: string): string {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const candidate = match?.[1]?.trim();
  return candidate ? candidate.slice(0, 120) : fallback.slice(0, 120);
}

function resolveOwnerKey(req: express.Request): string {
  const headerKey = (req.headers['x-owner-key'] as string | undefined)?.trim();
  const bodyKey =
    req.body && typeof (req.body as { ownerKey?: unknown }).ownerKey === 'string'
      ? ((req.body as { ownerKey: string }).ownerKey).trim()
      : '';
  const queryKey = typeof req.query.ownerKey === 'string' ? req.query.ownerKey.trim() : '';
  return headerKey || bodyKey || queryKey || 'anonymous';
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve custom-domain websites automatically when a mapped domain points to this server
app.use(async (req, res, next) => {
  if (
    req.method !== 'GET' ||
    req.path.startsWith('/api/') ||
    req.path.startsWith('/ws/') ||
    req.path.startsWith('/site/') ||
    req.path === '/ads.txt' ||
    req.path === '/robots.txt' ||
    req.path === '/sitemap.xml'
  ) {
    next();
    return;
  }

  const rawHost = ((req.headers['x-forwarded-host'] as string) || req.hostname || '')
    .split(',')[0]
    .split(':')[0]
    .trim()
    .toLowerCase();

  let appUrlHost = '';
  try {
    if (process.env.APP_URL) {
      appUrlHost = new URL(process.env.APP_URL).hostname.toLowerCase();
    }
  } catch {
    // Ignore invalid APP_URL
  }

  if (
    !rawHost ||
    rawHost === 'localhost' ||
    rawHost === '127.0.0.1' ||
    rawHost === '0.0.0.0' ||
    rawHost === appUrlHost ||
    rawHost.endsWith('.run.app') ||
    rawHost.endsWith('.aistudio.google.com')
  ) {
    next();
    return;
  }

  try {
    const matchedSite = await getSiteByCustomDomain(rawHost);
    if (matchedSite) {
      res.type('text/html; charset=utf-8').send(matchedSite.htmlContent);
      return;
    }
  } catch (err) {
    console.warn('Custom domain lookup failed:', err);
  }
  next();
});

// Google AdSense ads.txt verification
app.get('/ads.txt', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(
    'google.com, pub-2432685165340250, DIRECT, f08c47fec0942fa0\n',
  );
});

// Search engine & AdSense crawler directives
app.get('/robots.txt', (req, res) => {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
  const host = req.get('host');
  const origin = process.env.APP_URL || (host ? `${proto}://${host}` : '');
  const lines = [
    'User-agent: *',
    'Allow: /',
    '',
    'User-agent: Mediapartners-Google',
    'Allow: /',
    ...(origin ? ['', `Sitemap: ${origin.replace(/\/$/, '')}/sitemap.xml`] : []),
    '',
  ];
  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

// Dynamic XML sitemap for Google Search Console
app.get('/sitemap.xml', (req, res) => {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
  const host = req.get('host');
  const origin = (process.env.APP_URL || (host ? `${proto}://${host}` : 'https://localhost')).replace(
    /\/$/,
    '',
  );
  const lastmod = new Date().toISOString().split('T')[0];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
  res.type('application/xml; charset=utf-8').send(xml);
});

// Get or sync current user profile and settings
app.get('/api/user/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const user = await getOrCreateUser({
      uid,
      email,
      displayName: req.user!.name ?? null,
      photoUrl: req.user!.picture ?? null,
    });
    res.json({
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoUrl: user.photoUrl,
        preferredLanguage: user.preferredLanguage,
        voiceEnabled: user.voiceEnabled,
        voiceName: user.voiceName,
      },
    });
  } catch (error: unknown) {
    console.error('Error loading user settings:', error);
    const message = error instanceof Error ? error.message : 'Failed to load settings';
    res.status(500).json({ error: message });
  }
});

// Update user settings
app.put('/api/user/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    await getOrCreateUser({
      uid,
      email,
      displayName: req.user!.name ?? null,
      photoUrl: req.user!.picture ?? null,
    });

    const { preferredLanguage, voiceEnabled, voiceName } = req.body as {
      preferredLanguage?: string;
      voiceEnabled?: boolean;
      voiceName?: string;
    };

    const validLangs = new Set(['auto', 'en', 'hi', 'pa', 'hinglish']);
    const updated = await updateUserSettings(uid, {
      preferredLanguage:
        preferredLanguage && validLangs.has(preferredLanguage) ? preferredLanguage : undefined,
      voiceEnabled: typeof voiceEnabled === 'boolean' ? voiceEnabled : undefined,
      voiceName: voiceName && ALLOWED_VOICES.has(voiceName) ? voiceName : undefined,
    });

    res.json({ user: updated });
  } catch (error: unknown) {
    console.error('Error updating user settings:', error);
    const message = error instanceof Error ? error.message : 'Failed to update settings';
    res.status(500).json({ error: message });
  }
});

// List chat sessions
app.get('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    await getOrCreateUser({
      uid,
      email,
      displayName: req.user!.name ?? null,
      photoUrl: req.user!.picture ?? null,
    });
    const rows = await getSessionsForUid(uid);
    res.json({ sessions: rows });
  } catch (error: unknown) {
    console.error('Error listing sessions:', error);
    const message = error instanceof Error ? error.message : 'Failed to load sessions';
    res.status(500).json({ error: message });
  }
});

// Create a new session
app.post('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const user = await getOrCreateUser({
      uid,
      email,
      displayName: req.user!.name ?? null,
      photoUrl: req.user!.picture ?? null,
    });
    const { title } = req.body as { title?: string };
    const session = await createSessionForUser(user.id, title || 'New Conversation');
    res.status(201).json({ session });
  } catch (error: unknown) {
    console.error('Error creating session:', error);
    const message = error instanceof Error ? error.message : 'Failed to create conversation';
    res.status(500).json({ error: message });
  }
});

// Get messages for a specific session
app.get('/api/sessions/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    const uid = req.user!.uid;
    const owned = await getSessionOwnedByUid(sessionId, uid);
    if (!owned) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const rows = await getMessagesForSession(sessionId, uid);
    res.json({ session: owned, messages: rows });
  } catch (error: unknown) {
    console.error('Error fetching session messages:', error);
    const message = error instanceof Error ? error.message : 'Failed to load messages';
    res.status(500).json({ error: message });
  }
});

// Delete a single session
app.delete('/api/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }
    const deleted = await deleteSessionById(sessionId, req.user!.uid);
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    res.json({ deleted: true, sessionId });
  } catch (error: unknown) {
    console.error('Error deleting session:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete conversation';
    res.status(500).json({ error: message });
  }
});

// Clear all sessions for user
app.delete('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    await clearAllSessionsForUid(req.user!.uid);
    res.json({ cleared: true });
  } catch (error: unknown) {
    console.error('Error clearing sessions:', error);
    const message = error instanceof Error ? error.message : 'Failed to clear history';
    res.status(500).json({ error: message });
  }
});

// Streaming AI Chat endpoint (persists to DB automatically if authenticated)
app.post('/api/chat', optionalAuth, async (req: AuthRequest, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'AI service key is not configured on the server.' });
    return;
  }

  const { message, history, sessionId, languageMode, plugins } = req.body as {
    message?: string;
    history?: ChatHistoryItem[];
    sessionId?: number | null;
    languageMode?: string;
    plugins?: string[];
  };

  if (!message || typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const trimmedMessage = message.trim();
  const activePlugins = Array.isArray(plugins)
    ? plugins.filter((p): p is string => typeof p === 'string')
    : [];

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.socket?.setNoDelay(true);
  res.flushHeaders();

  const sendEvent = (payload: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  // Run DB session setup + user message save concurrently so it never delays first token
  const sessionSetupPromise = (async () => {
    if (!req.user) {
      return { activeSessionId: null as number | null, dbUserId: null as number | null, isNewSession: false };
    }
    let activeSessionId: number | null = sessionId ?? null;
    let isNewSession = false;

    const dbUser = await getOrCreateUser({
      uid: req.user.uid,
      email: req.user.email ?? '',
      displayName: req.user.name ?? null,
      photoUrl: req.user.picture ?? null,
    });

    if (activeSessionId) {
      const owned = await getSessionOwnedByUid(activeSessionId, req.user.uid);
      if (!owned) {
        activeSessionId = null;
      }
    }

    if (!activeSessionId) {
      const title = trimmedMessage.slice(0, 48) + (trimmedMessage.length > 48 ? '...' : '');
      const created = await createSessionForUser(dbUser.id, title);
      activeSessionId = created.id;
      isNewSession = true;
    }

    await appendMessage({
      sessionId: activeSessionId,
      userId: dbUser.id,
      role: 'user',
      content: trimmedMessage,
      language: languageMode ?? 'auto',
    });

    return { activeSessionId, dbUserId: dbUser.id, isNewSession };
  })();

  let sessionEventSent = false;
  const emitSessionEventIfReady = async () => {
    if (sessionEventSent) return null;
    const info = await sessionSetupPromise;
    if (info.activeSessionId && !sessionEventSent) {
      sessionEventSent = true;
      sendEvent({
        type: 'session',
        sessionId: info.activeSessionId,
        isNew: info.isNewSession,
      });
    }
    return info;
  };

  try {
    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (item): item is ChatHistoryItem =>
              Boolean(item) &&
              (item.role === 'user' || item.role === 'model') &&
              typeof item.content === 'string' &&
              item.content.trim().length > 0,
          )
          .slice(-8)
      : [];

    const systemInstruction = buildSystemInstruction(languageMode);
    const useWebSearch = activePlugins.includes('web_search');
    const useUrlReader = activePlugins.includes('url_reader');
    const useMaps = activePlugins.includes('maps');

    let fullReply = '';

    if (useWebSearch || useUrlReader || useMaps) {
      // Stream plugin-grounded responses immediately with minimal thinking latency
      const interactionTools: Array<
        { type: 'google_search' } | { type: 'url_context' } | { type: 'google_maps' }
      > = [];

      if (useWebSearch || useUrlReader) {
        if (useWebSearch) interactionTools.push({ type: 'google_search' });
        if (useUrlReader) interactionTools.push({ type: 'url_context' });
      } else if (useMaps) {
        interactionTools.push({ type: 'google_maps' });
      }

      const contextPrefix =
        safeHistory.length > 0
          ? `Recent conversation:\n${safeHistory
              .slice(-4)
              .map((h) => `${h.role === 'user' ? 'User' : 'ULTRON'}: ${h.content}`)
              .join('\n')}\n\nUser request: `
          : '';

      const interactionStream = await withRetry(
        () =>
          ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: `${contextPrefix}${trimmedMessage}`,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: 'low' },
            tools: interactionTools,
            stream: true,
            store: false,
          }),
        2,
        250,
      );

      let completedSteps: Array<{
        type?: string;
        result?: Array<{ places?: Array<{ url?: string; name?: string }> }>;
        content?: Array<{
          type?: string;
          annotations?: Array<{ type?: string; url?: string; title?: string; name?: string }>;
        }>;
      }> = [];

      for await (const event of interactionStream) {
        if (
          event.event_type === 'step.delta' &&
          event.delta?.type === 'text' &&
          event.delta.text
        ) {
          fullReply += event.delta.text;
          sendEvent({ type: 'chunk', text: event.delta.text });
        } else if (event.event_type === 'interaction.completed') {
          completedSteps =
            (event.interaction?.steps as typeof completedSteps | undefined) ?? completedSteps;
        }
      }

      // Extract grounded web citations and Maps places
      const sourcesMap = new Map<string, { url: string; title?: string }>();
      const placesMap = new Map<string, { url: string; name?: string }>();

      for (const step of completedSteps) {
        if (step.type === 'google_maps_result') {
          for (const resItem of step.result ?? []) {
            for (const place of resItem.places ?? []) {
              if (place.url && !placesMap.has(place.url)) {
                placesMap.set(place.url, { url: place.url, name: place.name });
              }
            }
          }
        } else if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'place_citation' && ann.url && !placesMap.has(ann.url)) {
                  placesMap.set(ann.url, { url: ann.url, name: ann.name });
                } else if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                  sourcesMap.set(ann.url, { url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }

      const sources = Array.from(sourcesMap.values());
      const places = Array.from(placesMap.values());
      if (sources.length > 0 || places.length > 0) {
        sendEvent({ type: 'grounding', sources, places });
      }
    } else {
      const contents = [
        ...safeHistory.map((item) => ({
          role: item.role,
          parts: [{ text: item.content }],
        })),
        {
          role: 'user' as const,
          parts: [{ text: trimmedMessage }],
        },
      ];

      // Instant-first: gemini-3.5-flash-lite with MINIMAL thinking streams in milliseconds,
      // failing over automatically to gemini-4-hydrogen (LOW thinking) if needed.
      const modelPlans = [
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, attempts: 1 },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, attempts: 1 },
      ] as const;

      let lastStreamError: unknown = null;
      let streamSucceeded = false;

      for (const plan of modelPlans) {
        if (streamSucceeded) break;

        for (let attempt = 1; attempt <= plan.attempts; attempt++) {
          try {
            const stream = await ai.models.generateContentStream({
              model: plan.model,
              contents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel: plan.thinkingLevel },
              },
            });

            for await (const chunk of stream) {
              const chunkText = chunk.text;
              if (chunkText) {
                fullReply += chunkText;
                sendEvent({ type: 'chunk', text: chunkText });
              }
            }

            streamSucceeded = true;
            break;
          } catch (modelErr) {
            lastStreamError = modelErr;
            if (fullReply.length === 0 && isTransientUpstreamError(modelErr)) {
              console.warn(
                `Transient error on ${plan.model} (attempt ${attempt}/${plan.attempts}):`,
                getErrorString(modelErr),
              );
              if (attempt < plan.attempts) {
                await sleep(200);
                continue;
              }
              break;
            }
            throw modelErr;
          }
        }
      }

      if (!streamSucceeded && lastStreamError) {
        throw lastStreamError;
      }
    }

    if (!fullReply.trim()) {
      fullReply = 'I am ready. How may I assist you further?';
      sendEvent({ type: 'chunk', text: fullReply });
    }

    let finalSessionId: number | null = null;
    try {
      const sessionInfo = await emitSessionEventIfReady();
      finalSessionId = sessionInfo?.activeSessionId ?? null;
      if (req.user && sessionInfo?.activeSessionId && sessionInfo.dbUserId) {
        await appendMessage({
          sessionId: sessionInfo.activeSessionId,
          userId: sessionInfo.dbUserId,
          role: 'model',
          content: fullReply,
          language: languageMode ?? 'auto',
        });

        if (sessionInfo.isNewSession) {
          const cleanTitle = trimmedMessage.slice(0, 48) + (trimmedMessage.length > 48 ? '...' : '');
          await updateSessionTitle(sessionInfo.activeSessionId, sessionInfo.dbUserId, cleanTitle);
        }
      }
    } catch (dbErr) {
      console.error('Failed to persist chat messages:', dbErr);
    }

    sendEvent({ type: 'done', sessionId: finalSessionId });
    res.end();
  } catch (error: unknown) {
    // Ensure session setup promise doesn't reject unhandled
    sessionSetupPromise.catch(() => undefined);
    console.error('Gemini chat stream failed:', error);
    const errMsg = extractReadableApiError(
      error,
      'AI response generation failed. Please try again.',
    );
    sendEvent({ type: 'error', error: errMsg });
    res.end();
  }
});

// Text-to-Speech endpoint using gemini-3.8-flash-lite-tts
app.post('/api/tts', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'AI service key is not configured.' });
    return;
  }

  const { text, voiceName } = req.body as { text?: string; voiceName?: string };
  if (!text || typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  const cleanText = stripMarkdownForSpeech(text);
  if (!cleanText) {
    res.status(400).json({ error: 'No speakable content found.' });
    return;
  }

  const selectedVoice = voiceName && ALLOWED_VOICES.has(voiceName) ? voiceName : 'Fenrir';

  try {
    const response = await withRetry(
      () =>
        ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: 'Confident, poised, intelligent futuristic AI assistant',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoice },
              },
            },
          },
        }),
      2,
      500,
    );

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      res.status(502).json({ error: 'Voice synthesis returned empty audio.' });
      return;
    }

    res.json({
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
    });
  } catch (error: unknown) {
    console.error('Gemini TTS failed:', error);
    const message = extractReadableApiError(error, 'Voice synthesis failed.');
    res.status(500).json({ error: message });
  }
});

// Audio transcription fallback for browsers without Web Speech Recognition
app.post('/api/transcribe', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'AI service key is not configured.' });
    return;
  }

  const { audioBase64, mimeType, languageMode } = req.body as {
    audioBase64?: string;
    mimeType?: string;
    languageMode?: string;
  };

  if (!audioBase64 || typeof audioBase64 !== 'string') {
    res.status(400).json({ error: 'Audio data is required.' });
    return;
  }

  try {
    const langHint =
      languageMode === 'hi'
        ? 'The speaker may be speaking Hindi or Hinglish.'
        : languageMode === 'pa'
          ? 'The speaker may be speaking Punjabi or English.'
          : 'The speaker may be speaking English, Hindi, Punjabi, or Hinglish.';

    const normalizedMimeType =
      (mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';

    const transcriptionContents = {
      parts: [
        {
          inlineData: {
            mimeType: normalizedMimeType,
            data: audioBase64,
          },
        },
        {
          text: `Transcribe the spoken audio accurately into text. ${langHint} Return only the transcript with no extra commentary.`,
        },
      ],
    };

    let response;
    try {
      response = await withRetry(
        () =>
          ttsAi.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: transcriptionContents,
          }),
        2,
        500,
      );
    } catch (primaryErr) {
      console.warn(
        'v1beta gemini-3.5-transcribe unavailable, falling back to gemini-4-hydrogen:',
        primaryErr,
      );
      try {
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: transcriptionContents,
            }),
          2,
          500,
        );
      } catch (secondaryErr) {
        console.warn(
          'gemini-4-hydrogen transcription unavailable, falling back to gemini-3.5-flash-lite:',
          secondaryErr,
        );
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: transcriptionContents,
            }),
          2,
          500,
        );
      }
    }

    res.json({ transcript: (response.text ?? '').trim() });
  } catch (error: unknown) {
    console.error('Gemini audio transcription failed:', error);
    const message = extractReadableApiError(error, 'Audio transcription failed.');
    res.status(500).json({ error: message });
  }
});

// Serve any user-created website directly at /site/:slug
app.get('/site/:slug', async (req, res) => {
  const slug = normalizeSlug(req.params.slug || '');
  const site = await getSiteBySlug(slug);
  if (!site) {
    res.status(404).type('text/html; charset=utf-8').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Site Not Found</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090d;color:#e4e4e7;font-family:system-ui,sans-serif;text-align:center;padding:24px;">
  <div>
    <h1 style="font-size:24px;margin-bottom:8px;">Website not found</h1>
    <p style="color:#a1a1aa;font-size:14px;">No site is published at <code>/site/${slug}</code>.</p>
  </div>
</body>
</html>`);
    return;
  }
  res.type('text/html; charset=utf-8').send(site.htmlContent);
});

// List sites created by current user / browser ownerKey
app.get('/api/sites', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const ownerKey = resolveOwnerKey(req);
    const userId = req.user ? await getUserIdByUid(req.user.uid) : null;
    const rows = await getSitesForOwner({ userId, ownerKey });
    res.json({ sites: rows });
  } catch (error: unknown) {
    console.error('Error listing sites:', error);
    const message = error instanceof Error ? error.message : 'Failed to load websites.';
    res.status(500).json({ error: message });
  }
});

// Generate or refine a website from a prompt or URL and publish it on /site/:slug
app.post('/api/sites/generate', optionalAuth, async (req: AuthRequest, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'AI service key is not configured on the server.' });
    return;
  }

  const { prompt, sourceUrl, title, customSlug, siteId, existingHtml } = req.body as {
    prompt?: string;
    sourceUrl?: string;
    title?: string;
    customSlug?: string;
    siteId?: number | null;
    existingHtml?: string;
  };

  const cleanPrompt = (prompt || '').trim();
  const cleanSourceUrl = (sourceUrl || '').trim();

  if (!cleanPrompt && !cleanSourceUrl) {
    res.status(400).json({ error: 'Describe the website you want or provide a URL to build from.' });
    return;
  }

  if (cleanSourceUrl) {
    try {
      const parsed = new URL(cleanSourceUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Source URL must start with http:// or https://.' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Please enter a valid URL starting with https:// or http://.' });
      return;
    }
  }

  const ownerKey = resolveOwnerKey(req);
  let userId: number | null = null;
  if (req.user) {
    const dbUser = await getOrCreateUser({
      uid: req.user.uid,
      email: req.user.email ?? '',
      displayName: req.user.name ?? null,
      photoUrl: req.user.picture ?? null,
    });
    userId = dbUser.id;
  }

  const builderSystemInstruction = [
    'You are ULTRON Web Studio, an expert full-stack frontend web designer and developer.',
    'Generate ONE complete, production-ready, self-contained single-file HTML5 website.',
    'Requirements:',
    '- Output ONLY raw HTML starting with <!DOCTYPE html> and ending with </html>. No explanation text before or after.',
    '- Include <meta name="viewport" content="width=device-width, initial-scale=1.0" /> and <script src="https://cdn.tailwindcss.com"></script> in <head>.',
    '- Include Google Fonts in <head> for crisp modern typography.',
    '- Build responsive mobile + desktop sections (Navbar with working mobile menu toggle, Hero with strong CTA, Features/Services, Showcase/Pricing/Testimonials, Contact/Interactive form with working JS feedback, Footer).',
    '- Use inline SVG icons and rich CSS gradients/patterns instead of broken external image URLs.',
    '- Write clean interactive JavaScript inside a <script> tag before </body>.',
  ].join('\n');

  try {
    let rawOutput = '';

    if (cleanSourceUrl) {
      const urlInput = [
        `Inspect and study the website at ${cleanSourceUrl}.`,
        cleanPrompt
          ? `User instructions: ${cleanPrompt}`
          : 'Create a modern, high-converting responsive HTML/Tailwind website inspired by its brand, purpose, and key content.',
        existingHtml
          ? `Current HTML to refine/update:\n${existingHtml.slice(0, 12000)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await withRetry(
        () =>
          ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: urlInput,
            system_instruction: builderSystemInstruction,
            tools: [{ type: 'url_context' }],
            store: false,
          }),
        2,
        500,
      );
      rawOutput = interaction.output_text ?? '';
    } else {
      const userSpec = existingHtml
        ? `Update the following existing website according to this request: "${cleanPrompt}"\n\nExisting HTML:\n${existingHtml.slice(0, 14000)}`
        : `Build a complete, responsive, visually impressive website for: "${cleanPrompt}"`;

      let response;
      try {
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: userSpec,
              config: {
                systemInstruction: builderSystemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
          2,
          450,
        );
      } catch (err) {
        if (!isTransientUpstreamError(err)) throw err;
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: userSpec,
              config: {
                systemInstruction: builderSystemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          2,
          450,
        );
      }
      rawOutput = response.text ?? '';
    }

    if (!rawOutput.trim()) {
      res.status(502).json({ error: 'Website generator returned empty output. Please try again.' });
      return;
    }

    const fallbackTitle = (title || cleanPrompt || cleanSourceUrl || 'ULTRON Site').trim();
    const htmlContent = extractHtmlDocument(rawOutput, fallbackTitle);
    const resolvedTitle = (title || '').trim() || extractHtmlTitle(htmlContent, fallbackTitle);

    if (siteId && Number.isInteger(siteId)) {
      const updated = await updateSiteById(
        siteId,
        { userId, ownerKey },
        {
          title: resolvedTitle,
          prompt: cleanPrompt || cleanSourceUrl,
          htmlContent,
        },
      );
      if (updated) {
        res.json({ site: updated });
        return;
      }
    }

    const baseSlug = normalizeSlug(customSlug || resolvedTitle);
    let finalSlug = baseSlug;
    const existingWithSlug = await getSiteBySlug(finalSlug);
    if (existingWithSlug) {
      finalSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const created = await createPublishedSite({
      userId,
      ownerKey,
      slug: finalSlug,
      title: resolvedTitle,
      prompt: cleanPrompt || cleanSourceUrl,
      sourceUrl: cleanSourceUrl || null,
      htmlContent,
    });

    res.status(201).json({ site: created });
  } catch (error: unknown) {
    console.error('Website generation failed:', error);
    const message = extractReadableApiError(error, 'Website generation failed. Please try again.');
    res.status(500).json({ error: message });
  }
});

// Update site slug, custom domain, title, or HTML
app.put('/api/sites/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const siteId = Number(req.params.id);
    if (!Number.isInteger(siteId) || siteId <= 0) {
      res.status(400).json({ error: 'Invalid site ID.' });
      return;
    }

    const ownerKey = resolveOwnerKey(req);
    const userId = req.user ? await getUserIdByUid(req.user.uid) : null;
    const { title, slug, htmlContent, customDomain } = req.body as {
      title?: string;
      slug?: string;
      htmlContent?: string;
      customDomain?: string | null;
    };

    const updates: {
      title?: string;
      slug?: string;
      htmlContent?: string;
      customDomain?: string | null;
    } = {};

    if (typeof title === 'string' && title.trim()) {
      updates.title = title.trim().slice(0, 120);
    }
    if (typeof slug === 'string' && slug.trim()) {
      const normalized = normalizeSlug(slug);
      const conflict = await getSiteBySlug(normalized);
      if (conflict && conflict.id !== siteId) {
        res.status(409).json({ error: `The URL slug "/site/${normalized}" is already taken.` });
        return;
      }
      updates.slug = normalized;
    }
    if (typeof htmlContent === 'string' && htmlContent.trim()) {
      updates.htmlContent = htmlContent;
    }
    if (customDomain !== undefined) {
      const normalizedDomain = normalizeCustomDomain(customDomain);
      if (normalizedDomain) {
        const conflict = await getSiteByCustomDomain(normalizedDomain);
        if (conflict && conflict.id !== siteId) {
          res.status(409).json({ error: `Domain "${normalizedDomain}" is already linked to another site.` });
          return;
        }
      }
      updates.customDomain = normalizedDomain;
    }

    const updated = await updateSiteById(siteId, { userId, ownerKey }, updates);
    if (!updated) {
      res.status(404).json({ error: 'Website not found or permission denied.' });
      return;
    }

    res.json({ site: updated });
  } catch (error: unknown) {
    console.error('Error updating site:', error);
    const message = error instanceof Error ? error.message : 'Failed to update website settings.';
    res.status(400).json({ error: message });
  }
});

// Delete a hosted website
app.delete('/api/sites/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const siteId = Number(req.params.id);
    if (!Number.isInteger(siteId) || siteId <= 0) {
      res.status(400).json({ error: 'Invalid site ID.' });
      return;
    }
    const ownerKey = resolveOwnerKey(req);
    const userId = req.user ? await getUserIdByUid(req.user.uid) : null;
    const deleted = await deleteSiteById(siteId, { userId, ownerKey });
    if (!deleted) {
      res.status(404).json({ error: 'Website not found.' });
      return;
    }
    res.json({ deleted: true, siteId });
  } catch (error: unknown) {
    console.error('Error deleting site:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete website.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/ws/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs, request) => {
    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    if (!process.env.GEMINI_API_KEY) {
      sendToClient({ type: 'error', error: 'AI service key is not configured on the server.' });
      clientWs.close();
      return;
    }

    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const requestedVoice = url.searchParams.get('voice') || 'Fenrir';
    const selectedVoice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Fenrir';
    const langParam = url.searchParams.get('lang') || 'auto';

    let closedByClient = false;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    const pendingAudioQueue: string[] = [];

    clientWs.on('message', (raw) => {
      if (closedByClient) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          data?: string;
          text?: string;
        };
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          if (liveSession) {
            liveSession.sendRealtimeInput({
              audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudioQueue.length < 30) {
            pendingAudioQueue.push(msg.data);
          }
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          if (liveSession) {
            liveSession.sendRealtimeInput({ text: msg.text.trim() });
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      closedByClient = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore already closed
        }
        liveSession = null;
      }
    });

    try {
      const session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: buildLiveSystemInstruction(langParam),
        },
        callbacks: {
          onopen: () => {
            sendToClient({ type: 'ready' });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendToClient({
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }
            if (content?.outputTranscription?.text) {
              sendToClient({
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendToClient({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendToClient({ type: 'turnComplete' });
            }
          },
          onerror: (errEvent) => {
            console.error('Gemini Live call error:', errEvent);
            sendToClient({
              type: 'error',
              error: 'Live voice call encountered an error. Please try reconnecting.',
            });
          },
          onclose: () => {
            if (!closedByClient && clientWs.readyState === WebSocket.OPEN) {
              sendToClient({ type: 'closed' });
              clientWs.close();
            }
          },
        },
      });

      if (closedByClient) {
        session.close();
        return;
      }

      liveSession = session;
      while (pendingAudioQueue.length > 0) {
        const chunk = pendingAudioQueue.shift();
        if (chunk) {
          liveSession.sendRealtimeInput({
            audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      }
      sendToClient({ type: 'ready' });
    } catch (err) {
      console.error('Failed to initialize Gemini Live session:', err);
      sendToClient({
        type: 'error',
        error: extractReadableApiError(err, 'Unable to start live voice call.'),
      });
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close();
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ULTRON AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ULTRON AI server:', err);
  process.exit(1);
});
