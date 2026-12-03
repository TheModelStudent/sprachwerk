/**
 * Modal particles (SPEC §3.4e) and the connectors ladder (§3.4f), and the
 * Nominalstil ↔ Verbalstil transformation (§3.4d).
 *
 * The particle drill hears the SAME sentence with and without the particle and
 * asks which social situation fits. That framing is the point: the difference
 * between "Setz dich" and "Setz dich doch" is not in what is being asked for,
 * it is in what kind of person is asking — so the question has to be about the
 * situation, not about the meaning.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadConnectors, loadNominalisations, loadParticles } from '../../content/load';
import { recordDrillAttempt } from '../../srs/drillLog';
import { scoreFreeAnswer } from '../../engine/freeAnswer';
import { strictKey } from '../../engine/normalize';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { cancel as cancelSpeech, speak } from '../../audio/tts';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import { VoiceWarning } from '../../components/VoiceWarning';
import type { ModalParticle, ParticlePair, SkillTag } from '../../types';

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

function shuffle<T>(list: readonly T[]): T[] {
  return [...list].sort(() => Math.random() - 0.5);
}

// ---------------------------------------------------------------------------
// F) Modal particles
// ---------------------------------------------------------------------------

export function ParticlesPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const { particles } = useMemo(() => loadParticles(), []);
  const [mode, setMode] = useState<'listen' | 'produce'>('listen');

  const [particle, setParticle] = useState<ModalParticle>(() => pick(particles));
  const [pair, setPair] = useState<ParticlePair>(() => pick(pick(particles).pairs));
  const [options, setOptions] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);

  const next = useCallback((): void => {
    const chosen = pick(particles);
    const chosenPair = pick(chosen.pairs);
    setParticle(chosen);
    setPair(chosenPair);
    setOptions(shuffle([chosenPair.situation, ...chosenPair.distractors]));
    setPicked(null);
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, [particles]);

  useEffect(() => next(), [next, mode]);
  useEffect(() => () => cancelSpeech(), []);

  const say = (text: string): void =>
    speak(text, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate });

  const choose = (option: string): void => {
    if (picked) return;
    setPicked(option);
    const correct = option === pair.situation;
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'particle',
      itemId: `particle:${particle.id}`,
      ruleId: particle.id,
      skillTags: ['particle.modal' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer: option,
      expected: pair.situation,
    });
  };

  const submitProduction = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    // Accepted if the particle is present and the rest is close enough.
    const hasParticle = new RegExp(`\\b${particle.particle}\\b`, 'i').test(answer);
    const close = scoreFreeAnswer([pair.with], answer).recall >= 0.6;
    const correct = hasParticle && close;
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'particle',
      itemId: `particle:${particle.id}:produce`,
      ruleId: particle.id,
      skillTags: ['particle.modal' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer,
      expected: pair.with,
    });
  };

  useHotkeys({
    Escape: { allowInInput: true, run: () => navigate('/grammar') },
    Enter: { allowInInput: true, run: () => (mode === 'produce' ? submitProduction() : picked && next()) },
    ' ': () => say(pair.with),
  });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total}
        </span>
      </div>

      <VoiceWarning />

      <nav className="mb-5 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {(['listen', 'produce'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setMode(entry)}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm transition-colors ${
              mode === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry === 'listen' ? 'Which situation?' : 'Add the particle'}
          </button>
        ))}
      </nav>

      {mode === 'listen' ? (
        <>
          <div className="mb-4 grid gap-2 sm:grid-cols-2">
            {[
              { text: pair.without, label: 'without', tone: pair.withoutTone },
              { text: pair.with, label: `with ${particle.particle}`, tone: pair.withTone },
            ].map((side) => (
              <button
                key={side.label}
                type="button"
                onClick={() => say(side.text)}
                className="rounded-lg border border-ink-700 bg-ink-900 p-4 text-left transition-colors hover:border-ink-500"
              >
                <p className="font-mono text-2xs text-ink-600">▶ {side.label}</p>
                <p className="mt-1.5 text-base text-ink-100">{side.text}</p>
                {picked && <p className="mt-2 text-2xs leading-relaxed text-ink-500">{side.tone}</p>}
              </button>
            ))}
          </div>

          <p className="mb-2 text-2xs uppercase tracking-wider text-ink-600">
            Which situation fits the version with “{particle.particle}”?
          </p>
          <div className="space-y-2">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => choose(option)}
                className={`w-full rounded-lg border px-4 py-3 text-left text-sm transition-colors ${
                  picked
                    ? option === pair.situation
                      ? 'border-ok bg-ok/10 text-ink-50'
                      : option === picked
                        ? 'border-bad bg-bad/10 text-bad'
                        : 'border-ink-800 text-ink-600'
                    : 'border-ink-700 bg-ink-900 text-ink-200 hover:border-ink-500'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-2xs uppercase tracking-wider text-ink-600">The situation</p>
            <p className="mt-1 text-sm text-ink-200">{pair.situation}</p>
            <p className="mt-3 text-2xs uppercase tracking-wider text-ink-600">Rewrite this</p>
            <p className="mt-1 text-lg text-ink-50">{pair.without}</p>
          </div>
          <AnswerInput
            ref={inputRef}
            value={answer}
            onChange={setAnswer}
            disabled={revealed}
            autoConvert={settings.umlautAutoConvert}
            autoConvertSS={settings.umlautAutoConvertSS}
            placeholder="…mit Modalpartikel"
            aria-label="Sentence with a particle"
          />
        </>
      )}

      {(picked || revealed) && (
        <div className="mt-5 space-y-3">
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="font-mono text-sm text-almost">{particle.particle}</p>
            <p className="mt-1 text-2xs leading-relaxed text-ink-200">{particle.operator}</p>
            <p className="mt-1.5 text-2xs text-ink-500">
              English tone: {particle.englishTone} · {particle.register}
            </p>
            <p className="mt-2 border-t border-ink-800 pt-2 text-2xs leading-relaxed text-ink-400">
              {particle.why}
            </p>
            {pair.note && <p className="mt-2 text-2xs text-almost">{pair.note}</p>}
          </div>
          {mode === 'produce' && (
            <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
              <p className="text-2xs uppercase tracking-wider text-ink-600">One natural version</p>
              <p className="mt-1 text-base text-ink-100">{pair.with}</p>
            </div>
          )}
          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}

      {mode === 'produce' && !revealed && (
        <button type="button" onClick={submitProduction} className="btn-primary mt-4 w-full justify-center">
          Check <span className="kbd">↵</span>
        </button>
      )}

      <p className="mt-6 text-2xs text-ink-700">
        <span className="kbd">space</span> replays the version with the particle.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// G) Connectors ladder
// ---------------------------------------------------------------------------

export function ConnectorsPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const { groups } = useMemo(() => loadConnectors(), []);
  const all = useMemo(
    () => groups.flatMap((group) => group.connectors.map((connector) => ({ group, connector }))),
    [groups],
  );

  const [item, setItem] = useState(() => pick(all));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [showLadder, setShowLadder] = useState(false);
  const inputRef = useRef<AnswerInputHandle>(null);

  const next = useCallback((): void => {
    setItem(pick(all));
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, [all]);

  // Graded on content-word recall: several word orders can be right, and the
  // thing being tested is whether the CLAUSE EFFECT was applied.
  const result = revealed ? scoreFreeAnswer([item.connector.example], answer) : null;
  const correct = result ? result.verdict === 'correct' : false;

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    const graded = scoreFreeAnswer([item.connector.example], answer);
    setScore((s) => ({
      right: s.right + (graded.verdict === 'correct' ? 1 : 0),
      total: s.total + 1,
    }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'connector',
      itemId: `conn:${item.connector.connector}`,
      ruleId: item.group.id,
      skillTags: [item.group.orderTag],
      correct: graded.verdict === 'correct',
      score: graded.recall,
      answer,
      expected: item.connector.example,
    });
  };

  useHotkeys({
    Escape: { allowInInput: true, run: () => navigate('/grammar') },
    Enter: { allowInInput: true, run: submit },
    l: () => setShowLadder((value) => !value),
  });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total}
        </span>
      </div>

      <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
        <p className="font-mono text-2xs uppercase tracking-wider text-almost">
          {item.group.label}
        </p>
        <p className="mt-1 text-2xs leading-relaxed text-ink-400">{item.group.effect}</p>
      </div>

      <div className="mb-4">
        <p className="text-2xs uppercase tracking-wider text-ink-600">Join these with</p>
        <p className="mt-1 font-mono text-2xl text-ink-50">{item.connector.connector}</p>
        <p className="mt-1 text-2xs text-ink-500">{item.connector.gloss}</p>
        <p className="mt-3 text-sm text-ink-300">{item.connector.exampleEnglish}</p>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="Schreib den ganzen Satz…"
        aria-label="Sentence using the connector"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div className={`rounded-lg border p-4 ${correct ? 'border-ok/50 bg-ok/5' : 'border-almost/50 bg-almost/5'}`}>
            <p className={`text-sm ${correct ? 'text-ok' : 'text-almost'}`}>
              {correct ? '✓ That works' : '≈ Compare with this'}
            </p>
            <p className="mt-2 text-base text-ink-100">{item.connector.example}</p>
            {item.connector.note && (
              <p className="mt-2 text-2xs leading-relaxed text-almost">{item.connector.note}</p>
            )}
            <p className="mt-2 border-t border-ink-800 pt-2 text-2xs leading-relaxed text-ink-500">
              {item.group.why}
            </p>
          </div>
          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}

      {!revealed && (
        <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
          Check <span className="kbd">↵</span>
        </button>
      )}

      <div className="mt-8 border-t border-ink-800 pt-4">
        <button
          type="button"
          onClick={() => setShowLadder((value) => !value)}
          className="text-2xs text-ink-500 transition-colors hover:text-ink-300"
        >
          {showLadder ? '▾' : '▸'} The whole ladder <span className="kbd">l</span>
        </button>
        {showLadder && (
          <div className="mt-3 space-y-4">
            {groups.map((group) => (
              <section key={group.id}>
                <h3 className="text-sm text-ink-100">{group.label}</h3>
                <p className="mt-0.5 text-2xs text-ink-500">{group.effect}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {group.connectors.map((connector) => (
                    <span
                      key={connector.connector}
                      title={connector.gloss}
                      className="rounded bg-ink-850 px-2 py-1 font-mono text-2xs text-ink-200"
                    >
                      {connector.connector}
                    </span>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// H) Nominalisation ↔ verbalisation
// ---------------------------------------------------------------------------

export function NominalisationPage() {
  const navigate = useNavigate();
  const settings = useSettings((state) => state.settings);
  const { pairs } = useMemo(() => loadNominalisations(), []);
  const [direction, setDirection] = useState<'to-verbal' | 'to-nominal'>('to-verbal');
  const [item, setItem] = useState(() => pick(pairs));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);

  const prompt = direction === 'to-verbal' ? item.nominal : item.verbal;
  const target = direction === 'to-verbal' ? item.verbal : item.nominal;

  const next = useCallback((): void => {
    setItem(pick(pairs));
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, [pairs]);

  const graded = revealed ? scoreFreeAnswer([target], answer) : null;
  const exact = revealed && strictKey(answer) === strictKey(target);
  const correct = exact || graded?.verdict === 'correct';

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    const result = scoreFreeAnswer([target], answer);
    const ok = strictKey(answer) === strictKey(target) || result.verdict === 'correct';
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'nominalise',
      itemId: `nom:${item.id}:${direction}`,
      ruleId: direction,
      skillTags: ['nominalization' as SkillTag],
      correct: ok,
      score: result.recall,
      answer,
      expected: target,
    });
  };

  useHotkeys({
    Escape: { allowInInput: true, run: () => navigate('/grammar') },
    Enter: { allowInInput: true, run: submit },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
        <span className="ml-auto font-mono">
          {score.right}/{score.total} · {pairs.length} pairs
        </span>
      </div>

      <nav className="mb-5 flex gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1">
        {(['to-verbal', 'to-nominal'] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => {
              setDirection(entry);
              setAnswer('');
              setRevealed(false);
            }}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm transition-colors ${
              direction === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {entry === 'to-verbal' ? 'Unpack it (→ Verbalstil)' : 'Compress it (→ Nominalstil)'}
          </button>
        ))}
      </nav>

      <div className="mb-4">
        <p className="text-2xs uppercase tracking-wider text-ink-600">
          {direction === 'to-verbal' ? 'Nominalstil' : 'Verbalstil'} · {item.cefr}
        </p>
        <p className="mt-1 text-xl leading-relaxed text-ink-50">{prompt}</p>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder={direction === 'to-verbal' ? 'Nachdem …' : 'Nach …'}
        aria-label="Transformed sentence"
      />

      {!revealed && (
        <p className="mt-2 font-mono text-2xs text-ink-600">hint: {item.hint}</p>
      )}

      {revealed && (
        <div className="mt-4 space-y-3">
          <div className={`rounded-lg border p-4 ${correct ? 'border-ok/50 bg-ok/5' : 'border-almost/50 bg-almost/5'}`}>
            <p className={`text-sm ${correct ? 'text-ok' : 'text-almost'}`}>
              {exact ? '✓ Exactly' : correct ? '✓ That works' : '≈ Compare with this'}
            </p>
            <p className="mt-2 text-base leading-relaxed text-ink-100">{target}</p>
            <p className="mt-2 font-mono text-2xs text-ink-500">{item.hint}</p>
          </div>
          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}

      {!revealed && (
        <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
          Check <span className="kbd">↵</span>
        </button>
      )}
    </div>
  );
}
