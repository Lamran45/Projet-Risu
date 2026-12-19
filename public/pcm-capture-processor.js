/**
 * AudioWorkletProcessor that captures mono Float32 audio from the microphone,
 * linearly downsamples it to 16 kHz Int16 PCM, and posts chunks (~100 ms / 1600 samples)
 * to the main thread for Gemini Live API streaming.
 */
const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100 ms at 16 kHz

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Int16Array(CHUNK_SAMPLES);
    this._writeIndex = 0;
    this._resamplePos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channelData = input[0];
    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    while (this._resamplePos < channelData.length) {
      const idx = Math.floor(this._resamplePos);
      const nextIdx = Math.min(idx + 1, channelData.length - 1);
      const frac = this._resamplePos - idx;
      const sample =
        channelData[idx] * (1 - frac) + channelData[nextIdx] * frac;

      const clamped = Math.max(-1, Math.min(1, sample));
      this._buffer[this._writeIndex++] =
        clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this._writeIndex >= CHUNK_SAMPLES) {
        const chunk = this._buffer.slice();
        this.port.postMessage(chunk.buffer, [chunk.buffer]);
        this._writeIndex = 0;
      }

      this._resamplePos += ratio;
    }

    this._resamplePos -= channelData.length;
    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
