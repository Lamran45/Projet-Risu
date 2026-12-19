import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type { AssistantState } from '../types/assistant';
import {
  VrmSceneController,
  type AvatarStatusCallback,
} from '../avatar/vrmScene';
import { loadCustomVrm } from '../storage/vrmStorage';

interface AvatarCanvasProps {
  assistantState: AssistantState;
  ecoMode: boolean;
  getVolume: () => number;
  controllerRef: React.MutableRefObject<VrmSceneController | null>;
  onAvatarStatus: AvatarStatusCallback;
  onVrmFileDropped: (file: File) => void;
  onBackgroundFileDropped?: (file: File) => void;
}

const IMAGE_FILE_RE = /\.(jpe?g|png|webp|gif|avif|svg)$/i;

export function AvatarCanvas({
  assistantState,
  ecoMode,
  getVolume,
  controllerRef,
  onAvatarStatus,
  onVrmFileDropped,
  onBackgroundFileDropped,
}: AvatarCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const volumeGetterRef = useRef(getVolume);
  const statusCbRef = useRef(onAvatarStatus);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    volumeGetterRef.current = getVolume;
  }, [getVolume]);

  useEffect(() => {
    statusCbRef.current = onAvatarStatus;
  }, [onAvatarStatus]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const controller = new VrmSceneController({
      container,
      ecoMode,
      getVolume: () => volumeGetterRef.current(),
      onStatusChange: (info) => statusCbRef.current(info),
    });
    controllerRef.current = controller;

    // Load order: 1) custom IndexedDB VRM -> 2) /avatar.vrm in public/ -> 3) fallback avatar
    let cancelled = false;
    void (async () => {
      try {
        try {
          const stored = await loadCustomVrm();
          if (stored && !cancelled) {
            await controller.loadVrmFromBuffer(stored.buffer, stored.name);
            return;
          }
        } catch {
          // Ignore corrupted IndexedDB record
        }

        try {
          const head = await fetch('/avatar.vrm', { method: 'HEAD' });
          if (head.ok && !cancelled) {
            await controller.loadVrmFromUrl('/avatar.vrm', 'avatar.vrm');
            return;
          }
        } catch {
          // No default public/avatar.vrm
        }

        if (!cancelled) {
          controller.useFallbackAvatar();
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setAssistantState(assistantState);
  }, [assistantState, controllerRef]);

  useEffect(() => {
    controllerRef.current?.setEcoMode(ecoMode);
  }, [ecoMode, controllerRef]);

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setDragging(false);
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    const vrmFile = files.find((f) => f.name.toLowerCase().endsWith('.vrm'));
    if (vrmFile) {
      onVrmFileDropped(vrmFile);
      return;
    }
    const imgFile = files.find(
      (f) => f.type.startsWith('image/') || IMAGE_FILE_RE.test(f.name),
    );
    if (imgFile && onBackgroundFileDropped) {
      onBackgroundFileDropped(imgFile);
    }
  };

  return (
    <div
      className="avatar-stage"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={containerRef} className="avatar-canvas-container" />
      {loading && (
        <div className="avatar-loading" role="status" aria-live="polite">
          <div className="avatar-spinner" />
          <span>Chargement de l’avatar…</span>
        </div>
      )}
      {dragging && (
        <div className="drop-overlay">
          <div className="drop-card">
            <Upload size={36} />
            <p>Dépose ton fichier .vrm ou une image de fond ici</p>
          </div>
        </div>
      )}
    </div>
  );
}
