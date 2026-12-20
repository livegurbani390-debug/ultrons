export type CoreState = 'idle' | 'waking' | 'listening' | 'thinking' | 'speaking';

export type InteractionMode = 'hybrid' | 'voice' | 'chat';

export type LanguageMode = 'auto' | 'en' | 'hi' | 'pa' | 'hinglish';

export type VoiceName = 'Fenrir' | 'Charon' | 'Kore' | 'Puck' | 'Zephyr';

export type PluginId = 'web_search' | 'url_reader' | 'maps';

export interface GroundingSource {
  url: string;
  title?: string;
}

export interface GroundingPlace {
  url: string;
  name?: string;
}

export interface HostedSite {
  id: number;
  slug: string;
  title: string;
  prompt: string;
  sourceUrl?: string | null;
  htmlContent: string;
  customDomain?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  createdAt: string;
  isStreaming?: boolean;
  sources?: GroundingSource[];
  places?: GroundingPlace[];
}

export interface ChatSession {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface UltronSettings {
  preferredLanguage: LanguageMode;
  voiceEnabled: boolean;
  voiceName: VoiceName;
  particlesEnabled: boolean;
}
