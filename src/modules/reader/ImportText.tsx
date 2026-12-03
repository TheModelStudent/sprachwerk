/**
 * Paste-and-import (SPEC §3.5 requirement 6).
 *
 * "This is what makes the app useful with real news articles." Everything the
 * shipped texts get, an imported one gets too: tokenising, lemmatising, a
 * coverage number computed the same way, click-to-gloss and mining. The one
 * thing it does not get is a glossary, so its unknown-word count is honestly
 * higher — the gloss card falls back to what the rules can derive and says when
 * it does not know a meaning.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { readerSources } from '../../content/load';
import { analyseText, verdictOf } from '../../engine/coverage';
import { countWords } from '../../engine/text';
import { lexemeStateMap } from '../../db/lexemes';
import { db } from '../../db/schema';
import { useHotkeys } from '../../lib/hotkeys';
import { CoverageMeter } from './CoverageMeter';
import type { Cefr, KnownState, ReaderText } from '../../types';

function importedId(now: number = Date.now()): string {
  return `imp-${now.toString(36)}`;
}

/** Splits on blank lines, falling back to single newlines. */
function toParagraphs(raw: string): string[] {
  const byBlank = raw
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (byBlank.length > 1) return byBlank;
  return raw
    .split(/\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function ImportText() {
  const navigate = useNavigate();
  const [raw, setRaw] = useState('');
  const [title, setTitle] = useState('');
  const [states, setStates] = useState<Map<string, KnownState> | null>(null);
  const [saving, setSaving] = useState(false);

  useMemo(() => {
    void lexemeStateMap().then(setStates);
  }, []);

  const paragraphs = useMemo(() => toParagraphs(raw), [raw]);
  const wordCount = useMemo(
    () => paragraphs.reduce((sum, paragraph) => sum + countWords(paragraph), 0),
    [paragraphs],
  );

  const preview = useMemo(() => {
    if (!states || wordCount === 0) return null;
    // No glossary yet — an imported text is measured against the core lexicon
    // alone, which is the honest baseline for arbitrary German.
    const sources = readerSources();
    const coverage = analyseText(paragraphs.join('\n\n'), {
      ...sources.lemmatise,
      stateOf: (lemma) => states.get(lemma) ?? 'unknown',
    });
    return { coverage, verdict: verdictOf(coverage) };
  }, [paragraphs, states, wordCount]);

  const save = async (): Promise<void> => {
    if (wordCount === 0 || saving) return;
    setSaving(true);
    const text: ReaderText = {
      id: importedId(),
      title: title.trim() || `Imported text (${wordCount} words)`,
      subtitle: `Pasted ${new Date().toLocaleDateString()}`,
      // Imported text has no CEFR label anyone measured; B1 is the midpoint and
      // the coverage meter is what actually decides whether it is readable.
      cefr: 'B1' as Cefr,
      paragraphs,
      wordCount,
      questions: [],
      summary: '',
      glossary: [],
      imported: true,
      source: 'pasted',
    };
    await db.importedTexts.put(text);
    navigate(`/read/${text.id}`);
  };

  useHotkeys({
    Escape: { allowInInput: true, run: () => navigate('/read') },
    'mod+Enter': { allowInInput: true, run: () => void save() },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <button
        type="button"
        onClick={() => navigate('/read')}
        className="mb-5 text-2xs text-ink-500 transition-colors hover:text-ink-300"
      >
        ← Reader <span className="kbd">esc</span>
      </button>

      <h1 className="text-lg font-medium text-ink-50">Paste a German text</h1>
      <p className="mt-1 mb-5 max-w-xl text-sm leading-relaxed text-ink-400">
        A news article, an email, anything. It gets tokenised and lemmatised, measured against
        what you know, and every sentence in it becomes minable.
      </p>

      <input
        type="text"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Title (optional)"
        aria-label="Title"
        className="mb-3 w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-2.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
      />

      <textarea
        value={raw}
        onChange={(event) => setRaw(event.target.value)}
        rows={12}
        spellCheck={false}
        aria-label="German text"
        placeholder="Text hier einfügen…"
        className="w-full rounded-md border border-ink-600 bg-ink-850 px-4 py-3 text-sm leading-relaxed text-ink-100 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
      />

      {wordCount > 0 && (
        <div className="mt-4 rounded-lg border border-ink-700 bg-ink-900 p-4">
          <div className="mb-3 flex items-baseline gap-3">
            <span className="font-mono text-2xs text-ink-400">
              {wordCount} words · {paragraphs.length} paragraph
              {paragraphs.length === 1 ? '' : 's'}
            </span>
          </div>
          {preview ? (
            <>
              <CoverageMeter coverage={preview.coverage} verdict={preview.verdict} />
              {preview.coverage.unknownLemmas.length > 0 && (
                <div className="mt-3 border-t border-ink-800 pt-3">
                  <p className="text-2xs uppercase tracking-wider text-ink-600">
                    Most frequent unknown words
                  </p>
                  <p className="mt-1 font-mono text-2xs leading-relaxed text-ink-400">
                    {preview.coverage.unknownLemmas
                      .slice(0, 14)
                      .map((row) => `${row.lemma}${row.count > 1 ? `·${row.count}` : ''}`)
                      .join('  ')}
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className="text-2xs text-ink-600">measuring…</p>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => void save()}
        disabled={wordCount === 0 || saving}
        className="btn-primary mt-4 w-full justify-center disabled:opacity-40"
      >
        {saving ? 'Saving…' : 'Import and read'} <span className="kbd">⌘↵</span>
      </button>
    </div>
  );
}
