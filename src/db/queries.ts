import { and, desc, eq, or } from 'drizzle-orm';
import { db } from './index.ts';
import { messages, sessions, sites, users } from './schema.ts';

export interface UserProfileInput {
  uid: string;
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
}

export async function getOrCreateUser(input: UserProfileInput) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid: input.uid,
        email: input.email,
        displayName: input.displayName ?? null,
        photoUrl: input.photoUrl ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: input.email,
          ...(input.displayName ? { displayName: input.displayName } : {}),
          ...(input.photoUrl ? { photoUrl: input.photoUrl } : {}),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function updateUserSettings(
  uid: string,
  settings: {
    preferredLanguage?: string;
    voiceEnabled?: boolean;
    voiceName?: string;
  },
) {
  try {
    const updatePayload: Partial<{
      preferredLanguage: string;
      voiceEnabled: boolean;
      voiceName: string;
    }> = {};
    if (settings.preferredLanguage !== undefined) {
      updatePayload.preferredLanguage = settings.preferredLanguage;
    }
    if (settings.voiceEnabled !== undefined) {
      updatePayload.voiceEnabled = settings.voiceEnabled;
    }
    if (settings.voiceName !== undefined) {
      updatePayload.voiceName = settings.voiceName;
    }

    const result = await db
      .update(users)
      .set(updatePayload)
      .where(eq(users.uid, uid))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database user settings update failed:', error);
    throw new Error('Failed to update user settings.', { cause: error });
  }
}

export async function getSessionsForUid(uid: string) {
  try {
    return await db
      .select({
        id: sessions.id,
        title: sessions.title,
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(sessions.updatedAt));
  } catch (error) {
    console.error('Database fetch sessions failed:', error);
    throw new Error('Failed to load conversation history.', { cause: error });
  }
}

export async function createSessionForUser(userId: number, title: string) {
  try {
    const cleanTitle = title.trim().slice(0, 120) || 'New Conversation';
    const result = await db
      .insert(sessions)
      .values({
        userId,
        title: cleanTitle,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database create session failed:', error);
    throw new Error('Failed to create conversation.', { cause: error });
  }
}

export async function getSessionOwnedByUid(sessionId: number, uid: string) {
  try {
    const rows = await db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        title: sessions.title,
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.id, sessionId), eq(users.uid, uid)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database session ownership check failed:', error);
    throw new Error('Failed to verify conversation access.', { cause: error });
  }
}

export async function getMessagesForSession(sessionId: number, uid: string) {
  try {
    return await db
      .select({
        id: messages.id,
        sessionId: messages.sessionId,
        role: messages.role,
        content: messages.content,
        language: messages.language,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(users, eq(messages.userId, users.id))
      .where(and(eq(messages.sessionId, sessionId), eq(users.uid, uid)))
      .orderBy(messages.id);
  } catch (error) {
    console.error('Database fetch messages failed:', error);
    throw new Error('Failed to load messages.', { cause: error });
  }
}

export async function appendMessage(params: {
  sessionId: number;
  userId: number;
  role: 'user' | 'model';
  content: string;
  language?: string;
}) {
  try {
    const inserted = await db
      .insert(messages)
      .values({
        sessionId: params.sessionId,
        userId: params.userId,
        role: params.role,
        content: params.content,
        language: params.language ?? null,
      })
      .returning();

    await db
      .update(sessions)
      .set({ updatedAt: new Date() })
      .where(eq(sessions.id, params.sessionId));

    return inserted[0];
  } catch (error) {
    console.error('Database append message failed:', error);
    throw new Error('Failed to save message.', { cause: error });
  }
}

export async function updateSessionTitle(sessionId: number, userId: number, title: string) {
  try {
    const cleanTitle = title.trim().slice(0, 120) || 'Conversation';
    await db
      .update(sessions)
      .set({ title: cleanTitle, updatedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
  } catch (error) {
    console.error('Database update session title failed:', error);
    throw new Error('Failed to rename conversation.', { cause: error });
  }
}

export async function deleteSessionById(sessionId: number, uid: string) {
  try {
    const owned = await getSessionOwnedByUid(sessionId, uid);
    if (!owned) return false;
    await db.delete(sessions).where(eq(sessions.id, sessionId));
    return true;
  } catch (error) {
    console.error('Database delete session failed:', error);
    throw new Error('Failed to delete conversation.', { cause: error });
  }
}

export async function clearAllSessionsForUid(uid: string) {
  try {
    const userRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    if (!userRows[0]) return;
    await db.delete(sessions).where(eq(sessions.userId, userRows[0].id));
  } catch (error) {
    console.error('Database clear sessions failed:', error);
    throw new Error('Failed to clear conversation history.', { cause: error });
  }
}

export async function getUserIdByUid(uid: string): Promise<number | null> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);
  return rows[0]?.id ?? null;
}

export async function createPublishedSite(input: {
  userId?: number | null;
  ownerKey: string;
  slug: string;
  title: string;
  prompt: string;
  sourceUrl?: string | null;
  htmlContent: string;
  customDomain?: string | null;
}) {
  try {
    const result = await db
      .insert(sites)
      .values({
        userId: input.userId ?? null,
        ownerKey: input.ownerKey,
        slug: input.slug,
        title: input.title,
        prompt: input.prompt,
        sourceUrl: input.sourceUrl ?? null,
        htmlContent: input.htmlContent,
        customDomain: input.customDomain ?? null,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database create site failed:', error);
    throw new Error('Failed to publish website.', { cause: error });
  }
}

export async function getSiteBySlug(slug: string) {
  try {
    const rows = await db.select().from(sites).where(eq(sites.slug, slug)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database fetch site by slug failed:', error);
    return null;
  }
}

export async function getSiteByCustomDomain(domain: string) {
  try {
    const normalized = domain.trim().toLowerCase();
    const altDomain = normalized.startsWith('www.') ? normalized.slice(4) : `www.${normalized}`;
    const rows = await db
      .select()
      .from(sites)
      .where(or(eq(sites.customDomain, normalized), eq(sites.customDomain, altDomain)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database fetch site by custom domain failed:', error);
    return null;
  }
}

export async function getSitesForOwner(params: { userId?: number | null; ownerKey: string }) {
  try {
    const condition = params.userId
      ? or(eq(sites.userId, params.userId), eq(sites.ownerKey, params.ownerKey))
      : eq(sites.ownerKey, params.ownerKey);
    return await db
      .select({
        id: sites.id,
        slug: sites.slug,
        title: sites.title,
        prompt: sites.prompt,
        sourceUrl: sites.sourceUrl,
        htmlContent: sites.htmlContent,
        customDomain: sites.customDomain,
        createdAt: sites.createdAt,
        updatedAt: sites.updatedAt,
      })
      .from(sites)
      .where(condition)
      .orderBy(desc(sites.updatedAt));
  } catch (error) {
    console.error('Database list sites failed:', error);
    throw new Error('Failed to load websites.', { cause: error });
  }
}

export async function updateSiteById(
  siteId: number,
  owner: { userId?: number | null; ownerKey: string },
  updates: {
    slug?: string;
    title?: string;
    prompt?: string;
    htmlContent?: string;
    customDomain?: string | null;
  },
) {
  try {
    const ownerCond = owner.userId
      ? or(eq(sites.userId, owner.userId), eq(sites.ownerKey, owner.ownerKey))
      : eq(sites.ownerKey, owner.ownerKey);

    const payload: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (updates.slug !== undefined) payload.slug = updates.slug;
    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.prompt !== undefined) payload.prompt = updates.prompt;
    if (updates.htmlContent !== undefined) payload.htmlContent = updates.htmlContent;
    if (updates.customDomain !== undefined) payload.customDomain = updates.customDomain;

    const result = await db
      .update(sites)
      .set(payload)
      .where(and(eq(sites.id, siteId), ownerCond))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database update site failed:', error);
    throw error;
  }
}

export async function deleteSiteById(
  siteId: number,
  owner: { userId?: number | null; ownerKey: string },
) {
  try {
    const ownerCond = owner.userId
      ? or(eq(sites.userId, owner.userId), eq(sites.ownerKey, owner.ownerKey))
      : eq(sites.ownerKey, owner.ownerKey);
    const deleted = await db
      .delete(sites)
      .where(and(eq(sites.id, siteId), ownerCond))
      .returning({ id: sites.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database delete site failed:', error);
    throw new Error('Failed to delete website.', { cause: error });
  }
}
