/**
 * Pronunciation check (SPEC §3.6.5).
 *
 * The brief: "Be explicit in the UI that this is approximate and
 * browser-dependent; never let it discourage me with a fake score." So there is
 * no score on this screen. What it shows is which words the recogniser did and
 * did not get, and — where the substitution is a known German sound contrast —
 * which contrast it points at.
 *
 * That framing is not modesty, it is accuracy. Browser ASR is trained on fluent
 * native speech and corrects toward plausible words; a word it missed may mean
 * you mispronounced it, or may mean the engine was guessing. Reporting the
 * evidence lets you decide, and a percentage would hide the difference.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadSentences } from '../../content/load';
import { prosodyMarks, scoreTranscript, type TranscriptScore } from '../../engine/pronunciation';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { asrSupport, ASR_UNSUPPORTED_NOTE, listenOnce, type AsrHandle } from '../../audio/asr';
import { cancel as cancelSpeech, speak } from '../../audio/tts';
import { VoiceWarning } from '../../components/VoiceWarning';
import { Prosody } from './Prosody';

export function PronunciationPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const sentences = useMemo(() => loadSentences(), []);
  const [index, setIndex] = useState(0);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [result, setResult] = useState<{ transcript: string; score: TranscriptScore } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handleRef = useRef<AsrHandle | null>(null);

  const sentence = sentences[index];
  const marks = useMemo(() => (sentence ? prosodyMarks(sentence.de) : []), [sentence]);
  const supported = asrSupport() === 'ok';

  useEffect(() => {
    setResult(null);
    setInterim('');
    setError(null);
  }, [index]);

  useEffect(
    () => () => {
      handleRef.current?.abort();
      cancelSpeech();
    },
    [],
  );

  const playModel = useCallback(() => {
    if (sentence) speak(sentence.de, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });
  }, [sentence, settings.ttsVoiceURI, settings.ttsRate]);

  const listen = useCallback((): void => {
    if (!sentence || listening) return;
    setResult(null);
    setInterim('');
    setError(null);
    setListening(true);

    handleRef.current = listenOnce({
      onInterim: setInterim,
      onError: (message) => {
        setError(message);
        setListening(false);
      },
      onEnd: () => setListening(false),
      onResult: (asr) => {
        const score = scoreTranscript(sentence.de, asr.transcript);
        setResult({ transcript: asr.transcript, score });
        setListening(false);

        void recordDrillAttempt({
          ts: Date.now(),
          module: 'audio',
          drill: 'pronounce',
          itemId: `pron:${sentence.id}`,
          // Only the sound contrasts the aligner could actually name. An
          // unrecognised word with no identifiable substitution is not evidence
          // of any particular failure, so it tags nothing.
          skillTags: score.findings.map((finding) => finding.tag),
          // Never treated as a failure: the engine's limits are not the
          // learner's. The attempt is logged; the verdict is not asserted.
          correct: true,
          score: score.ratio,
          answer: asr.transcript,
          expected: sentence.de,
        });
      },
    });
  }, [sentence, listening]);

  useHotkeys({
    ' ': () => playModel(),
    r: () => (listening ? handleRef.current?.stop() : listen()),
    Escape: () => navigate('/audio'),
    ArrowRight: () => setIndex((value) => Math.min(sentences.length - 1, value + 1)),
    ArrowLeft: () => setIndex((value) => Math.max(0, value - 1)),
  });

  if (!sentence) return null;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/audio')} className="hover:text-ink-300">
          ← Audio <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {index + 1} / {sentences.length}
        </span>
      </div>

      <VoiceWarning />

      <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-5">
        <Prosody sentence={sentence.de} marks={marks} />
        <p className="mt-3 border-t border-ink-800 pt-3 text-sm text-ink-400">{sentence.en}</p>
      </div>

      {!supported && (
        <p className="mb-4 rounded-lg border border-almost/40 bg-almost/10 p-4 text-2xs leading-relaxed text-almost">
          {ASR_UNSUPPORTED_NOTE}
        </p>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={playModel} className="btn flex-1 justify-center">
          ▶ Model <span className="kbd">space</span>
        </button>
        <button
          type="button"
          onClick={() => (listening ? handleRef.current?.stop() : listen())}
          disabled={!supported}
          className={`flex-1 justify-center disabled:opacity-40 ${
            listening ? 'btn border-almost text-almost' : 'btn-primary'
          }`}
        >
          {listening ? '■ Listening…' : '● Read it aloud'} <span className="kbd">r</span>
        </button>
      </div>

      {listening && interim && (
        <p className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-4 font-mono text-2xs text-ink-500">
          {interim}
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-lg border border-bad/40 bg-bad/10 p-4 text-2xs text-bad">
          {error}
        </p>
      )}

      {result && (
        <div className="mt-4 space-y-3">
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
              What the recogniser heard
            </p>
            <p className="font-mono text-sm text-ink-300">{result.transcript || '(nothing)'}</p>
          </div>

          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">Word by word</p>
            <p className="flex flex-wrap gap-1.5 text-sm">
              {result.score.tokens.map((token, position) => (
                <span
                  key={position}
                  title={token.actual ? `heard “${token.actual}”` : 'not picked up'}
                  className={`rounded px-1.5 py-0.5 ${
                    token.ok ? 'bg-ok/15 text-ok' : 'bg-ink-800 text-ink-400'
                  }`}
                >
                  {token.expected}
                </span>
              ))}
            </p>
            <p className="mt-3 border-t border-ink-800 pt-3 text-2xs leading-relaxed text-ink-500">
              {result.score.matched} of {result.score.total} words came back. This is not a score.
              Browser speech recognition is trained on fluent native speech and quietly corrects
              toward words it expects, so a word it missed may be your pronunciation or may be the
              engine guessing — and a word it matched may have been corrected for you.
            </p>
          </div>

          {result.score.findings.length > 0 && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
              <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
                Sounds worth checking
              </p>
              <ul className="space-y-2">
                {result.score.findings.map((finding, position) => (
                  <li key={position} className="text-2xs leading-relaxed">
                    <span className="font-mono text-ink-100">{finding.expected}</span>
                    <span className="mx-1 text-ink-600">came back as</span>
                    <span className="font-mono text-almost">{finding.actual}</span>
                    <span className="ml-2 rounded bg-ink-800 px-1 font-mono text-ink-400">
                      {finding.tag}
                    </span>
                    <p className="mt-0.5 text-ink-500">{finding.why}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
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
