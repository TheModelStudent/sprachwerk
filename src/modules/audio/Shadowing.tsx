/**
 * Shadowing (SPEC §3.6.3).
 *
 * Hear the model, say it back, then hear both one after the other. The back-to-
 * back playback is the whole mechanism: you cannot hear your own accent while
 * producing it, but you can hear it immediately after the model.
 *
 * "Then vs Now" is the reason takes are kept rather than discarded. Progress in
 * pronunciation is slow enough to be invisible day to day, and the honest way to
 * show it is your own first attempt against your latest — not a score.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadSentences } from '../../content/load';
import { db } from '../../db/schema';
import { recordDrillAttempt } from '../../srs/drillLog';
import { prosodyMarks } from '../../engine/pronunciation';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, speak } from '../../audio/tts';
import { isRecordingSupported, resamplePeaks, startRecording, type RecorderHandle } from '../../audio/recorder';
import { VoiceWarning } from '../../components/VoiceWarning';
import { Prosody } from './Prosody';
import type { Recording, Sentence } from '../../types';

function Waveform({
  peaks,
  live = false,
  label,
}: {
  peaks: readonly number[];
  live?: boolean;
  label?: string;
}) {
  const bars = useMemo(() => resamplePeaks(peaks, 64), [peaks]);
  return (
    <div>
      {label && <p className="mb-1 font-mono text-2xs text-ink-600">{label}</p>}
      <div className="flex h-12 items-center gap-px" aria-hidden>
        {bars.map((peak, index) => (
          <div
            key={index}
            className={`flex-1 rounded-full ${live ? 'bg-almost' : 'bg-ink-500'}`}
            style={{ height: `${Math.max(3, peak * 100)}%` }}
          />
        ))}
      </div>
    </div>
  );
}

function useTakes(refId: string, nonce: number) {
  const [takes, setTakes] = useState<Recording[]>([]);
  useEffect(() => {
    let cancelled = false;
    void db.recordings
      .where('refId')
      .equals(refId)
      .sortBy('ts')
      .then((rows) => {
        if (!cancelled) setTakes(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [refId, nonce]);
  return takes;
}

export function ShadowingPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const sentences = useMemo(() => loadSentences(), []);
  const [index, setIndex] = useState(0);
  const [recorder, setRecorder] = useState<RecorderHandle | null>(null);
  const [livePeaks, setLivePeaks] = useState<number[]>([]);
  const [latest, setLatest] = useState<{ url: string; peaks: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [comparing, setComparing] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  const sentence: Sentence | undefined = sentences[index];
  const refId = sentence?.id ?? '';
  const takes = useTakes(refId, nonce);
  const marks = useMemo(() => (sentence ? prosodyMarks(sentence.de) : []), [sentence]);

  useEffect(() => {
    setLatest(null);
    setError(null);
    setComparing(false);
  }, [index]);

  // Revoking the previous object URL matters: a session of fifty takes otherwise
  // pins fifty blobs in memory for as long as the tab is open.
  useEffect(() => {
    return () => {
      if (latest) URL.revokeObjectURL(latest.url);
    };
  }, [latest]);

  useEffect(() => () => cancelSpeech(), []);

  const playModel = useCallback(() => {
    if (sentence) speak(sentence.de, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
  }, [sentence, settings.ttsVoiceURI, settings.ttsRate]);

  // Live meter while recording.
  useEffect(() => {
    if (!recorder) return;
    const timer = setInterval(() => setLivePeaks(recorder.peaks()), 80);
    return () => clearInterval(timer);
  }, [recorder]);

  const start = async (): Promise<void> => {
    setError(null);
    try {
      const handle = await startRecording();
      setRecorder(handle);
      setLivePeaks([]);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow it in the browser’s site settings.'
          : 'Could not start recording.',
      );
    }
  };

  const stop = async (): Promise<void> => {
    if (!recorder || !sentence) return;
    const result = await recorder.stop();
    setRecorder(null);

    const record: Omit<Recording, 'id'> = {
      refId: sentence.id,
      ts: Date.now(),
      blob: result.blob,
      mimeType: result.mimeType,
      durationMs: result.durationMs,
      peaks: resamplePeaks(result.peaks, 64),
    };
    await db.recordings.add(record as Recording);
    setLatest({ url: URL.createObjectURL(result.blob), peaks: record.peaks });
    setNonce((value) => value + 1);

    void recordDrillAttempt({
      ts: Date.now(),
      module: 'audio',
      drill: 'shadow',
      itemId: `shadow:${sentence.id}`,
      skillTags: [],
      // Shadowing has no right answer to grade against — the value is in the
      // comparison, and inventing a score would be exactly the fake number the
      // brief rules out. Recorded as an attempt so the count is real.
      correct: true,
      score: 1,
      answer: '(recorded)',
      expected: sentence.de,
      latencyMs: Math.round(result.durationMs),
    });
  };

  /** Model, then your take, back to back. */
  const compare = useCallback((): void => {
    if (!sentence || !latest) return;
    setComparing(true);
    speak(sentence.de, {
      voiceURI: settings.ttsVoiceURI,
      rate: settings.ttsRate,
      onEnd: () => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
      },
    });
  }, [sentence, latest, settings.ttsVoiceURI, settings.ttsRate]);

  useHotkeys({
    ' ': () => playModel(),
    r: () => (recorder ? void stop() : void start()),
    c: () => compare(),
    Escape: () => navigate('/audio'),
    ArrowRight: () => setIndex((value) => Math.min(sentences.length - 1, value + 1)),
    ArrowLeft: () => setIndex((value) => Math.max(0, value - 1)),
  });

  if (!sentence) return null;

  const oldest = takes[0];
  const newest = takes.length > 1 ? takes[takes.length - 1] : undefined;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/audio')} className="hover:text-ink-300">
          ← Audio <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {index + 1} / {sentences.length} · {takes.length} take
          {takes.length === 1 ? '' : 's'}
        </span>
      </div>

      <VoiceWarning />

      <div className="mb-5 rounded-lg border border-ink-700 bg-ink-900 p-5">
        <Prosody sentence={sentence.de} marks={marks} />
        <p className="mt-3 border-t border-ink-800 pt-3 text-sm text-ink-400">{sentence.en}</p>
      </div>

      {!isRecordingSupported() && (
        <p className="mb-4 rounded-lg border border-almost/40 bg-almost/10 p-4 text-2xs text-almost">
          This browser cannot record audio. Everything else on this screen still works.
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-lg border border-bad/40 bg-bad/10 p-4 text-2xs text-bad">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={playModel} className="btn flex-1 justify-center">
          ▶ Model <span className="kbd">space</span>
        </button>
        <button
          type="button"
          onClick={() => (recorder ? void stop() : void start())}
          disabled={!isRecordingSupported()}
          className={`flex-1 justify-center disabled:opacity-40 ${recorder ? 'btn border-bad text-bad' : 'btn-primary'}`}
        >
          {recorder ? '■ Stop' : '● Record'} <span className="kbd">r</span>
        </button>
        <button
          type="button"
          onClick={compare}
          disabled={!latest}
          className="btn flex-1 justify-center disabled:opacity-40"
        >
          ⇄ Compare <span className="kbd">c</span>
        </button>
      </div>

      {recorder && (
        <div className="mt-4 rounded-lg border border-almost/40 bg-ink-900 p-4">
          <Waveform peaks={livePeaks} live label="recording…" />
        </div>
      )}

      {latest && !recorder && (
        <div className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <Waveform peaks={latest.peaks} label="your take" />
          <audio
            ref={audioRef}
            src={latest.url}
            onEnded={() => setComparing(false)}
            className="mt-3 w-full"
            controls
          />
          {comparing && (
            <p className="mt-2 font-mono text-2xs text-almost">model → you</p>
          )}
        </div>
      )}

      {oldest && newest && (
        <section className="mt-6 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <h2 className="mb-1 text-sm text-ink-100">Then vs Now</h2>
          <p className="mb-4 text-2xs text-ink-500">
            Your first take against your most recent, on the same sentence. No score — listen and
            judge for yourself.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <ThenNow take={oldest} label={`first · ${new Date(oldest.ts).toLocaleDateString()}`} />
            <ThenNow take={newest} label={`latest · ${new Date(newest.ts).toLocaleDateString()}`} />
          </div>
        </section>
      )}

      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={() => setIndex((value) => Math.max(0, value - 1))}
          className="btn flex-1 justify-center text-2xs"
        >
          ← Previous
        </button>
        <button
          type="button"
          onClick={() => setIndex((value) => Math.min(sentences.length - 1, value + 1))}
          className="btn flex-1 justify-center text-2xs"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

function ThenNow({ take, label }: { take: Recording; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(take.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [take]);

  return (
    <div>
      <Waveform peaks={take.peaks} label={label} />
      {url && <audio src={url} controls className="mt-2 w-full" />}
    </div>
  );
}
