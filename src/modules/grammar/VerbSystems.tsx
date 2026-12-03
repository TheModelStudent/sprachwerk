/**
 * Verb systems (SPEC §3.4d).
 *
 * Four drills sharing one screen because they are four views of the same
 * machinery:
 *
 *   ablaut   — the class is the item, never the individual verb. PATTERN mode
 *              shows a verb from a class you know and asks for a sibling you
 *              have never met, which is the only real test of whether the class
 *              was learned rather than the words.
 *   aux      — the semantic rule (change of state or place → sein), drilled.
 *              No list to memorise.
 *   KII      — the ~15 real forms plus würde + Infinitiv for the rest.
 *   passive  — werden / sein / modal / man / sich lassen, as transformations.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { loadVerbs } from '../../content/load';
import { recordDrillAttempt } from '../../srs/drillLog';
import { strictKey } from '../../engine/normalize';
import { useHotkeys } from '../../lib/hotkeys';
import { useSettings } from '../../store/settings';
import { AnswerInput, type AnswerInputHandle } from '../../components/AnswerInput';
import type { AblautClass, SkillTag, StrongVerb } from '../../types';

type Tab = 'ablaut' | 'pattern' | 'aux' | 'konjunktiv' | 'passive';

const TAB_LABEL: Record<Tab, string> = {
  ablaut: 'Principal parts',
  pattern: 'Predict a sibling',
  aux: 'haben or sein',
  konjunktiv: 'Konjunktiv II',
  passive: 'Passive',
};

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

// ---------------------------------------------------------------------------

function AblautDrill({ classes, pattern }: { classes: AblautClass[]; pattern: boolean }) {
  const settings = useSettings((state) => state.settings);
  const drillable = useMemo(
    () => classes.filter((cls) => (pattern ? cls.verbs.length >= 3 && cls.id !== 'irregular' : true)),
    [classes, pattern],
  );

  const [cls, setCls] = useState<AblautClass>(() => pick(drillable));
  const [verb, setVerb] = useState<StrongVerb>(() => pick(pick(drillable).verbs));
  const [shown, setShown] = useState<StrongVerb | null>(null);
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);
  const startedAt = useRef(Date.now());

  const next = useCallback((): void => {
    const chosen = pick(drillable);
    const target = pick(chosen.verbs);
    setCls(chosen);
    setVerb(target);
    if (pattern) {
      const others = chosen.verbs.filter((entry) => entry.infinitive !== target.infinitive);
      setShown(others.length > 0 ? pick(others) : null);
    } else {
      setShown(null);
    }
    setAnswer('');
    setRevealed(false);
    startedAt.current = Date.now();
    inputRef.current?.focus();
  }, [drillable, pattern]);

  useEffect(() => next(), [next]);

  const expected = `${verb.preterite} ${verb.participle} ${verb.aux}`;

  const accepts = (given: string): boolean => {
    const parts = given.trim().split(/[\s,/]+/).filter(Boolean).map(strictKey);
    return (
      parts.length >= 3 &&
      parts[0] === strictKey(verb.preterite) &&
      parts[1] === strictKey(verb.participle) &&
      parts[2] === strictKey(verb.aux)
    );
  };

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    const correct = accepts(answer);
    setRevealed(true);
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'ablaut',
      itemId: `ablaut:${verb.infinitive}`,
      // Per-CLASS accuracy, because the class is what is being trained.
      ruleId: cls.id,
      skillTags: ['verb.strong-ablaut' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer,
      expected,
      latencyMs: Date.now() - startedAt.current,
    });
  };

  useHotkeys({ Enter: { allowInInput: true, run: submit } });

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <span className="font-mono text-2xs text-almost">{cls.pattern}</span>
        <span className="font-mono text-2xs text-ink-600">
          {score.right}/{score.total}
        </span>
      </div>

      {pattern && shown && (
        <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <p className="text-2xs uppercase tracking-wider text-ink-600">You already know</p>
          <p className="mt-1 font-mono text-base text-ink-300">
            {shown.infinitive} — {shown.preterite} — {shown.participle} ({shown.aux})
          </p>
          <p className="mt-2 text-2xs leading-relaxed text-ink-500">
            Same class. Apply the pattern to the verb below — you are not expected to have met it.
          </p>
        </div>
      )}

      <div className="mb-4">
        <p className="text-2xs uppercase tracking-wider text-ink-600">
          {pattern ? 'Now predict' : 'Principal parts + auxiliary'}
        </p>
        <p className="mt-1 text-2xl text-ink-50">{verb.infinitive}</p>
        <p className="mt-0.5 text-2xs text-ink-500">{verb.gloss}</p>
      </div>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="Präteritum · Partizip II · haben/sein"
        aria-label="Principal parts"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div
            className={`rounded-lg border p-4 ${
              accepts(answer) ? 'border-ok/50 bg-ok/5' : 'border-bad/50 bg-bad/5'
            }`}
          >
            <p className={`text-sm ${accepts(answer) ? 'text-ok' : 'text-bad'}`}>
              {accepts(answer) ? '✓ Correct' : '✕ Not quite'}
            </p>
            <p className="mt-2 font-mono text-lg text-ink-50">
              {verb.infinitive} — {verb.preterite} — {verb.participle}
            </p>
            <p className="mt-1 font-mono text-2xs text-ink-400">
              {verb.aux}
              {verb.present3 ? ` · er ${verb.present3}` : ''}
            </p>
            {verb.note && <p className="mt-2 text-2xs text-almost">{verb.note}</p>}
          </div>
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="font-mono text-2xs text-almost">{cls.pattern}</p>
            <p className="mt-1 text-2xs leading-relaxed text-ink-300">{cls.statement}</p>
            <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">{cls.why}</p>
          </div>
        </div>
      )}

      <button type="button" onClick={submit} className="btn-primary mt-4 w-full justify-center">
        {revealed ? 'Next' : 'Check'} <span className="kbd">↵</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function AuxiliaryDrill({ classes, rule }: { classes: AblautClass[]; rule: { statement: string; why: string; seinTriggers: { kind: string; label: string; examples: string[]; note?: string }[] } }) {
  const verbs = useMemo(() => classes.flatMap((cls) => cls.verbs), [classes]);
  const [verb, setVerb] = useState<StrongVerb>(() => pick(verbs));
  const [picked, setPicked] = useState<'haben' | 'sein' | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const startedAt = useRef(Date.now());

  const next = useCallback((): void => {
    setVerb(pick(verbs));
    setPicked(null);
    startedAt.current = Date.now();
  }, [verbs]);

  const choose = (aux: 'haben' | 'sein'): void => {
    if (picked) return;
    setPicked(aux);
    const correct = aux === verb.aux;
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'aux-choice',
      itemId: `aux:${verb.infinitive}`,
      ruleId: verb.aux,
      skillTags: ['verb.perfekt-aux' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer: aux,
      expected: verb.aux,
      latencyMs: Date.now() - startedAt.current,
    });
  };

  useHotkeys({
    '1': () => choose('haben'),
    '2': () => choose('sein'),
    Enter: () => picked && next(),
  });

  const trigger = rule.seinTriggers.find((entry) => entry.examples.includes(verb.infinitive));

  return (
    <div>
      <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
        <p className="text-sm text-ink-100">{rule.statement}</p>
        <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">{rule.why}</p>
      </div>

      <div className="mb-4 flex items-baseline justify-between">
        <span className="text-2xs uppercase tracking-wider text-ink-600">Which auxiliary?</span>
        <span className="font-mono text-2xs text-ink-600">
          {score.right}/{score.total}
        </span>
      </div>

      <p className="mb-1 text-2xl text-ink-50">
        ich ___ {verb.participle}
      </p>
      <p className="mb-5 text-2xs text-ink-500">
        {verb.infinitive} — {verb.gloss}
      </p>

      <div className="flex gap-2">
        {(['haben', 'sein'] as const).map((aux, index) => (
          <button
            key={aux}
            type="button"
            onClick={() => choose(aux)}
            className={`flex-1 justify-center rounded-lg border-2 py-4 transition-colors ${
              picked
                ? aux === verb.aux
                  ? 'border-ok bg-ok/10 text-ok'
                  : picked === aux
                    ? 'border-bad bg-bad/10 text-bad'
                    : 'border-ink-800 text-ink-600'
                : 'border-ink-600 text-ink-100 hover:border-ink-400'
            }`}
          >
            <span className="text-lg">{aux}</span>
            <span className="kbd ml-2">{index + 1}</span>
          </button>
        ))}
      </div>

      {picked && (
        <div className="mt-4 space-y-3">
          <div className="rounded-lg border border-ink-700 bg-ink-900 p-4">
            <p className="text-base text-ink-50">
              ich {verb.aux === 'sein' ? 'bin' : 'habe'} {verb.participle}
            </p>
            <p className="mt-2 text-2xs leading-relaxed text-ink-400">
              {verb.aux === 'sein'
                ? trigger
                  ? `sein, because this is a ${trigger.label}.${trigger.note ? ` ${trigger.note}` : ''}`
                  : 'sein, because the subject ends up somewhere or something new.'
                : 'haben, because nothing about the subject changes place or state — and a verb with a direct object is always haben.'}
            </p>
          </div>
          <button type="button" onClick={next} className="btn-primary w-full justify-center">
            Next <span className="kbd">↵</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

const KII_USES = [
  { id: 'politeness', label: 'Politeness', prompt: 'Make it polite', from: 'Kannst du mir helfen?', to: 'Könntest du mir helfen?' },
  { id: 'hypothetical', label: 'Hypothetical', prompt: 'Make it hypothetical', from: 'Ich habe mehr Zeit.', to: 'Ich hätte mehr Zeit.' },
  { id: 'unreal-past', label: 'Unreal past', prompt: 'Put it in the unreal past', from: 'Ich bin früher gegangen.', to: 'Ich wäre früher gegangen.' },
  { id: 'wish', label: 'Wish with wenn … nur', prompt: 'Turn it into a wish', from: 'Ich habe mehr Zeit.', to: 'Wenn ich nur mehr Zeit hätte!' },
];

function KonjunktivDrill({ forms }: { forms: { infinitive: string; form: string; gloss: string; real: boolean; example: string; exampleEnglish: string }[] }) {
  const settings = useSettings((state) => state.settings);
  const [item, setItem] = useState(() => pick(forms));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);

  const next = useCallback((): void => {
    setItem(pick(forms));
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, [forms]);

  const correct = strictKey(answer) === strictKey(item.form);

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'konjunktiv2',
      itemId: `k2:${item.infinitive}`,
      ruleId: 'konjunktiv2-real',
      skillTags: ['verb.konjunktiv2' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer,
      expected: item.form,
    });
  };

  useHotkeys({ Enter: { allowInInput: true, run: submit } });

  return (
    <div>
      <div className="mb-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
        <p className="text-sm text-ink-100">Two strategies, and that is all there is.</p>
        <p className="mt-1.5 text-2xs leading-relaxed text-ink-500">
          About fifteen verbs still have a real Konjunktiv II in living use — those are worth
          knowing as forms. For every other verb, German uses{' '}
          <span className="font-mono text-almost">würde + Infinitiv</span>. Trying to form a real
          Konjunktiv II of an ordinary weak verb produces something identical to the Präteritum,
          which is exactly why the language stopped doing it.
        </p>
      </div>

      <div className="mb-4 flex items-baseline justify-between">
        <span className="text-2xs uppercase tracking-wider text-ink-600">
          Konjunktiv II of…
        </span>
        <span className="font-mono text-2xs text-ink-600">
          {score.right}/{score.total}
        </span>
      </div>

      <p className="mb-5 text-2xl text-ink-50">{item.infinitive}</p>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder="ich/er-Form"
        aria-label="Konjunktiv II form"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div className={`rounded-lg border p-4 ${correct ? 'border-ok/50 bg-ok/5' : 'border-bad/50 bg-bad/5'}`}>
            <p className={`text-sm ${correct ? 'text-ok' : 'text-bad'}`}>
              {correct ? '✓ Correct' : `✕ ${item.form}`}
            </p>
            <p className="mt-2 text-base text-ink-100">{item.example}</p>
            <p className="mt-1 text-2xs text-ink-500">{item.exampleEnglish}</p>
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
        <p className="label mb-2">The four things it is for</p>
        <ul className="space-y-2">
          {KII_USES.map((use) => (
            <li key={use.id} className="text-2xs">
              <span className="text-ink-300">{use.label}</span>
              <p className="mt-0.5 font-mono text-ink-500">
                {use.from} → <span className="text-ink-200">{use.to}</span>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface PassiveItem {
  id: string;
  active: string;
  target: string;
  kind: string;
  explanation: string;
}

const PASSIVE_ITEMS: PassiveItem[] = [
  { id: 'p1', active: 'Der Techniker repariert die Maschine.', target: 'Die Maschine wird repariert.', kind: 'werden-Passiv', explanation: 'werden + Partizip II. The accusative object becomes the subject; the agent drops unless you add von + Dativ.' },
  { id: 'p2', active: 'Man hat die Tür geschlossen.', target: 'Die Tür ist geschlossen.', kind: 'Zustandspassiv', explanation: 'sein + Partizip II describes the resulting STATE, not the action. "wird geschlossen" is the closing; "ist geschlossen" is the closedness.' },
  { id: 'p3', active: 'Man muss das Formular unterschreiben.', target: 'Das Formular muss unterschrieben werden.', kind: 'Passiv mit Modalverb', explanation: 'The modal stays finite and werden goes to the end as an infinitive: muss … unterschrieben werden.' },
  { id: 'p4', active: 'Die Rechnung wird bezahlt.', target: 'Man bezahlt die Rechnung.', kind: 'man-Alternative', explanation: 'German often prefers man to a full passive in speech. Same meaning, lighter register.' },
  { id: 'p5', active: 'Das Problem kann man lösen.', target: 'Das Problem lässt sich lösen.', kind: 'sich lassen + Infinitiv', explanation: 'sich lassen + Infinitiv means "can be done". It is a passive in meaning with no passive form at all.' },
  { id: 'p6', active: 'Der Chef hat die Entscheidung getroffen.', target: 'Die Entscheidung wurde vom Chef getroffen.', kind: 'werden-Passiv mit Agens', explanation: 'The agent comes back as von + Dativ when it matters who did it.' },
  { id: 'p7', active: 'Hier raucht man nicht.', target: 'Hier wird nicht geraucht.', kind: 'unpersönliches Passiv', explanation: 'An intransitive verb has no object to promote, so the passive has no subject at all. This is the impersonal passive, and it is how rules are written.' },
  { id: 'p8', active: 'Man sollte den Text noch einmal lesen.', target: 'Der Text sollte noch einmal gelesen werden.', kind: 'Passiv mit Modalverb', explanation: 'Same modal pattern with sollte — the Konjunktiv II softens it into a recommendation.' },
];

function PassiveDrill() {
  const settings = useSettings((state) => state.settings);
  const [item, setItem] = useState(() => pick(PASSIVE_ITEMS));
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const inputRef = useRef<AnswerInputHandle>(null);

  const next = useCallback((): void => {
    setItem(pick(PASSIVE_ITEMS));
    setAnswer('');
    setRevealed(false);
    inputRef.current?.focus();
  }, []);

  const correct = strictKey(answer) === strictKey(item.target);

  const submit = (): void => {
    if (revealed) {
      next();
      return;
    }
    if (answer.trim().length === 0) return;
    setRevealed(true);
    setScore((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }));
    void recordDrillAttempt({
      ts: Date.now(),
      module: 'grammar',
      drill: 'passive',
      itemId: `passive:${item.id}`,
      ruleId: item.kind,
      skillTags: ['verb.passive' as SkillTag],
      correct,
      score: correct ? 1 : 0,
      answer,
      expected: item.target,
    });
  };

  useHotkeys({ Enter: { allowInInput: true, run: submit } });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <span className="font-mono text-2xs text-almost">{item.kind}</span>
        <span className="font-mono text-2xs text-ink-600">
          {score.right}/{score.total}
        </span>
      </div>

      <p className="mb-1 text-2xs uppercase tracking-wider text-ink-600">Transform</p>
      <p className="mb-5 text-xl text-ink-50">{item.active}</p>

      <AnswerInput
        ref={inputRef}
        value={answer}
        onChange={setAnswer}
        disabled={revealed}
        autoConvert={settings.umlautAutoConvert}
        autoConvertSS={settings.umlautAutoConvertSS}
        placeholder={`… als ${item.kind}`}
        aria-label="Transformed sentence"
      />

      {revealed && (
        <div className="mt-4 space-y-3">
          <div className={`rounded-lg border p-4 ${correct ? 'border-ok/50 bg-ok/5' : 'border-bad/50 bg-bad/5'}`}>
            <p className={`text-sm ${correct ? 'text-ok' : 'text-bad'}`}>
              {correct ? '✓ Correct' : '✕ Not quite'}
            </p>
            <p className="mt-2 text-base text-ink-100">{item.target}</p>
            <p className="mt-2 text-2xs leading-relaxed text-ink-400">{item.explanation}</p>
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

// ---------------------------------------------------------------------------

export function VerbSystems() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const verbs = useMemo(() => loadVerbs(), []);
  const initial = (params.get('tab') as Tab) ?? 'ablaut';
  const [tab, setTab] = useState<Tab>(initial in TAB_LABEL ? initial : 'ablaut');

  useHotkeys({ Escape: () => navigate('/grammar') });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center gap-3 text-2xs text-ink-600">
        <button type="button" onClick={() => navigate('/grammar')} className="hover:text-ink-300">
          ← Grammar <span className="kbd">esc</span>
        </button>
      </div>

      <nav className="mb-6 grid grid-cols-3 gap-1 rounded-lg border border-ink-700 bg-ink-900 p-1 sm:grid-cols-5">
        {(Object.keys(TAB_LABEL) as Tab[]).map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setTab(entry)}
            className={`rounded-md px-2 py-1.5 text-2xs transition-colors ${
              tab === entry ? 'bg-ink-800 text-ink-50' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {TAB_LABEL[entry]}
          </button>
        ))}
      </nav>

      {tab === 'ablaut' && <AblautDrill classes={verbs.classes} pattern={false} />}
      {tab === 'pattern' && <AblautDrill classes={verbs.classes} pattern />}
      {tab === 'aux' && <AuxiliaryDrill classes={verbs.classes} rule={verbs.auxiliaryRule} />}
      {tab === 'konjunktiv' && <KonjunktivDrill forms={verbs.konjunktiv2} />}
      {tab === 'passive' && <PassiveDrill />}
    </div>
  );
}
