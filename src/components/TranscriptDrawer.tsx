import { useEffect, useRef, useState } from 'react';
import { Globe, Send, Trash2, X } from 'lucide-react';
import type { TranscriptMessage } from '../types/assistant';

interface TranscriptDrawerProps {
  open: boolean;
  messages: TranscriptMessage[];
  connected: boolean;
  assistantName: string;
  onClose: () => void;
  onClear: () => void;
  onSendText: (text: string) => void;
}

export function TranscriptDrawer({
  open,
  messages,
  connected,
  assistantName,
  onClose,
  onClear,
  onSendText,
}: TranscriptDrawerProps) {
  const [draft, setDraft] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setDraft('');
  };

  return (
    <aside
      className={`transcript-drawer ${open ? 'open' : ''}`}
      aria-hidden={!open}
    >
      <div className="drawer-header">
        <h2>Transcription & chat</h2>
        <div className="drawer-actions">
          <button
            type="button"
            className="mini-btn"
            onClick={onClear}
            title="Effacer l'historique"
            aria-label="Effacer l'historique"
          >
            <Trash2 size={16} />
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={onClose}
            title="Fermer"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="drawer-messages">
        {messages.length === 0 ? (
          <p className="empty-hint">
            Démarre une session vocale ou envoie un message texte pour discuter
            avec {assistantName}.
          </p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`msg-bubble role-${msg.role}`}>
              <div className="msg-meta">
                <span>
                  {msg.role === 'user'
                    ? 'Toi'
                    : msg.role === 'assistant'
                      ? assistantName
                      : 'Système'}
                </span>
                {msg.toolUsed && (
                  <span className="tool-badge">
                    <Globe size={11} />
                    {msg.toolUsed}
                  </span>
                )}
              </div>
              <p className={!msg.isFinal ? 'interim-text' : ''}>{msg.text}</p>
            </div>
          ))
        )}
        <div ref={listEndRef} />
      </div>

      <form className="drawer-input-row" onSubmit={handleSubmit}>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            connected
              ? `Écrire à ${assistantName}…`
              : 'Connecte d’abord la session…'
          }
          disabled={!connected}
        />
        <button
          type="submit"
          className="send-btn"
          disabled={!connected || !draft.trim()}
          aria-label="Envoyer"
        >
          <Send size={17} />
        </button>
      </form>
    </aside>
  );
}
