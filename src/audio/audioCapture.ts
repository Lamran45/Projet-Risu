export interface AudioCaptureOptions {
  onPcmChunk: (chunk: Int16Array) => void;
  onError?: (error: Error) => void;
}

/**
 * Captures mono microphone audio via AudioWorklet, downsampled to 16 kHz Int16 PCM.
 * Enables browser echo cancellation / noise suppression for hands-free barge-in.
 */
export class AudioCapture {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private muted = false;
  private running = false;

  async start(options: AudioCaptureOptions): Promise<void> {
    if (this.running) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Le microphone n’est pas disponible (vérifie HTTPS ou localhost).',
      );
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const audioContext = new AudioContext();
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    try {
      await audioContext.audioWorklet.addModule('/pcm-capture-processor.js');
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      await audioContext.close().catch(() => undefined);
      throw new Error(
        `Impossible de charger le processeur audio: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const sourceNode = audioContext.createMediaStreamSource(stream);
    const workletNode = new AudioWorkletNode(
      audioContext,
      'pcm-capture-processor',
    );

    // Keep the worklet graph alive without playing mic back to speakers
    const silentGain = audioContext.createGain();
    silentGain.gain.value = 0;

    workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (this.muted || !this.running) return;
      if (event.data instanceof ArrayBuffer) {
        options.onPcmChunk(new Int16Array(event.data));
      }
    };

    workletNode.onprocessorerror = () => {
      options.onError?.(new Error('Erreur du processeur audio microphone.'));
    };

    sourceNode.connect(workletNode);
    workletNode.connect(silentGain);
    silentGain.connect(audioContext.destination);

    this.stream = stream;
    this.audioContext = audioContext;
    this.sourceNode = sourceNode;
    this.workletNode = workletNode;
    this.running = true;
    this.muted = false;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  isMuted(): boolean {
    return this.muted;
  }

  async stop(): Promise<void> {
    this.running = false;
    try {
      this.workletNode?.port.close();
      this.workletNode?.disconnect();
      this.sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.audioContext) {
      await this.audioContext.close().catch(() => undefined);
    }
    this.workletNode = null;
    this.sourceNode = null;
    this.stream = null;
    this.audioContext = null;
  }
}
