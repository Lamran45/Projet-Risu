import { pickTtsVoice } from '../audio/voiceSelection';
import { AVATAR_EXPRESSION_TOOL_NAME } from '../tools/avatarExpressionTool';
import { TAVILY_SEARCH_TOOL_NAME } from '../tools/tavilySearchTool';
import {
  buildSystemPromptWithDate,
  FALLBACK_VENDOR_LABELS,
  getFallbackApiKey,
  getFallbackModel,
  type AppSettings,
  type AssistantState,
} from '../types/assistant';
import type { ToolRegistry } from '../tools/toolRegistry';
import type {
  VoiceProvider,
  VoiceProviderCallbacks,
} from './voiceProvider';

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: OpenAiToolCall[];
    }
  | {
      role: 'tool';
      tool_call_id: string;
      name: string;
      content: string;
    };

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      role: string;
      content: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
  error?: { message?: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const VENDOR_ENDPOINTS = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
} as const;

const MAX_HISTORY_MESSAGES = 14;
const MAX_TOOL_ITERATIONS = 3;

/**
 * 100% client-side fallback voice pipeline:
 * Web Speech API (STT) -> Groq / Mistral (OpenAI-compatible REST + Tavily tool calling) -> Web Speech API (TTS).
 */
export class FallbackVoiceProvider implements VoiceProvider {
  readonly kind = 'fallback' as const;

  private settings: AppSettings | null = null;
  private callbacks: VoiceProviderCallbacks | null = null;
  private recognition: SpeechRecognitionLike | null = null;
  private connected = false;
  private muted = false;
  private speaking = false;
  private processing = false;
  private lastBoundaryBoost = 0;
  private history: ChatMessage[] = [];
  private abortController: AbortController | null = null;
  private restartTimer: number | null = null;

  constructor(private readonly toolRegistry: ToolRegistry) {}

  async connect(
    settings: AppSettings,
    callbacks: VoiceProviderCallbacks,
  ): Promise<void> {
    this.settings = settings;
    this.callbacks = callbacks;

    if (!getFallbackApiKey(settings)) {
      callbacks.onStateChange('error');
      throw new Error(
        `Clé API ${FALLBACK_VENDOR_LABELS[settings.fallbackVendor]} manquante. Configure-la dans .env ou dans Paramètres → Fallback & Outils.`,
      );
    }

    callbacks.onStateChange('connecting');
    this.connected = true;
    this.muted = false;
    this.history = [];

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      callbacks.onTranscript({
        role: 'system',
        text: 'Reconnaissance vocale Web Speech non supportée par ce navigateur — utilise le chat texte.',
        isFinal: true,
      });
      callbacks.onStateChange('listening');
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = 'fr-FR';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      if (this.muted || !this.connected) return;

      let interim = '';
      let finalText = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalText += piece;
        } else {
          interim += piece;
        }
      }

      // Simple local barge-in when user starts speaking during TTS
      if (this.speaking && (interim.trim().length > 2 || finalText.trim().length > 0)) {
        this.cancelSpeech();
      }

      if (interim.trim()) {
        callbacks.onTranscript({
          role: 'user',
          text: interim.trim(),
          isFinal: false,
        });
      }

      if (finalText.trim()) {
        void this.handleUserMessage(finalText.trim());
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }
      if (event.error === 'not-allowed') {
        this.callbacks?.onError(
          'Permission microphone refusée par le navigateur.',
        );
        this.callbacks?.onStateChange('error');
        return;
      }
      this.callbacks?.onTranscript({
        role: 'system',
        text: `STT info: ${event.error}`,
        isFinal: true,
      });
    };

    recognition.onend = () => {
      if (!this.connected || this.muted) return;
      if (this.restartTimer !== null) {
        window.clearTimeout(this.restartTimer);
      }
      this.restartTimer = window.setTimeout(() => {
        if (!this.connected || this.muted || !this.recognition) return;
        try {
          this.recognition.start();
        } catch {
          // Already started
        }
      }, 250);
    };

    this.recognition = recognition;

    try {
      recognition.start();
    } catch {
      // May throw if started twice
    }

    callbacks.onTranscript({
      role: 'system',
      text: `Mode fallback actif (${settings.fallbackVendor.toUpperCase()} + Web Speech).`,
      isFinal: true,
    });
    callbacks.onStateChange('listening');
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
    this.cancelSpeech();

    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }

    this.callbacks?.onStateChange('idle');
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.recognition) return;
    if (muted) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore
      }
    } else if (this.connected) {
      try {
        this.recognition.start();
      } catch {
        // Already running
      }
    }
  }

  async sendText(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!this.connected || !this.settings) {
      throw new Error('La session fallback n’est pas connectée.');
    }
    if (this.speaking) {
      this.cancelSpeech();
    }
    await this.handleUserMessage(trimmed);
  }

  getOutputVolume(): number {
    if (!this.speaking) {
      return 0;
    }
    // Natural synthetic lip-sync envelope modulated by TTS word boundary events
    const t = performance.now() / 1000;
    const wave =
      0.35 +
      0.28 * Math.sin(t * 14.5) +
      0.18 * Math.sin(t * 23.2 + 1.1) +
      0.12 * Math.sin(t * 7.8);
    this.lastBoundaryBoost *= 0.9;
    return Math.max(0.08, Math.min(1, wave + this.lastBoundaryBoost));
  }

  isConnected(): boolean {
    return this.connected;
  }

  private async handleUserMessage(text: string): Promise<void> {
    if (!this.settings || !this.callbacks || this.processing) return;

    this.processing = true;
    this.callbacks.onTranscript({
      role: 'user',
      text,
      isFinal: true,
    });
    this.setState('thinking');

    this.history.push({ role: 'user', content: text });
    this.trimHistory();

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const { reply, toolUsed } = await this.runLlmWithTools(
        this.settings,
        controller.signal,
      );

      if (!this.connected || controller.signal.aborted) return;

      const cleanReply = reply.trim();
      if (!cleanReply) {
        this.setState('listening');
        return;
      }

      this.history.push({ role: 'assistant', content: cleanReply });
      this.trimHistory();

      this.callbacks.onTranscript({
        role: 'assistant',
        text: cleanReply,
        isFinal: true,
        toolUsed,
      });

      await this.speak(cleanReply);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message =
        error instanceof Error ? error.message : 'Erreur du mode fallback.';
      this.callbacks.onError(message);
      this.setState('listening');
    } finally {
      this.processing = false;
    }
  }

  private async runLlmWithTools(
    settings: AppSettings,
    signal: AbortSignal,
  ): Promise<{ reply: string; toolUsed?: string }> {
    const endpoint = VENDOR_ENDPOINTS[settings.fallbackVendor];
    const model = getFallbackModel(settings);
    const hasTavily = Boolean(settings.tavilyApiKey.trim());
    const openAiTools = this.toolRegistry
      .toOpenAiTools()
      .filter((t) => hasTavily || t.function.name !== TAVILY_SEARCH_TOOL_NAME);

    let usedToolName: string | undefined;

    for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
      const messages: ChatMessage[] = [
        { role: 'system', content: buildSystemPromptWithDate(settings.systemPrompt) },
        ...this.history,
      ];

      const body: Record<string, unknown> = {
        model,
        messages,
        temperature: 0.6,
        max_tokens: 320,
      };

      if (openAiTools.length > 0) {
        body.tools = openAiTools;
        body.tool_choice = 'auto';
      }

      const apiKey = getFallbackApiKey(settings);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal,
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        if (response.status === 429) {
          this.callbacks?.onQuotaExceeded(
            `Quota atteint sur ${settings.fallbackVendor.toUpperCase()} (429).`,
          );
        }
        throw new Error(
          `Erreur ${settings.fallbackVendor.toUpperCase()} (${response.status})${errText ? `: ${errText.slice(0, 160)}` : ''}`,
        );
      }

      const data = (await response.json()) as OpenAiChatResponse;
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        throw new Error('Réponse vide du modèle fallback.');
      }

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        this.history.push({
          role: 'assistant',
          content: msg.content,
          tool_calls: msg.tool_calls,
        });

        for (const call of msg.tool_calls) {
          const toolName = call.function.name;
          if (toolName !== AVATAR_EXPRESSION_TOOL_NAME) {
            usedToolName = toolName;
          }
          this.callbacks?.onToolActivity?.(toolName, 'running');

          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(call.function.arguments || '{}') as Record<
              string,
              unknown
            >;
          } catch {
            parsedArgs = {};
          }

          const result = await this.toolRegistry.execute(toolName, parsedArgs, {
            settings,
            signal,
          });
          this.callbacks?.onToolActivity?.(toolName, 'done');

          this.history.push({
            role: 'tool',
            tool_call_id: call.id,
            name: toolName,
            content: JSON.stringify(result),
          });
        }
        continue;
      }

      return { reply: msg.content ?? '', toolUsed: usedToolName };
    }

    return {
      reply: "Je n'ai pas pu terminer la recherche à temps. Peux-tu reformuler ?",
      toolUsed: usedToolName,
    };
  }

  private speak(text: string): Promise<void> {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window) || !this.connected) {
        this.setState('listening');
        resolve();
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'fr-FR';
      utterance.rate = this.settings?.fallbackVoiceRate ?? 1.05;
      utterance.pitch = this.settings?.fallbackVoicePitch ?? 1.0;

      const voices = window.speechSynthesis.getVoices();
      const selectedVoice = pickTtsVoice(
        voices,
        this.settings?.fallbackVoiceName ?? '',
      );
      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang;
      }

      utterance.onstart = () => {
        this.speaking = true;
        this.setState('speaking');
      };
      utterance.onboundary = () => {
        this.lastBoundaryBoost = 0.25;
      };
      utterance.onend = () => {
        this.speaking = false;
        if (this.connected) this.setState('listening');
        resolve();
      };
      utterance.onerror = () => {
        this.speaking = false;
        if (this.connected) this.setState('listening');
        resolve();
      };

      window.speechSynthesis.speak(utterance);
    });
  }

  private cancelSpeech(): void {
    this.speaking = false;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  private trimHistory(): void {
    if (this.history.length > MAX_HISTORY_MESSAGES) {
      this.history = this.history.slice(-MAX_HISTORY_MESSAGES);
    }
  }

  private setState(state: AssistantState): void {
    this.callbacks?.onStateChange(state);
  }
}
