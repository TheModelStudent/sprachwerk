/**
 * Web Speech API wrapper (SPEC §3.6 requirement 1).
 *
 * No network, no keys: the voices are whatever the OS already has installed.
 * That is the whole reason this file is careful — a German voice is not
 * guaranteed to exist, and an app that silently speaks German text with an
 * English voice teaches wrong pronunciation, which is worse than silence. So
 * `voiceStatus()` reports what is actually available and the UI says so.
 *
 * Rate is clamped to 0.6-1.4. Below 0.6 most engines distort into something that
 * is no longer a model of the language; above 1.4 the boundary events that drive
 * word highlighting stop arriving reliably.
 */

export const MIN_RATE = 0.6;
export const MAX_RATE = 1.4;

export interface VoiceOption {
  uri: string;
  name: string;
  lang: string;
  localService: boolean;
  /** True for de-*, which is the only kind this app should be speaking with. */
  german: boolean;
}

export function isSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function toOption(voice: SpeechSynthesisVoice): VoiceOption {
  return {
    uri: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
    localService: voice.localService,
    german: voice.lang.toLowerCase().startsWith('de'),
  };
}

/**
 * Voices load asynchronously in most browsers and `getVoices()` returns [] on
 * the first call. Resolves once they arrive, or after a short timeout.
 */
export function loadVoices(timeoutMs = 2000): Promise<VoiceOption[]> {
  if (!isSupported()) return Promise.resolve([]);
  const synth = window.speechSynthesis;

  const collect = (): VoiceOption[] =>
    synth
      .getVoices()
      .map(toOption)
      .sort(
        (a, b) =>
          Number(b.german) - Number(a.german) ||
          Number(b.localService) - Number(a.localService) ||
          a.name.localeCompare(b.name),
      );

  const immediate = collect();
  if (immediate.length > 0) return Promise.resolve(immediate);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      synth.removeEventListener('voiceschanged', onChange);
      resolve(collect());
    }, timeoutMs);
    const onChange = (): void => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', onChange);
      resolve(collect());
    };
    synth.addEventListener('voiceschanged', onChange);
  });
}

export function germanVoices(voices: readonly VoiceOption[]): VoiceOption[] {
  return voices.filter((voice) => voice.german);
}

/**
 * Picks the best German voice: a locally installed de-DE voice beats a remote
 * one (no network at runtime is a hard constraint), and de-DE beats de-AT/de-CH
 * because the whole curriculum is Hochdeutsch.
 */
export function bestGermanVoice(voices: readonly VoiceOption[]): VoiceOption | undefined {
  const german = germanVoices(voices);
  if (german.length === 0) return undefined;
  const score = (voice: VoiceOption): number =>
    (voice.lang.toLowerCase().startsWith('de-de') ? 2 : 0) + (voice.localService ? 1 : 0);
  return [...german].sort((a, b) => score(b) - score(a))[0];
}

export type VoiceHealth = 'ok' | 'no-german-voice' | 'unsupported';

export interface VoiceStatus {
  health: VoiceHealth;
  voices: VoiceOption[];
  german: VoiceOption[];
  /** Plain-language remedy, OS-specific where we can tell. */
  remedy?: string;
}

function platformRemedy(): string {
  const platform =
    typeof navigator === 'undefined' ? '' : `${navigator.userAgent} ${navigator.platform ?? ''}`;
  if (/Mac|iPhone|iPad/i.test(platform)) {
    return 'macOS: System Settings → Accessibility → Spoken Content → System Voice → Manage Voices, then add a German voice (Anna or Petra). iOS: Settings → Accessibility → Spoken Content → Voices → German.';
  }
  if (/Windows/i.test(platform)) {
    return 'Windows: Settings → Time & Language → Language & Region → Add a language → Deutsch, and tick "Text-to-speech" under Language options.';
  }
  if (/Android/i.test(platform)) {
    return 'Android: Settings → System → Languages & input → Text-to-speech output → install the German voice data.';
  }
  if (/Linux|X11/i.test(platform)) {
    return 'Linux: install a German speech-dispatcher voice, e.g. `sudo apt install espeak-ng-data` or a MBROLA German voice, then restart the browser.';
  }
  return 'Install a German (de-DE) system voice in your operating system’s speech settings, then restart the browser.';
}

export async function voiceStatus(): Promise<VoiceStatus> {
  if (!isSupported()) {
    return {
      health: 'unsupported',
      voices: [],
      german: [],
      remedy:
        'This browser has no Web Speech API. Firefox and Chrome on desktop both support it; Safari does too.',
    };
  }
  const voices = await loadVoices();
  const german = germanVoices(voices);
  if (german.length === 0) {
    return { health: 'no-german-voice', voices, german, remedy: platformRemedy() };
  }
  return { health: 'ok', voices, german };
}

export function clampRate(rate: number): number {
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}

export interface SpeakOptions {
  voiceURI?: string | null;
  rate?: number;
  pitch?: number;
  /**
   * Fires per word with the character offset into `text`. This is what drives
   * audio+text sync highlighting. Not all engines emit it — treat its absence as
   * "no highlighting", never as an error.
   */
  onBoundary?: (charIndex: number, charLength: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export function cancel(): void {
  if (isSupported()) window.speechSynthesis.cancel();
}

export function isSpeaking(): boolean {
  return isSupported() && window.speechSynthesis.speaking;
}

/** Speaks German. Cancels anything already speaking so Space-to-replay is instant. */
export function speak(text: string, options: SpeakOptions = {}): void {
  if (!isSupported() || text.trim().length === 0) return;
  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = clampRate(options.rate ?? 1);
  utterance.pitch = options.pitch ?? 1;

  const voices = synth.getVoices();
  const chosen = options.voiceURI
    ? voices.find((voice) => voice.voiceURI === options.voiceURI)
    : undefined;
  const fallback = bestGermanVoice(voices.map(toOption));
  const resolved =
    chosen ?? (fallback ? voices.find((voice) => voice.voiceURI === fallback.uri) : undefined);
  if (resolved) utterance.voice = resolved;

  if (options.onBoundary) {
    utterance.addEventListener('boundary', (event) => {
      // charLength is not implemented everywhere; 0 is a usable default because
      // the caller matches on the start offset.
      options.onBoundary?.(event.charIndex, event.charLength ?? 0);
    });
  }
  if (options.onStart) utterance.addEventListener('start', () => options.onStart?.());
  if (options.onEnd) utterance.addEventListener('end', () => options.onEnd?.());
  if (options.onError) {
    utterance.addEventListener('error', (event) => options.onError?.(event.error));
  }

  synth.speak(utterance);
}

/** Speaks at 60% of the configured rate, for the dictation slow-replay key. */
export function speakSlowly(text: string, options: SpeakOptions = {}): void {
  speak(text, { ...options, rate: clampRate((options.rate ?? 1) * 0.6) });
}
