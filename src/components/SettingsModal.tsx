import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Upload, Volume2, X } from 'lucide-react';
import { listSortedTtsVoices, pickTtsVoice } from '../audio/voiceSelection';
import {
  EMOTION_LABELS,
  GESTURE_LABELS,
  type AvatarEmotion,
  type AvatarExpressionCommand,
  type AvatarGesture,
} from '../avatar/emotions';
import {
  FALLBACK_DEFAULT_MODELS,
  GEMINI_PRESET_VOICES,
  type AppSettings,
  type BackgroundTheme,
  type FallbackLlmVendor,
} from '../types/assistant';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  avatarLabel: string;
  avatarSource: 'fallback' | 'vrm';
  onClose: () => void;
  onChange: (next: AppSettings) => void;
  onImportVrm: (file: File) => void;
  onResetVrm: () => void;
  onResetSettings: () => void;
  onPreviewExpression: (command: AvatarExpressionCommand) => void;
}

type TabKey = 'gemini' | 'fallback' | 'avatar';

export function SettingsModal({
  open,
  settings,
  avatarLabel,
  avatarSource,
  onClose,
  onChange,
  onImportVrm,
  onResetVrm,
  onResetSettings,
  onPreviewExpression,
}: SettingsModalProps) {
  const [tab, setTab] = useState<TabKey>('gemini');
  const [ttsVoices, setTtsVoices] = useState<SpeechSynthesisVoice[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;

    const refresh = () => {
      const list = window.speechSynthesis.getVoices();
      setTtsVoices(listSortedTtsVoices(list));
    };

    refresh();
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', refresh);
    };
  }, []);

  if (!open) return null;

  const handleTestVoice = () => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const name = settings.assistantName.trim() || 'Risu';
    const utterance = new SpeechSynthesisUtterance(
      `Coucou ! Je suis ${name}. Est-ce que cette voix te plaît ?`,
    );
    utterance.pitch = settings.fallbackVoicePitch;
    utterance.rate = settings.fallbackVoiceRate;
    const selected = pickTtsVoice(
      window.speechSynthesis.getVoices(),
      settings.fallbackVoiceName,
    );
    if (selected) {
      utterance.voice = selected;
      utterance.lang = selected.lang;
    } else {
      utterance.lang = 'fr-FR';
    }
    window.speechSynthesis.speak(utterance);
  };

  const update = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => {
    onChange({ ...settings, [key]: value });
  };

  const handleVendorChange = (vendor: FallbackLlmVendor) => {
    if (vendor === 'nvidia') {
      onChange({
        ...settings,
        fallbackVendor: vendor,
        nvidiaModel: settings.nvidiaModel || FALLBACK_DEFAULT_MODELS.nvidia,
      });
      return;
    }
    onChange({
      ...settings,
      fallbackVendor: vendor,
      fallbackModel: FALLBACK_DEFAULT_MODELS[vendor],
    });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportVrm(file);
      event.target.value = '';
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Paramètres"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-modal">
        <div className="modal-header">
          <h2>Paramètres</h2>
          <button
            type="button"
            className="mini-btn"
            onClick={onClose}
            aria-label="Fermer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gemini'}
            className={tab === 'gemini' ? 'active' : ''}
            onClick={() => setTab('gemini')}
          >
            Gemini Live
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'fallback'}
            className={tab === 'fallback' ? 'active' : ''}
            onClick={() => setTab('fallback')}
          >
            Fallback & Outils
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'avatar'}
            className={tab === 'avatar' ? 'active' : ''}
            onClick={() => setTab('avatar')}
          >
            Avatar & Perf
          </button>
        </div>

        <div className="modal-body">
          {tab === 'gemini' && (
            <div className="field-stack">
              <p className="field-note">
                Les clés peuvent être définies dans le fichier <code>.env</code>{' '}
                (<code>VITE_GEMINI_API_KEY</code>) ou saisies ici (stockées en
                local dans <code>localStorage</code>).
              </p>

              <label className="field">
                <span>Clé API Gemini (AI Studio)</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.geminiApiKey}
                  onChange={(e) => update('geminiApiKey', e.target.value)}
                  placeholder="AIza…"
                />
              </label>

              <div className="field-row">
                <label className="field">
                  <span>Modèle Gemini Live</span>
                  <input
                    type="text"
                    value={settings.geminiModel}
                    onChange={(e) => update('geminiModel', e.target.value)}
                    placeholder="gemini-4-live"
                  />
                </label>

                <label className="field">
                  <span>Voix</span>
                  <select
                    value={settings.geminiVoice}
                    onChange={(e) => update('geminiVoice', e.target.value)}
                  >
                    {GEMINI_PRESET_VOICES.map((voice) => (
                      <option key={voice} value={voice}>
                        {voice}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span>Nom de l’assistant</span>
                <input
                  type="text"
                  value={settings.assistantName}
                  onChange={(e) => update('assistantName', e.target.value)}
                  placeholder="Risu"
                />
              </label>

              <label className="field">
                <span>Instructions / Persona (FR)</span>
                <textarea
                  rows={4}
                  value={settings.systemPrompt}
                  onChange={(e) => update('systemPrompt', e.target.value)}
                />
              </label>

              <label className="toggle-field">
                <input
                  type="checkbox"
                  checked={settings.enableSearchGrounding}
                  onChange={(e) =>
                    update('enableSearchGrounding', e.target.checked)
                  }
                />
                <span>
                  Activer <strong>Google Search Grounding</strong> natif
                </span>
              </label>
            </div>
          )}

          {tab === 'fallback' && (
            <div className="field-stack">
              <p className="field-note">
                Utilisé si le quota Gemini Live est atteint (429) ou en bascule
                manuelle : Web Speech API (STT/TTS) + Groq/Mistral + Tavily.
              </p>

              <label className="field">
                <span>Fournisseur vocal actif</span>
                <select
                  value={settings.activeProvider}
                  onChange={(e) =>
                    update(
                      'activeProvider',
                      e.target.value as AppSettings['activeProvider'],
                    )
                  }
                >
                  <option value="gemini">Gemini Live (full-duplex)</option>
                  <option value="fallback">
                    Fallback (Web Speech + {settings.fallbackVendor.toUpperCase()})
                  </option>
                </select>
              </label>

              <label className="toggle-field">
                <input
                  type="checkbox"
                  checked={settings.autoFallbackOnQuota}
                  onChange={(e) =>
                    update('autoFallbackOnQuota', e.target.checked)
                  }
                />
                <span>Basculer automatiquement si quota Gemini dépassé</span>
              </label>

              <div className="field-row">
                <label className="field">
                  <span>LLM Fallback</span>
                  <select
                    value={settings.fallbackVendor}
                    onChange={(e) =>
                      handleVendorChange(e.target.value as FallbackLlmVendor)
                    }
                  >
                    <option value="groq">Groq</option>
                    <option value="mistral">Mistral</option>
                    <option value="nvidia">NVIDIA (NIM)</option>
                  </select>
                </label>

                <label className="field">
                  <span>Modèle</span>
                  <input
                    type="text"
                    value={
                      settings.fallbackVendor === 'nvidia'
                        ? settings.nvidiaModel
                        : settings.fallbackModel
                    }
                    onChange={(e) =>
                      settings.fallbackVendor === 'nvidia'
                        ? update('nvidiaModel', e.target.value)
                        : update('fallbackModel', e.target.value)
                    }
                  />
                </label>
              </div>

              <label className="field">
                <span>
                  Clé API {settings.fallbackVendor === 'mistral' ? 'Mistral' : 'Groq'}
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.fallbackApiKey}
                  onChange={(e) => update('fallbackApiKey', e.target.value)}
                  placeholder={
                    settings.fallbackVendor === 'mistral'
                      ? 'Clé Mistral…'
                      : 'gsk_…'
                  }
                />
              </label>

              <label className="field">
                <span>Clé API NVIDIA (NIM)</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.nvidiaApiKey}
                  onChange={(e) => update('nvidiaApiKey', e.target.value)}
                  placeholder="nvapi-…"
                />
              </label>

              <label className="field">
                <span>Clé API Tavily (outil recherche web fallback)</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.tavilyApiKey}
                  onChange={(e) => update('tavilyApiKey', e.target.value)}
                  placeholder="tvly-…"
                />
              </label>

              <div className="tts-settings-card">
                <div className="tts-card-header">
                  <span>Voix TTS (Fallback navigateur)</span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={handleTestVoice}
                  >
                    <Volume2 size={15} />
                    Tester la voix
                  </button>
                </div>

                <label className="field">
                  <span>Voix (Natural / Eloise recommandée)</span>
                  <select
                    value={settings.fallbackVoiceName}
                    onChange={(e) =>
                      update('fallbackVoiceName', e.target.value)
                    }
                  >
                    <option value="">
                      Auto (meilleure voix française détectée)
                    </option>
                    {ttsVoices.map((voice) => (
                      <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                        {voice.name} ({voice.lang})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="field-row">
                  <label className="field">
                    <span>
                      Pitch (hauteur) : {settings.fallbackVoicePitch.toFixed(2)}
                    </span>
                    <input
                      type="range"
                      min={0.7}
                      max={1.5}
                      step={0.02}
                      value={settings.fallbackVoicePitch}
                      onChange={(e) =>
                        update('fallbackVoicePitch', Number(e.target.value))
                      }
                    />
                  </label>

                  <label className="field">
                    <span>
                      Vitesse : {settings.fallbackVoiceRate.toFixed(2)}x
                    </span>
                    <input
                      type="range"
                      min={0.75}
                      max={1.4}
                      step={0.02}
                      value={settings.fallbackVoiceRate}
                      onChange={(e) =>
                        update('fallbackVoiceRate', Number(e.target.value))
                      }
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === 'avatar' && (
            <div className="field-stack">
              <div className="avatar-info-card">
                <div>
                  <span className="muted-label">Modèle actif</span>
                  <strong>{avatarLabel}</strong>
                  <span className="source-tag">
                    {avatarSource === 'vrm' ? 'VRM 3D' : 'Secours'}
                  </span>
                </div>
                <div className="avatar-btn-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={15} />
                    Importer .vrm
                  </button>
                  <button
                    type="button"
                    className="secondary-btn subtle"
                    onClick={onResetVrm}
                  >
                    <RotateCcw size={15} />
                    Réinitialiser
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".vrm"
                  hidden
                  onChange={handleFileChange}
                />
              </div>

              <label className="field">
                <span>Thème de fond</span>
                <select
                  value={settings.backgroundTheme}
                  onChange={(e) =>
                    update('backgroundTheme', e.target.value as BackgroundTheme)
                  }
                >
                  <option value="midnight">Midnight (bleu nuit)</option>
                  <option value="obsidian">Obsidian (noir profond)</option>
                  <option value="aurora">Aurora (halos turquoise/violet)</option>
                </select>
              </label>

              <label className="toggle-field">
                <input
                  type="checkbox"
                  checked={settings.ecoMode}
                  onChange={(e) => update('ecoMode', e.target.checked)}
                />
                <span>
                  Mode éco-performance (DPR plafonné à 1.25 — idéal tablette
                  Android 4 Go RAM)
                </span>
              </label>

              <div className="avatar-info-card">
                <span className="muted-label">Tester les gestes & émotions</span>
                <div className="avatar-btn-row">
                  {(
                    Object.entries(GESTURE_LABELS) as Array<
                      [Exclude<AvatarGesture, 'none'>, string]
                    >
                  ).map(([gesture, label]) => (
                    <button
                      key={gesture}
                      type="button"
                      className="secondary-btn subtle"
                      onClick={() => onPreviewExpression({ gesture })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="avatar-btn-row">
                  {(
                    Object.entries(EMOTION_LABELS) as Array<
                      [AvatarEmotion, string]
                    >
                  ).map(([emotion, label]) => (
                    <button
                      key={emotion}
                      type="button"
                      className="secondary-btn subtle"
                      onClick={() => onPreviewExpression({ emotion })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="danger-zone">
                <button
                  type="button"
                  className="secondary-btn danger-outline"
                  onClick={onResetSettings}
                >
                  Réinitialiser tous les paramètres
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="primary-btn" onClick={onClose}>
            Terminé
          </button>
        </div>
      </div>
    </div>
  );
}
