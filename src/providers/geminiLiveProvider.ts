import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import { AudioCapture } from '../audio/audioCapture';
import { AudioPlayback } from '../audio/audioPlayback';
import { base64ToInt16, int16ToBase64 } from '../audio/pcmUtils';
import type { ToolRegistry } from '../tools/toolRegistry';
import {
  buildSystemPromptWithDate,
  type AppSettings,
  type AssistantState,
} from '../types/assistant';
import type {
  VoiceProvider,
  VoiceProviderCallbacks,
} from './voiceProvider';

function isQuotaError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

/**
 * Full-duplex WebSocket voice provider using Gemini Live API (`gemini-4-live`).
 * Requires `apiVersion: 'v1beta'` on `@google/genai` >= 3.x.
 */
export class GeminiLiveProvider implements VoiceProvider {
  readonly kind = 'gemini' as const;

  private readonly capture = new AudioCapture();
  private readonly playback = new AudioPlayback();
  private session: Session | null = null;
  private callbacks: VoiceProviderCallbacks | null = null;
  private settings: AppSettings | null = null;
  private connected = false;
  private muted = false;
  private currentState: AssistantState = 'idle';
  private turnEnded = false;

  constructor(private readonly toolRegistry: ToolRegistry) {
    this.playback.setOnIdle(() => {
      if (this.connected && this.turnEnded && this.currentState === 'speaking') {
        this.setState('listening');
      }
    });
  }

  async connect(
    settings: AppSettings,
    callbacks: VoiceProviderCallbacks,
  ): Promise<void> {
    this.settings = settings;
    this.callbacks = callbacks;

    const apiKey = settings.geminiApiKey.trim();
    if (!apiKey) {
      this.setState('error');
      throw new Error(
        'Clé API Gemini manquante. Ouvre Paramètres → Gemini Live pour la saisir.',
      );
    }

    this.setState('connecting');
    this.turnEnded = false;

    // Ensure playback AudioContext is unlocked from the user click gesture
    this.playback.ensureContext();

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const tools: Array<Record<string, unknown>> = [];
    if (settings.enableSearchGrounding) {
      tools.push({ googleSearch: {} });
    }
    const functionDeclarations = this.toolRegistry.toGeminiFunctionDeclarations();
    // Include custom allowlisted tools (e.g. Tavily if key configured, or future MCP tools)
    const activeDeclarations = settings.tavilyApiKey.trim()
      ? functionDeclarations
      : functionDeclarations.filter((d) => d.name !== 'web_search');
    if (activeDeclarations.length > 0) {
      tools.push({ functionDeclarations: activeDeclarations });
    }

    let quotaTriggered = false;

    try {
      const session = await ai.live.connect({
        model: settings.geminiModel.trim() || 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: {
            parts: [{ text: buildSystemPromptWithDate(settings.systemPrompt) }],
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: settings.geminiVoice || 'Aoede',
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          ...(tools.length > 0 ? { tools } : {}),
        },
        callbacks: {
          onopen: () => {
            this.connected = true;
            this.setState('listening');
            this.callbacks?.onTranscript({
              role: 'system',
              text: `Connecté à Gemini Live (${settings.geminiModel}).`,
              isFinal: true,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            this.handleServerMessage(message);
          },
          onerror: (event: ErrorEvent) => {
            const msg = event.message || 'Erreur WebSocket Gemini Live.';
            if (!quotaTriggered && isQuotaError(msg)) {
              quotaTriggered = true;
              this.callbacks?.onQuotaExceeded(msg);
              return;
            }
            this.callbacks?.onError(msg);
          },
          onclose: (event: CloseEvent) => {
            const reason = event.reason || `Code ${event.code}`;
            const wasConnected = this.connected;
            this.connected = false;
            this.session = null;
            void this.capture.stop();
            this.playback.interrupt();

            if (!quotaTriggered && isQuotaError(reason)) {
              quotaTriggered = true;
              this.callbacks?.onQuotaExceeded(reason);
              return;
            }

            if (wasConnected && event.code !== 1000 && event.code !== 1005) {
              this.callbacks?.onTranscript({
                role: 'system',
                text: `Session Gemini fermée (${reason}).`,
                isFinal: true,
              });
            }
            if (this.currentState !== 'error') {
              this.setState('idle');
            }
          },
        },
      });

      this.session = session;

      await this.capture.start({
        onPcmChunk: (chunk) => {
          if (!this.session || !this.connected || this.muted) return;
          try {
            this.session.sendRealtimeInput({
              audio: {
                data: int16ToBase64(chunk),
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch {
            // Session may be closing
          }
        },
        onError: (err) => {
          this.callbacks?.onError(err.message);
        },
      });
    } catch (error) {
      await this.capture.stop();
      this.playback.interrupt();
      this.session = null;
      this.connected = false;

      const message =
        error instanceof Error
          ? error.message
          : 'Impossible de se connecter à Gemini Live.';
      if (!quotaTriggered && isQuotaError(message)) {
        quotaTriggered = true;
        this.callbacks?.onQuotaExceeded(message);
        return;
      }
      this.setState('error');
      throw new Error(message);
    }
  }

  private handleServerMessage(message: LiveServerMessage): void {
    if (message.goAway) {
      const timeLeft = message.goAway.timeLeft ?? '';
      this.callbacks?.onTranscript({
        role: 'system',
        text: `Gemini Live va se renouveler (${timeLeft}). Reconnexion conseillée.`,
        isFinal: true,
      });
    }

    if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
      void this.handleToolCalls(message.toolCall.functionCalls);
    }

    const content = message.serverContent;
    if (!content) return;

    // Barge-in / user interruption
    if (content.interrupted) {
      this.playback.interrupt();
      this.turnEnded = false;
      this.setState('listening');
    }

    if (content.inputTranscription?.text) {
      this.callbacks?.onTranscript({
        role: 'user',
        text: content.inputTranscription.text,
        isFinal: true,
        append: true,
      });
    }

    if (content.outputTranscription?.text) {
      this.callbacks?.onTranscript({
        role: 'assistant',
        text: content.outputTranscription.text,
        isFinal: true,
        append: true,
      });
    }

    // Process ALL parts in modelTurn (may contain multiple parts simultaneously)
    if (content.modelTurn?.parts) {
      let receivedAudio = false;
      for (const part of content.modelTurn.parts) {
        if (part.inlineData?.data) {
          const pcm = base64ToInt16(part.inlineData.data);
          this.playback.enqueuePcm24k(pcm);
          receivedAudio = true;
        }
      }
      if (receivedAudio) {
        this.turnEnded = false;
        this.setState('speaking');
      }
    }

    if (content.turnComplete || content.generationComplete) {
      this.turnEnded = true;
      if (!this.playback.isPlaying()) {
        this.setState('listening');
      }
    }
  }

  private async handleToolCalls(
    functionCalls: Array<{
      id?: string;
      name?: string;
      args?: Record<string, unknown>;
    }>,
  ): Promise<void> {
    if (!this.session || !this.settings) return;
    this.setState('thinking');

    const responses: Array<{
      id?: string;
      name: string;
      response: Record<string, unknown>;
    }> = [];

    for (const call of functionCalls) {
      const name = call.name ?? '';
      if (!name) continue;
      this.callbacks?.onToolActivity?.(name, 'running');
      const result = await this.toolRegistry.execute(name, call.args ?? {}, {
        settings: this.settings,
      });
      this.callbacks?.onToolActivity?.(name, 'done');
      responses.push({
        id: call.id,
        name,
        response: result,
      });
    }

    if (responses.length > 0 && this.session) {
      try {
        this.session.sendToolResponse({ functionResponses: responses });
      } catch {
        // Ignore if session closed while executing tool
      }
    }
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    await this.capture.stop();
    this.playback.interrupt();
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore
      }
      this.session = null;
    }
    this.setState('idle');
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.capture.setMuted(muted);
    if (muted && this.session && this.connected) {
      try {
        this.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // Ignore
      }
    }
  }

  async sendText(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!this.session || !this.connected) {
      throw new Error('La session Gemini Live n’est pas connectée.');
    }
    this.callbacks?.onTranscript({
      role: 'user',
      text: trimmed,
      isFinal: true,
    });
    this.setState('thinking');
    this.session.sendRealtimeInput({ text: trimmed });
  }

  getOutputVolume(): number {
    return this.playback.getVolume();
  }

  isConnected(): boolean {
    return this.connected;
  }

  private setState(state: AssistantState): void {
    this.currentState = state;
    this.callbacks?.onStateChange(state);
  }
}
