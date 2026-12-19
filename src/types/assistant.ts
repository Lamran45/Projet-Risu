export type AssistantState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export type ProviderKind = 'gemini' | 'fallback';

export type FallbackLlmVendor = 'groq' | 'mistral' | 'nvidia';

export type BackgroundTheme = 'midnight' | 'obsidian' | 'aurora';

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: number;
  isFinal?: boolean;
  provider?: ProviderKind;
  toolUsed?: string;
}

export interface AppSettings {
  // Gemini Live
  geminiApiKey: string;
  geminiModel: string;
  geminiVoice: string;
  enableSearchGrounding: boolean;

  // Persona
  assistantName: string;
  systemPrompt: string;

  // Provider & Fallback
  activeProvider: ProviderKind;
  autoFallbackOnQuota: boolean;
  fallbackVendor: FallbackLlmVendor;
  fallbackApiKey: string;
  fallbackModel: string;
  nvidiaApiKey: string;
  nvidiaModel: string;

  // Fallback TTS (Web Speech API)
  fallbackVoiceName: string;
  fallbackVoicePitch: number;
  fallbackVoiceRate: number;

  // Search Tool (used by fallback, optional for Gemini)
  tavilyApiKey: string;

  // Display & Performance (4 GB RAM Android friendly)
  backgroundTheme: BackgroundTheme;
  /** '' = built-in CSS theme, 'public:<filename>' = public/backgrounds/<filename>, 'idb:<id>' = IndexedDB image */
  customBackground: string;
  /** Darkening overlay [0..0.75] applied over custom background images */
  backgroundDim: number;
  ecoMode: boolean;
}

export const GEMINI_PRESET_VOICES = [
  'Aoede',
  'Kore',
  'Leda',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
  'Orus',
] as const;

export const FALLBACK_DEFAULT_MODELS: Record<FallbackLlmVendor, string> = {
  groq: 'llama-3.3-70b-versatile',
  mistral: 'mistral-small-latest',
  nvidia: 'meta/llama-3.3-70b-instruct',
};

export const FALLBACK_VENDOR_LABELS: Record<FallbackLlmVendor, string> = {
  groq: 'Groq',
  mistral: 'Mistral',
  nvidia: 'NVIDIA',
};

export function getFallbackApiKey(settings: AppSettings): string {
  if (settings.fallbackVendor === 'nvidia') {
    return settings.nvidiaApiKey.trim() || settings.fallbackApiKey.trim();
  }
  return settings.fallbackApiKey.trim();
}

export function getFallbackModel(settings: AppSettings): string {
  if (settings.fallbackVendor === 'nvidia') {
    return settings.nvidiaModel.trim() || FALLBACK_DEFAULT_MODELS.nvidia;
  }
  return (
    settings.fallbackModel.trim() ||
    FALLBACK_DEFAULT_MODELS[settings.fallbackVendor]
  );
}

export const DEFAULT_SYSTEM_PROMPT =
  "Tu es Risu, un assistant IA compagnon amical, naturel et concis. Tu réponds toujours en français (sauf si l'utilisateur te parle dans une autre langue). Tes réponses vocales sont courtes, fluides et directes (1 à 3 phrases), sans formatage Markdown inutile.";

const rawFallbackVendor = import.meta.env.VITE_FALLBACK_VENDOR
  ?.trim()
  .toLowerCase();
const envFallbackVendor: FallbackLlmVendor =
  rawFallbackVendor === 'mistral'
    ? 'mistral'
    : rawFallbackVendor === 'nvidia'
      ? 'nvidia'
      : 'groq';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: import.meta.env.VITE_GEMINI_API_KEY?.trim() ?? '',
  geminiModel: import.meta.env.VITE_GEMINI_MODEL?.trim() || 'gemini-4-live',
  geminiVoice: import.meta.env.VITE_GEMINI_VOICE?.trim() || 'Aoede',
  enableSearchGrounding: true,
  assistantName: 'Risu',
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  activeProvider: 'gemini',
  autoFallbackOnQuota: true,
  fallbackVendor: envFallbackVendor,
  fallbackApiKey: import.meta.env.VITE_FALLBACK_API_KEY?.trim() ?? '',
  fallbackModel:
    import.meta.env.VITE_FALLBACK_MODEL?.trim() ||
    FALLBACK_DEFAULT_MODELS[
      envFallbackVendor === 'nvidia' ? 'groq' : envFallbackVendor
    ],
  nvidiaApiKey: import.meta.env.VITE_NVIDIA_API_KEY?.trim() ?? '',
  nvidiaModel:
    import.meta.env.VITE_NVIDIA_MODEL?.trim() || FALLBACK_DEFAULT_MODELS.nvidia,
  fallbackVoiceName: '',
  fallbackVoicePitch: 1.0,
  fallbackVoiceRate: 1.05,
  tavilyApiKey: import.meta.env.VITE_TAVILY_API_KEY?.trim() ?? '',
  backgroundTheme: 'midnight',
  customBackground: '',
  backgroundDim: 0.2,
  ecoMode: false,
};

export const STATE_LABELS: Record<AssistantState, string> = {
  idle: 'En veille',
  connecting: 'Connexion…',
  listening: 'À l’écoute',
  thinking: 'Réflexion…',
  speaking: 'Parle',
  error: 'Erreur',
};

/**
 * Appends the current local date and time in French to the user's system prompt
 * so the LLM always has accurate temporal context.
 */
export function buildSystemPromptWithDate(basePrompt: string): string {
  const now = new Date();
  const formattedDate = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'full',
  }).format(now);
  const formattedTime = new Intl.DateTimeFormat('fr-FR', {
    timeStyle: 'short',
  }).format(now);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return `${basePrompt.trim()}\n\nContexte temporel : nous sommes le ${formattedDate}, il est ${formattedTime} (${timeZone}).\n\nExpression de l'avatar : tu disposes de l'outil set_avatar_expression pour animer ton avatar 3D (émotions : neutral, happy, sad, surprised, angry, relaxed, shy ; gestes : wave, nod, shake, cheer, think, motivated). Utilise-le naturellement pour accompagner tes saluts, encouragements, réactions et émotions.`;
}
