import {
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Settings,
} from 'lucide-react';
import type { AssistantState, ProviderKind } from '../types/assistant';

interface ControlBarProps {
  connected: boolean;
  connecting: boolean;
  muted: boolean;
  state: AssistantState;
  activeProvider: ProviderKind;
  drawerOpen: boolean;
  onToggleConnect: () => void;
  onToggleMute: () => void;
  onToggleDrawer: () => void;
  onOpenSettings: () => void;
  onToggleProvider: () => void;
}

export function ControlBar({
  connected,
  connecting,
  muted,
  state,
  activeProvider,
  drawerOpen,
  onToggleConnect,
  onToggleMute,
  onToggleDrawer,
  onOpenSettings,
  onToggleProvider,
}: ControlBarProps) {
  return (
    <div className="control-bar-wrap">
      <nav className="control-bar" aria-label="Contrôles de l'assistant">
        <button
          type="button"
          className="provider-pill"
          onClick={onToggleProvider}
          title="Changer de moteur vocal (Gemini Live / Fallback)"
        >
          <span
            className={`provider-dot ${activeProvider === 'gemini' ? 'gemini' : 'fallback'}`}
          />
          {activeProvider === 'gemini' ? 'Gemini Live' : 'Fallback'}
        </button>

        <button
          type="button"
          className={`icon-btn ${muted ? 'danger-soft' : ''}`}
          onClick={onToggleMute}
          disabled={!connected}
          aria-label={muted ? 'Réactiver le micro' : 'Couper le micro'}
          title={muted ? 'Réactiver le micro' : 'Couper le micro'}
        >
          {muted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        <button
          type="button"
          className={`call-btn ${connected ? 'connected' : ''} state-${state}`}
          onClick={onToggleConnect}
          disabled={connecting}
          aria-label={
            connected ? 'Arrêter la conversation' : 'Démarrer la conversation'
          }
          title={
            connected ? 'Arrêter la conversation' : 'Démarrer la conversation'
          }
        >
          {connected ? <PhoneOff size={24} /> : <Phone size={24} />}
        </button>

        <button
          type="button"
          className={`icon-btn ${drawerOpen ? 'active' : ''}`}
          onClick={onToggleDrawer}
          aria-label="Afficher ou masquer la transcription"
          title="Transcription & chat texte"
        >
          <MessageSquare size={20} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          aria-label="Ouvrir les paramètres"
          title="Paramètres"
        >
          <Settings size={20} />
        </button>
      </nav>
    </div>
  );
}
