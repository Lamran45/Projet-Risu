import type {
  AppSettings,
  AssistantState,
  ProviderKind,
} from '../types/assistant';

export interface TranscriptEvent {
  role: 'user' | 'assistant' | 'system';
  text: string;
  isFinal: boolean;
  /** If true, append delta to the active streaming message for this role */
  append?: boolean;
  toolUsed?: string;
}

export interface VoiceProviderCallbacks {
  onStateChange: (state: AssistantState) => void;
  onTranscript: (event: TranscriptEvent) => void;
  onError: (message: string) => void;
  onQuotaExceeded: (reason: string) => void;
  onToolActivity?: (toolName: string, status: 'running' | 'done') => void;
}

export interface VoiceProvider {
  readonly kind: ProviderKind;
  connect(settings: AppSettings, callbacks: VoiceProviderCallbacks): Promise<void>;
  disconnect(): Promise<void>;
  setMuted(muted: boolean): void;
  sendText(text: string): Promise<void>;
  getOutputVolume(): number;
  isConnected(): boolean;
}
