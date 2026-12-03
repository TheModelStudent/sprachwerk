import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CommandPalette, type Command } from './CommandPalette';
import { useHotkeys } from '../lib/hotkeys';
import { useSession } from '../store/session';
import { exportProgress, suggestedFilename } from '../db/transfer';
import { saveJson } from '../lib/download';
import { PlanBar } from '../modules/produce/PlanRunner';

const NAV = [
  { to: '/', label: 'Heute' },
  { to: '/read', label: 'Reader' },
  { to: '/grammar', label: 'Grammar' },
  { to: '/produce', label: 'Produce' },
  { to: '/report', label: 'Report' },
  { to: '/audio', label: 'Audio' },
  { to: '/cognates', label: 'Cognates' },
  { to: '/factory', label: 'Factory' },
  { to: '/settings', label: 'Settings' },
];

export function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const reset = useSession((state) => state.reset);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Drills own the whole screen, exactly like a review session.
  const inSession =
    location.pathname === '/review' ||
    location.pathname.startsWith('/cognates/drill') ||
    location.pathname.startsWith('/factory/drill') ||
    location.pathname === '/audio/dictation' ||
    location.pathname === '/audio/pairs' ||
    (location.pathname.startsWith('/grammar/') && location.pathname !== '/grammar/wechsel');

  const commands: Command[] = [
    {
      id: 'start',
      label: 'Start review session',
      hint: 'Heute',
      run: () => {
        reset();
        navigate('/review');
      },
    },
    { id: 'heute', label: 'Go to Heute', run: () => navigate('/') },
    { id: 'read', label: 'Go to Reader', hint: 'Texts', run: () => navigate('/read') },
    {
      id: 'import',
      label: 'Paste a German text',
      hint: 'Reader',
      run: () => navigate('/read/import'),
    },
    { id: 'grammar', label: 'Go to Grammar Lab', run: () => navigate('/grammar') },
    { id: 'produce', label: 'Go to Production', run: () => navigate('/produce') },
    { id: 'write', label: 'Free write', hint: 'Produce', run: () => navigate('/produce/write') },
    { id: 'speakmin', label: 'Speak-a-Minute', hint: 'Produce', run: () => navigate('/produce/speak') },
    { id: 'transform', label: 'Drill: Transform Gym', hint: 'Produce', run: () => navigate('/produce/transform') },
    { id: 'chunks', label: 'Drill: Chunk Builder', hint: 'Produce', run: () => navigate('/produce/chunks') },
    {
      id: 'wechsel',
      label: 'Sandbox: Wohin or wo?',
      hint: 'Grammar',
      run: () => navigate('/grammar/wechsel'),
    },
    {
      id: 'adjectives',
      label: 'Drill: Adjective endings',
      hint: 'Grammar',
      run: () => navigate('/grammar/adjectives'),
    },
    {
      id: 'case',
      label: 'Drill: The Case Machine',
      hint: 'Grammar',
      run: () => navigate('/grammar/case'),
    },
    {
      id: 'order',
      label: 'Drill: Word order builder',
      hint: 'Grammar',
      run: () => navigate('/grammar/order'),
    },
    {
      id: 'verbsys',
      label: 'Drill: Verb systems',
      hint: 'Grammar',
      run: () => navigate('/grammar/verbs'),
    },
    {
      id: 'particles',
      label: 'Drill: Modal particles',
      hint: 'Grammar',
      run: () => navigate('/grammar/particles'),
    },
    {
      id: 'connectors',
      label: 'Drill: Connectors ladder',
      hint: 'Grammar',
      run: () => navigate('/grammar/connectors'),
    },
    {
      id: 'nominal',
      label: 'Drill: Nominalstil ↔ Verbalstil',
      hint: 'Grammar',
      run: () => navigate('/grammar/nominalisation'),
    },
    { id: 'audio', label: 'Go to Ear and mouth', hint: 'Audio', run: () => navigate('/audio') },
    {
      id: 'dictation',
      label: 'Drill: Diktat',
      hint: 'Audio',
      run: () => navigate('/audio/dictation'),
    },
    {
      id: 'pairs',
      label: 'Drill: Minimal pairs',
      hint: 'Audio',
      run: () => navigate('/audio/pairs'),
    },
    { id: 'shadow', label: 'Drill: Shadowing', hint: 'Audio', run: () => navigate('/audio/shadow') },
    {
      id: 'pronounce',
      label: 'Drill: Read aloud',
      hint: 'Audio',
      run: () => navigate('/audio/pronounce'),
    },
    { id: 'cognates', label: 'Go to Cognate Bridge', run: () => navigate('/cognates') },
    {
      id: 'guess-de',
      label: 'Drill: Guess the German',
      hint: 'Cognates',
      run: () => navigate('/cognates/drill/guess-de'),
    },
    {
      id: 'guess-en',
      label: 'Drill: Reverse (German → English)',
      hint: 'Cognates',
      run: () => navigate('/cognates/drill/guess-en'),
    },
    {
      id: 'false-friend',
      label: 'Drill: False Friend Minefield',
      hint: 'Cognates',
      run: () => navigate('/cognates/drill/false-friend'),
    },
    { id: 'factory', label: 'Go to Word Factory', run: () => navigate('/factory') },
    {
      id: 'gender-reflex',
      label: 'Drill: Gender Reflex',
      hint: 'Factory',
      run: () => navigate('/factory/drill/gender-reflex'),
    },
    {
      id: 'compound-gender',
      label: 'Drill: Compound gender',
      hint: 'Factory',
      run: () => navigate('/factory/drill/compound-gender'),
    },
    {
      id: 'compound-build',
      label: 'Drill: Build the compound',
      hint: 'Factory',
      run: () => navigate('/factory/drill/compound-build'),
    },
    {
      id: 'compound-gloss',
      label: 'Drill: Compound from the gloss',
      hint: 'Factory',
      run: () => navigate('/factory/drill/compound-gloss'),
    },
    {
      id: 'prefix-meaning',
      label: 'Drill: Prefix meaning and separability',
      hint: 'Factory',
      run: () => navigate('/factory/drill/prefix-meaning'),
    },
    {
      id: 'prefix-separate',
      label: 'Drill: Separate the prefix',
      hint: 'Factory',
      run: () => navigate('/factory/drill/prefix-separate'),
    },
    {
      id: 'prefix-hold',
      label: 'Drill: Hold the stem (listening)',
      hint: 'Factory',
      run: () => navigate('/factory/drill/prefix-hold'),
    },
    { id: 'prefix-map', label: 'Open the prefix map', run: () => navigate('/factory/prefixes') },
    { id: 'report', label: 'Weekly report', hint: 'Diagnostics', run: () => navigate('/report') },
    { id: 'exam', label: 'Mock exam', hint: 'Diagnostics', run: () => navigate('/report/exam') },
    { id: 'settings', label: 'Go to Settings', run: () => navigate('/settings') },
    {
      id: 'export',
      label: 'Export progress',
      hint: 'JSON',
      run: async () => {
        saveJson(await exportProgress(), suggestedFilename());
      },
    },
  ];

  useHotkeys({
    'mod+k': { allowInInput: true, run: () => setPaletteOpen((open) => !open) },
  });

  return (
    <div className="min-h-full">
      {/* Keyboard-first means the nav is a real tab stop, so there has to be a
          way past it. Visible only when focused. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-ink-100 focus:px-3 focus:py-2 focus:text-sm focus:text-ink-950"
      >
        Skip to content
      </a>

      {!inSession && (
        <header className="border-b border-ink-800">
          <div className="mx-auto flex max-w-2xl items-center gap-6 px-6 py-3">
            <span className="font-medium tracking-tight text-ink-100">Sprachwerk</span>
            <nav className="flex gap-4" aria-label="Main">
              {NAV.map((entry) => (
                <NavLink
                  key={entry.to}
                  to={entry.to}
                  className={({ isActive }) =>
                    `text-sm transition-colors ${
                      isActive ? 'text-ink-100' : 'text-ink-500 hover:text-ink-300'
                    }`
                  }
                >
                  {entry.label}
                </NavLink>
              ))}
            </nav>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="ml-auto flex items-center gap-1 font-mono text-2xs text-ink-600 transition-colors hover:text-ink-400"
            >
              <span className="kbd">⌘</span>
              <span className="kbd">K</span>
            </button>
          </div>
        </header>
      )}

      <PlanBar />

      <main id="main" tabIndex={-1} className="px-6 py-10">
        <Outlet />
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />
    </div>
  );
}
