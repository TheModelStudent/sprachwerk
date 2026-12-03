/**
 * Diktat (SPEC §3.6.2).
 *
 * The brief calls this the highest-density exercise in the app and it is right:
 * writing down a heard sentence exercises listening, spelling, gender, case and
 * word order at once, and every one of them fails visibly.
 *
 * The hint ladder is the load-bearing design decision. Being stuck with no way
 * forward except giving up teaches nothing, so a word can be revealed one at a
 * time — but each reveal is recorded, and a sentence finished with four hints is
 * reported as such rather than as a win.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadSentences } from '../../content/load';
import { charSpans } from '../../engine/diff';
import { classifyPronunciation, type PronFinding } from '../../engine/pronunciation';
import { strictKey, words as splitWords } from '../../engine/normalize';
import { recordDrillAttempt } from '../../srs/drillLog';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, speak, speakSlowly } from '../../audio/tts';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { VoiceWarning } from '../../components/VoiceWarning';
import type { Sentence, SkillTag } from '../../types';

interface Item {
  sentence: Sentence;
  hintsUsed: number;
}

function pickItems(count: number): Item[] {
  const all = loadSentences();
  const shuffled = [...all].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count).map((sentence) => ({ sentence, hintsUsed: 0 }));
}

/** The written diff, character by character, with insertions marked in place. */
function CharDiff({ expected, actual }: { expected: string; actual: string }) {
  const spans = useMemo(() => charSpans(expected, actual), [expected, actual]);
  return (
    <p className="font-mono text-base leading-relaxed">
      {spans.map((span, index) => {
        if (span.type === 'equal') {
          return (
            <span key={index} className="text-ink-300">
              {span.expected}
            </span>
          );
        }
        // `delete` means the sentence had it and the answer did not.
        if (span.type === 'delete') {
          return (
            <span
              key={index}
              title="you left this out"
              className="rounded-sm bg-bad/25 text-bad underline decoration-bad decoration-2"
            >
              {span.expected}
            </span>
          );
        }
        if (span.type === 'insert') {
          return (
            <span
              key={index}
              title="not in the sentence"
              className="rounded-sm bg-almost/20 text-almost line-through"
            >
              {span.actual}
            </span>
          );
        }
        return (
          <span key={index} title={`you wrote “${span.actual}”`}>
            <span className="rounded-sm bg-bad/25 text-bad">{span.expected}</span>
            <span className="rounded-sm bg-almost/15 text-almost line-through">{span.actual}</span>
          </span>
        );
      })}
    </p>
  );
}

export function DictationPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const [items, setItems] = useState<Item[]>(() => pickItems(10));
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [hints, setHints] = useState(0);
  const [findings, setFindings] = useState<PronFinding[]>([]);
  const [done, setDone] = useState(0);
  const [correct, setCorrect] = useState(0);
  const inputRef = useRef<AnswerInputHandle>(null);
  const startedAt = useRef(Date.now());

  const item = items[index];
  const target = item?.sentence.de ?? '';
  const targetWords = useMemo(() => splitWords(target), [target]);

  const play = useCallback(
    (slow = false) => {
      if (!target) return;
      const options = { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate };
      if (slow) speakSlowly(target, options);
      else speak(target, options);
    },
    [target, settings.ttsVoiceURI, settings.ttsRate],
  );

  // Autoplay on arrival at a new sentence: the learner is here to listen.
  useEffect(() => {
    setAnswer('');
    setRevealed(false);
    setHints(0);
    setFindings([]);
    startedAt.current = Date.now();
    inputRef.current?.focus();
    const timer = setTimeout(() => play(), 250);
    return () => clearTimeout(timer);
  }, [index, play]);

  useEffect(() => () => cancelSpeech(), []);

  const submit = useCallback((): void => {
    if (!item || revealed) return;
    const exact = strictKey(answer) === strictKey(target);
    const pron = classifyPronunciation(targetWords, splitWords(answer));

    setFindings(pron);
    setRevealed(true);
    setDone((value) => value + 1);
    if (exact && hints === 0) setCorrect((value) => value + 1);

    // ONLY the sound classes that actually failed. The sentence's grammar tags
    // are deliberately not attached: recordDrillAttempt writes one ErrorEvent
    // per tag, and tagging a mis-heard umlaut with the sentence's five grammar
    // tags is exactly the poisoning of the weak-spot ranking that db/seed.ts
    // and the content validator go out of their way to prevent.
    const tags: SkillTag[] = pron.map((finding) => finding.tag);

    void recordDrillAttempt({
      ts: Date.now(),
      module: 'audio',
      drill: 'dictation',
      itemId: `dict:${item.sentence.id}`,
      skillTags: tags,
      // A sentence finished on hints is not a win, whatever the final string says.
      correct: exact && hints === 0,
      score: exact ? (hints === 0 ? 1 : 0.5) : 0,
      answer,
      expected: target,
      latencyMs: Date.now() - startedAt.current,
    });
  }, [item, revealed, answer, target, targetWords, hints]);

  const next = useCallback((): void => {
    if (index + 1 >= items.length) {
      setItems(pickItems(10));
      setIndex(0);
    } else {
      setIndex((value) => value + 1);
    }
  }, [index, items.length]);

  /** Reveals one more word from the left — the ladder. */
  const hint = useCallback((): void => {
    if (revealed) return;
    const nextCount = Math.min(hints + 1, targetWords.length);
    setHints(nextCount);
    setAnswer(targetWords.slice(0, nextCount).join(' '));
    inputRef.current?.focus();
  }, [hints, revealed, targetWords]);

  useHotkeys({
    Enter: { allowInInput: true, run: () => (revealed ? next() : submit()) },
    ' ': { allowInInput: true, run: () => play(false) },
    'shift+ ': { allowInInput: true, run: () => play(true) },
    Tab: { allowInInput: true, run: hint },
    Escape: { allowInInput: true, run: () => navigate('/audio') },
  });

  if (!item) return null;

  const exact = strictKey(answer) === strictKey(target);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/audio')} className="hover:text-ink-300">
          ← Audio <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {done} done · {correct} clean
        </span>
      </div>

      <VoiceWarning />

      <div className="mb-8 flex flex-col items-center gap-4 rounded-lg border border-ink-700 bg-ink-900 py-10">
        <button
          type="button"
          onClick={() => play(false)}
          className="flex h-16 w-16 items-center justify-center rounded-full border border-ink-600 text-2xl text-ink-200 transition-colors hover:border-ink-400 hover:text-ink-50"
          aria-label="Play the sentence"
        >
          ▶
        </button>
        <div className="flex gap-4 text-2xs text-ink-500">
          <span>
            <span className="kbd">space</span> replay
          </span>
          <span>
            <span className="kbd">⇧space</span> slower
          </span>
          <span>
            <span className="kbd">tab</span> reveal a word
          </span>
        </div>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="Schreib, was du hörst…"
        aria-label="What you hear"
      />

      {hints > 0 && !revealed && (
        <p className="mt-2 font-mono text-2xs text-almost">
          {hints} word{hints === 1 ? '' : 's'} revealed — this one will not count as clean
        </p>
      )}

      {revealed && (
        <div className="mt-5 space-y-4">
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
              {exact ? (hints > 0 ? 'Right, with help' : 'Exactly right') : 'What was said'}
            </p>
            <CharDiff expected={target} actual={answer} />
            <p className="mt-3 border-t border-ink-800 pt-3 text-sm text-ink-400">
              {item.sentence.en}
            </p>
          </div>

          {findings.length > 0 && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
              <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
                What your ear missed
              </p>
              <ul className="space-y-2">
                {findings.map((finding, position) => (
                  <li key={position} className="text-2xs leading-relaxed">
                    <span className="font-mono text-ink-100">{finding.expected}</span>
                    <span className="mx-1 text-ink-600">not</span>
                    <span className="font-mono text-bad">{finding.actual}</span>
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

      <button type="button" onClick={revealed ? next : submit} className="btn-primary mt-5 w-full justify-center">
        {revealed ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>
    </div>
  );
}
