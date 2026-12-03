/**
 * Web Speech recognition wrapper (SPEC §3.6.5).
 *
 * This is the least trustworthy thing in the app and the file says so out loud.
 * Browser ASR is trained on fluent native speech, it silently corrects toward
 * plausible words, and it is not available at all in several browsers. A
 * "pronunciation score" from it is an estimate of how well one particular
 * speech engine coped, not a measurement of how well you spoke.
 *
 * The brief is explicit that this must never discourage with a fake score, so
 * everything here is built to under-claim: `support()` reports honestly, results
 * carry the engine's own confidence, and the caller is expected to present the
 * output as evidence rather than as a mark.
 */

/** Neither name is in lib.dom for every TS version, so this is the shape we use. */
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<
    ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }
  >;
}

type RecognitionConstructor = new () => RecognitionLike;

function constructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export type AsrSupport = 'ok' | 'unsupported';

export function asrSupport(): AsrSupport {
  return constructor() ? 'ok' : 'unsupported';
}

export const ASR_UNSUPPORTED_NOTE =
  'This browser has no speech recognition. Chrome and Edge support it; Firefox and Safari currently do not. Everything else in this module works without it.';

export interface AsrResult {
  transcript: string;
  /** The engine's own confidence, 0..1. Frequently 0 even on a good result. */
  confidence: number;
  alternatives: string[];
}

export interface AsrHandle {
  stop: () => void;
  abort: () => void;
}

export interface ListenOptions {
  onResult: (result: AsrResult) => void;
  onError: (message: string) => void;
  onEnd?: () => void;
  /** Interim transcripts, for showing that something is being heard. */
  onInterim?: (text: string) => void;
}

const ERROR_MESSAGES: Record<string, string> = {
  'no-speech': 'Nothing was heard. Check the microphone and try again.',
  'audio-capture': 'No microphone available.',
  'not-allowed': 'Microphone access was denied. Allow it in the browser’s site settings.',
  'service-not-allowed': 'The browser blocked its speech service.',
  network: 'The speech service needs a network connection, and this app runs offline by design.',
  aborted: '',
};

/**
 * Listens once and reports the best transcript. `lang` is fixed to de-DE: asking
 * an English recogniser to score German pronunciation would produce noise that
 * looks like a measurement.
 */
export function listenOnce(options: ListenOptions): AsrHandle | null {
  const Recognition = constructor();
  if (!Recognition) {
    options.onError(ASR_UNSUPPORTED_NOTE);
    return null;
  }

  const recognition = new Recognition();
  recognition.lang = 'de-DE';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;

  recognition.onresult = (event) => {
    const last = event.results[event.results.length - 1];
    if (!last) return;
    const best = last[0];
    if (!best) return;

    if (!last.isFinal) {
      options.onInterim?.(best.transcript);
      return;
    }

    const alternatives: string[] = [];
    for (let i = 1; i < last.length; i++) {
      const alternative = last[i];
      if (alternative) alternatives.push(alternative.transcript);
    }
    options.onResult({
      transcript: best.transcript,
      confidence: best.confidence,
      alternatives,
    });
  };

  recognition.onerror = (event) => {
    const message = ERROR_MESSAGES[event.error] ?? `Speech recognition failed (${event.error}).`;
    if (message) options.onError(message);
  };

  recognition.onend = () => options.onEnd?.();

  try {
    recognition.start();
  } catch {
    options.onError('Speech recognition could not start. It may already be running.');
    return null;
  }

  return {
    stop: () => recognition.stop(),
    abort: () => recognition.abort(),
  };
}
