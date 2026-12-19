import { int16ToFloat32 } from './pcmUtils';

const OUTPUT_SAMPLE_RATE = 24000;

/**
 * Plays streamed 24 kHz mono Int16 PCM chunks with gapless scheduling
 * and exposes an RMS volume value [0..1] via AnalyserNode for avatar lip-sync.
 */
export class AudioPlayback {
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timeDomainData = new Uint8Array(128);
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private onIdleCallback: (() => void) | null = null;
  private idleTimer: number | null = null;

  setOnIdle(callback: (() => void) | null): void {
    this.onIdleCallback = callback;
  }

  ensureContext(): AudioContext {
    if (!this.audioContext || this.audioContext.state === 'closed') {
      const ctx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      analyser.connect(ctx.destination);

      this.audioContext = ctx;
      this.analyser = analyser;
      this.timeDomainData = new Uint8Array(analyser.fftSize);
      this.nextStartTime = ctx.currentTime;
    }

    if (this.audioContext.state === 'suspended') {
      void this.audioContext.resume();
    }
    return this.audioContext;
  }

  enqueuePcm24k(samples: Int16Array): void {
    if (samples.length === 0) return;

    const ctx = this.ensureContext();
    if (!this.analyser) return;

    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    const floatData = int16ToFloat32(samples);
    const buffer = ctx.createBuffer(1, floatData.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(floatData, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);

    const startTime = Math.max(ctx.currentTime + 0.015, this.nextStartTime);
    this.nextStartTime = startTime + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.scheduleIdleNotify();
      }
    };

    source.start(startTime);
  }

  private scheduleIdleNotify(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (this.activeSources.size === 0) {
        this.onIdleCallback?.();
      }
    }, 120);
  }

  /** Immediately stop all scheduled audio (used for barge-in / interruption). */
  interrupt(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.nextStartTime = this.audioContext.currentTime;
    }
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  /** Normalized RMS amplitude in [0..1] for lip-sync animation. */
  getVolume(): number {
    if (!this.analyser || this.activeSources.size === 0) {
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.timeDomainData);
    let sumSq = 0;
    const len = this.timeDomainData.length;
    for (let i = 0; i < len; i++) {
      const normalized = (this.timeDomainData[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / len);
    // Boost speech range subtly and clamp
    return Math.min(1, rms * 3.8);
  }

  async dispose(): Promise<void> {
    this.interrupt();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      await this.audioContext.close().catch(() => undefined);
    }
    this.audioContext = null;
    this.analyser = null;
  }
}
