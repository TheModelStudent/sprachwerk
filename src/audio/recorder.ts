/**
 * MediaRecorder wrapper for shadowing (SPEC §3.6.3).
 *
 * Two things this file is careful about:
 *
 * 1. The microphone stream is stopped explicitly on every path, including error
 *    paths. A live stream leaves the browser's recording indicator on, and an
 *    app that appears to be listening when it is not is not acceptable.
 *
 * 2. The waveform is captured DURING recording from an AnalyserNode, not decoded
 *    afterwards. Decoding a blob to draw it would mean holding the whole clip in
 *    memory twice and would not work at all while recording is in progress —
 *    and a live waveform is the point of the feature.
 */

export interface RecorderHandle {
  stop: () => Promise<RecordingResult>;
  cancel: () => void;
  /** Current peak, 0..1, for a live meter. */
  level: () => number;
  /** Peaks captured so far. */
  peaks: () => number[];
}

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  peaks: number[];
}

export function isRecordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  );
}

/** Picks a container the browser will actually produce. Safari and Chrome differ. */
function pickMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

const PEAK_INTERVAL_MS = 50;

export async function startRecording(): Promise<RecorderHandle> {
  if (!isRecordingSupported()) throw new Error('Recording is not supported here.');

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

  // Everything below can throw; the stream must not outlive a failure.
  let context: AudioContext | undefined;
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const releaseStream = (): void => {
    for (const track of stream.getTracks()) track.stop();
    void context?.close().catch(() => undefined);
    if (timer !== undefined) clearInterval(timer);
  };

  try {
    const mimeType = pickMimeType();
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Uint8Array(analyser.fftSize);

    const peaks: number[] = [];
    let current = 0;

    const sample = (): void => {
      analyser.getByteTimeDomainData(buffer);
      let peak = 0;
      for (const value of buffer) {
        // 128 is silence in unsigned 8-bit PCM.
        const amplitude = Math.abs(value - 128) / 128;
        if (amplitude > peak) peak = amplitude;
      }
      current = peak;
      peaks.push(peak);
    };
    timer = setInterval(sample, PEAK_INTERVAL_MS);

    const chunks: BlobPart[] = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });

    const startedAt = performance.now();
    recorder.start(100);

    const activeRecorder = recorder;
    return {
      level: () => current,
      peaks: () => [...peaks],
      cancel: () => {
        if (activeRecorder.state !== 'inactive') activeRecorder.stop();
        releaseStream();
      },
      stop: () =>
        new Promise<RecordingResult>((resolve) => {
          activeRecorder.addEventListener(
            'stop',
            () => {
              releaseStream();
              resolve({
                blob: new Blob(chunks, { type: activeRecorder.mimeType || 'audio/webm' }),
                mimeType: activeRecorder.mimeType || 'audio/webm',
                durationMs: performance.now() - startedAt,
                peaks: [...peaks],
              });
            },
            { once: true },
          );
          if (activeRecorder.state !== 'inactive') activeRecorder.stop();
        }),
    };
  } catch (error) {
    releaseStream();
    throw error;
  }
}

/**
 * Downsamples the captured peaks to a fixed number of bars. Recordings differ in
 * length and the waveform has a fixed width, so this is what makes two takes of
 * the same sentence visually comparable in "Then vs Now".
 */
export function resamplePeaks(peaks: readonly number[], bars = 64): number[] {
  if (peaks.length === 0) return new Array<number>(bars).fill(0);
  const out: number[] = [];
  const step = peaks.length / bars;
  for (let i = 0; i < bars; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = from; j < to && j < peaks.length; j++) {
      peak = Math.max(peak, peaks[j] ?? 0);
    }
    out.push(peak);
  }
  return out;
}
