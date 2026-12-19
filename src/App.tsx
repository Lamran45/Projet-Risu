import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Globe } from 'lucide-react';
import { AvatarCanvas } from './components/AvatarCanvas';
import { ControlBar } from './components/ControlBar';
import { SettingsModal } from './components/SettingsModal';
import { TranscriptDrawer } from './components/TranscriptDrawer';
import type { VrmSceneController } from './avatar/vrmScene';
import type { AvatarExpressionCommand } from './avatar/emotions';
import { FallbackVoiceProvider } from './providers/fallbackVoiceProvider';
import { GeminiLiveProvider } from './providers/geminiLiveProvider';
import type {
  TranscriptEvent,
  VoiceProvider,
  VoiceProviderCallbacks,
} from './providers/voiceProvider';
import {
  deleteCustomBackground,
  listCustomBackgrounds,
  listPublicBackgrounds,
  loadCustomBackground,
  saveCustomBackground,
  type StoredBackgroundMeta,
} from './storage/backgroundStorage';
import {
  loadSettings,
  resetSettings as resetStoredSettings,
  saveSettings,
} from './storage/settingsStorage';
import { clearCustomVrm, saveCustomVrm } from './storage/vrmStorage';
import {
  AVATAR_EXPRESSION_TOOL_NAME,
  createAvatarExpressionTool,
} from './tools/avatarExpressionTool';
import {
  TAVILY_SEARCH_TOOL_NAME,
  tavilySearchTool,
} from './tools/tavilySearchTool';
import { ToolRegistry } from './tools/toolRegistry';
import {
  getFallbackApiKey,
  STATE_LABELS,
  type AppSettings,
  type AssistantState,
  type ProviderKind,
  type TranscriptMessage,
} from './types/assistant';

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [avatarInfo, setAvatarInfo] = useState<{
    source: 'fallback' | 'vrm';
    label: string;
  }>({ source: 'fallback', label: 'Avatar de secours' });
  const [publicBackgrounds, setPublicBackgrounds] = useState<string[]>([]);
  const [customBackgrounds, setCustomBackgrounds] = useState<
    StoredBackgroundMeta[]
  >([]);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);

  const vrmControllerRef = useRef<VrmSceneController | null>(null);
  const activeProviderRef = useRef<VoiceProvider | null>(null);
  const settingsRef = useRef<AppSettings>(settings);

  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
  }, [settings]);

  const refreshBackgroundLists = useCallback(async () => {
    const [pubList, idbList] = await Promise.all([
      listPublicBackgrounds(),
      listCustomBackgrounds(),
    ]);
    setPublicBackgrounds(pubList);
    setCustomBackgrounds(idbList);
  }, []);

  useEffect(() => {
    void refreshBackgroundLists();
  }, [refreshBackgroundLists, settingsOpen]);

  useEffect(() => {
    const spec = settings.customBackground;
    if (!spec) {
      setBackgroundUrl(null);
      return;
    }

    if (spec.startsWith('public:')) {
      const fileName = spec.slice('public:'.length);
      setBackgroundUrl(`/backgrounds/${encodeURIComponent(fileName)}`);
      return;
    }

    if (spec.startsWith('idb:')) {
      const id = spec.slice('idb:'.length);
      let cancelled = false;
      let objectUrl: string | null = null;

      void (async () => {
        const record = await loadCustomBackground(id);
        if (cancelled) return;
        if (!record) {
          setBackgroundUrl(null);
          return;
        }
        const blob = new Blob([record.buffer], { type: record.mimeType });
        objectUrl = URL.createObjectURL(blob);
        setBackgroundUrl(objectUrl);
      })();

      return () => {
        cancelled = true;
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      };
    }

    setBackgroundUrl(null);
  }, [settings.customBackground]);

  const handleAvatarExpression = useCallback(
    (command: AvatarExpressionCommand) => {
      if (command.emotion) {
        vrmControllerRef.current?.setEmotion(command.emotion);
      }
      if (command.gesture && command.gesture !== 'none') {
        vrmControllerRef.current?.playGesture(command.gesture);
      }
    },
    [],
  );

  const toolRegistry = useMemo(() => {
    const registry = new ToolRegistry([
      TAVILY_SEARCH_TOOL_NAME,
      AVATAR_EXPRESSION_TOOL_NAME,
    ]);
    registry.register(tavilySearchTool, true);
    registry.register(
      createAvatarExpressionTool((command) => {
        if (command.emotion) {
          vrmControllerRef.current?.setEmotion(command.emotion);
        }
        if (command.gesture && command.gesture !== 'none') {
          vrmControllerRef.current?.playGesture(command.gesture);
        }
      }),
      true,
    );
    return registry;
  }, []);

  const providers = useMemo(
    () => ({
      gemini: new GeminiLiveProvider(toolRegistry),
      fallback: new FallbackVoiceProvider(toolRegistry),
    }),
    [toolRegistry],
  );

  // Clean up provider on unmount
  useEffect(() => {
    return () => {
      void activeProviderRef.current?.disconnect();
    };
  }, []);

  const pushTranscript = useCallback(
    (event: TranscriptEvent, providerKind: ProviderKind) => {
      setMessages((prev) => {
        const next = [...prev];

        if (event.append && event.role !== 'system') {
          const last = next[next.length - 1];
          if (
            last &&
            last.role === event.role &&
            last.provider === providerKind &&
            Date.now() - last.timestamp < 5000
          ) {
            next[next.length - 1] = {
              ...last,
              text: `${last.text}${event.text}`,
              timestamp: Date.now(),
              isFinal: event.isFinal,
            };
            return next;
          }
        }

        // Replace interim user transcript with updated interim or final text
        if (event.role === 'user') {
          const last = next[next.length - 1];
          if (last && last.role === 'user' && !last.isFinal) {
            next[next.length - 1] = {
              ...last,
              text: event.text,
              isFinal: event.isFinal,
              timestamp: Date.now(),
            };
            return next;
          }
        }

        next.push({
          id: makeId(),
          role: event.role,
          text: event.text,
          timestamp: Date.now(),
          isFinal: event.isFinal,
          provider: providerKind,
          toolUsed: event.toolUsed,
        });

        // Keep transcript bounded for low-RAM devices
        return next.length > 80 ? next.slice(-80) : next;
      });
    },
    [],
  );

  const connectWithProvider = useCallback(
    async (kind: ProviderKind, overrideSettings?: AppSettings) => {
      const currentSettings = overrideSettings ?? settingsRef.current;
      setErrorBanner(null);

      // Disconnect any running provider first
      if (activeProviderRef.current) {
        await activeProviderRef.current.disconnect();
        activeProviderRef.current = null;
      }

      const provider = providers[kind];
      activeProviderRef.current = provider;

      const callbacks: VoiceProviderCallbacks = {
        onStateChange: (state) => {
          setAssistantState(state);
          setConnected(
            state === 'listening' ||
              state === 'thinking' ||
              state === 'speaking',
          );
        },
        onTranscript: (event) => {
          pushTranscript(event, kind);
        },
        onError: (msg) => {
          setErrorBanner(msg);
        },
        onToolActivity: (toolName, status) => {
          if (toolName === AVATAR_EXPRESSION_TOOL_NAME) return;
          setActiveTool(status === 'running' ? toolName : null);
        },
        onQuotaExceeded: (reason) => {
          if (
            kind === 'gemini' &&
            settingsRef.current.autoFallbackOnQuota &&
            getFallbackApiKey(settingsRef.current)
          ) {
            pushTranscript(
              {
                role: 'system',
                text: `Quota Gemini atteint (${reason}). Bascule automatique vers ${settingsRef.current.fallbackVendor.toUpperCase()}…`,
                isFinal: true,
              },
              kind,
            );
            setSettings((prev) => ({ ...prev, activeProvider: 'fallback' }));
            void connectWithProvider('fallback');
          } else {
            setErrorBanner(`Quota dépassé : ${reason}`);
            setAssistantState('error');
            setConnected(false);
          }
        },
      };

      try {
        setMuted(false);
        await provider.connect(currentSettings, callbacks);
        vrmControllerRef.current?.playGesture('wave');
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Erreur de connexion.';
        setErrorBanner(message);
        setConnected(false);
        setAssistantState('error');
        activeProviderRef.current = null;
        if (message.toLowerCase().includes('clé api')) {
          setSettingsOpen(true);
        }
      }
    },
    [providers, pushTranscript],
  );

  const handleToggleConnect = useCallback(async () => {
    if (connected || assistantState === 'connecting') {
      await activeProviderRef.current?.disconnect();
      activeProviderRef.current = null;
      setConnected(false);
      setMuted(false);
      setActiveTool(null);
      setAssistantState('idle');
      return;
    }
    await connectWithProvider(settings.activeProvider);
  }, [assistantState, connected, connectWithProvider, settings.activeProvider]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    activeProviderRef.current?.setMuted(nextMuted);
  }, [muted]);

  const handleToggleProvider = useCallback(async () => {
    const nextProvider: ProviderKind =
      settings.activeProvider === 'gemini' ? 'fallback' : 'gemini';
    const nextSettings: AppSettings = {
      ...settings,
      activeProvider: nextProvider,
    };
    setSettings(nextSettings);
    if (connected) {
      await connectWithProvider(nextProvider, nextSettings);
    }
  }, [connected, connectWithProvider, settings]);

  const handleSendText = useCallback(async (text: string) => {
    try {
      setErrorBanner(null);
      await activeProviderRef.current?.sendText(text);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Impossible d’envoyer le message.',
      );
    }
  }, []);

  const handleImportVrm = useCallback(async (file: File) => {
    try {
      setErrorBanner(null);
      const buffer = await file.arrayBuffer();
      await vrmControllerRef.current?.loadVrmFromBuffer(buffer.slice(0), file.name);
      await saveCustomVrm(file.name, buffer);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? `Erreur VRM : ${err.message}`
          : 'Impossible de charger ce fichier .vrm.',
      );
    }
  }, []);

  const handleResetVrm = useCallback(async () => {
    await clearCustomVrm().catch(() => undefined);
    vrmControllerRef.current?.useFallbackAvatar();
  }, []);

  const handleImportBackground = useCallback(async (file: File) => {
    try {
      setErrorBanner(null);
      const meta = await saveCustomBackground(file);
      const updated = await listCustomBackgrounds();
      setCustomBackgrounds(updated);
      setSettings((prev) => ({
        ...prev,
        customBackground: `idb:${meta.id}`,
      }));
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? `Erreur fond : ${err.message}`
          : 'Impossible d’importer cette image de fond.',
      );
    }
  }, []);

  const handleDeleteBackground = useCallback(async (id: string) => {
    await deleteCustomBackground(id).catch(() => undefined);
    const updated = await listCustomBackgrounds();
    setCustomBackgrounds(updated);
    setSettings((prev) =>
      prev.customBackground === `idb:${id}`
        ? { ...prev, customBackground: '' }
        : prev,
    );
  }, []);

  const handleResetSettings = useCallback(() => {
    const defaults = resetStoredSettings();
    setSettings(defaults);
  }, []);

  const getOutputVolume = useCallback(() => {
    return activeProviderRef.current?.getOutputVolume() ?? 0;
  }, []);

  return (
    <main className={`app-shell theme-${settings.backgroundTheme}`}>
      {backgroundUrl && (
        <div
          className="custom-bg-layer"
          style={{ backgroundImage: `url("${backgroundUrl}")` }}
        >
          <div
            className="custom-bg-dim"
            style={{ opacity: settings.backgroundDim }}
          />
        </div>
      )}
      <header className="top-hud">
        <div className="brand-pill">
          <span className="brand-dot" />
          <span>{settings.assistantName || 'Risu'}</span>
        </div>

        <div className={`status-pill state-${assistantState}`}>
          <span className="status-dot" />
          <span>{STATE_LABELS[assistantState]}</span>
        </div>
      </header>

      {errorBanner && (
        <div
          className="floating-banner error"
          role="alert"
          onClick={() => setErrorBanner(null)}
        >
          <AlertCircle size={16} />
          <span>{errorBanner}</span>
        </div>
      )}

      {!errorBanner && activeTool && (
        <div className="floating-banner tool" role="status">
          <Globe size={16} />
          <span>Recherche en cours ({activeTool})…</span>
        </div>
      )}

      <AvatarCanvas
        assistantState={assistantState}
        ecoMode={settings.ecoMode}
        getVolume={getOutputVolume}
        controllerRef={vrmControllerRef}
        onAvatarStatus={setAvatarInfo}
        onVrmFileDropped={(file) => void handleImportVrm(file)}
        onBackgroundFileDropped={(file) => void handleImportBackground(file)}
      />

      <TranscriptDrawer
        open={drawerOpen}
        messages={messages}
        connected={connected}
        assistantName={settings.assistantName || 'Risu'}
        onClose={() => setDrawerOpen(false)}
        onClear={() => setMessages([])}
        onSendText={(text) => void handleSendText(text)}
      />

      <ControlBar
        connected={connected}
        connecting={assistantState === 'connecting'}
        muted={muted}
        state={assistantState}
        activeProvider={settings.activeProvider}
        drawerOpen={drawerOpen}
        onToggleConnect={() => void handleToggleConnect()}
        onToggleMute={handleToggleMute}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleProvider={() => void handleToggleProvider()}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        avatarLabel={avatarInfo.label}
        avatarSource={avatarInfo.source}
        publicBackgrounds={publicBackgrounds}
        customBackgrounds={customBackgrounds}
        onClose={() => setSettingsOpen(false)}
        onChange={setSettings}
        onImportVrm={(file) => void handleImportVrm(file)}
        onResetVrm={() => void handleResetVrm()}
        onImportBackground={(file) => void handleImportBackground(file)}
        onDeleteBackground={(id) => void handleDeleteBackground(id)}
        onResetSettings={handleResetSettings}
        onPreviewExpression={handleAvatarExpression}
      />
    </main>
  );
}
