import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Dashboard } from './modules/heute/Dashboard';
import { SessionRunner } from './modules/review/SessionRunner';

/**
 * The dashboard and the review runner load eagerly: they are the first screen
 * and the one reached from it, and a spinner on the daily path would be felt
 * every single day.
 *
 * Everything else is split. The Reader carries twelve texts, the audio modules
 * carry the recorder and the ASR wrapper, and the exam module carries four full
 * papers — none of which should be parsed on a boot that goes straight into a
 * review session. The service worker precaches every chunk, so splitting costs
 * nothing offline: the network is never touched either way.
 */
const ReaderHub = lazy(() => import('./modules/reader/ReaderHub').then((m) => ({ default: m.ReaderHub })));
const ReaderView = lazy(() => import('./modules/reader/ReaderView').then((m) => ({ default: m.ReaderView })));
const Comprehension = lazy(() => import('./modules/reader/Comprehension').then((m) => ({ default: m.Comprehension })));
const ImportText = lazy(() => import('./modules/reader/ImportText').then((m) => ({ default: m.ImportText })));

const CognateHub = lazy(() => import('./modules/cognates/CognateHub').then((m) => ({ default: m.CognateHub })));
const RuleCardPage = lazy(() => import('./modules/cognates/RuleCard').then((m) => ({ default: m.RuleCardPage })));
const CognateDrillPage = lazy(() => import('./modules/cognates/DrillRunner').then((m) => ({ default: m.CognateDrillPage })));

const FactoryHub = lazy(() => import('./modules/factory/FactoryHub').then((m) => ({ default: m.FactoryHub })));
const PrefixMatrixPage = lazy(() => import('./modules/factory/PrefixMatrix').then((m) => ({ default: m.PrefixMatrixPage })));
const FactoryDrillPage = lazy(() => import('./modules/factory/FactoryDrill').then((m) => ({ default: m.FactoryDrillPage })));

const AudioHub = lazy(() => import('./modules/audio/AudioHub').then((m) => ({ default: m.AudioHub })));
const DictationPage = lazy(() => import('./modules/audio/Dictation').then((m) => ({ default: m.DictationPage })));
const MinimalPairsPage = lazy(() => import('./modules/audio/MinimalPairs').then((m) => ({ default: m.MinimalPairsPage })));
const ShadowingPage = lazy(() => import('./modules/audio/Shadowing').then((m) => ({ default: m.ShadowingPage })));
const PronunciationPage = lazy(() => import('./modules/audio/Pronunciation').then((m) => ({ default: m.PronunciationPage })));

const GrammarHub = lazy(() => import('./modules/grammar/GrammarHub').then((m) => ({ default: m.GrammarHub })));
const WechselSandbox = lazy(() => import('./modules/grammar/WechselSandbox').then((m) => ({ default: m.WechselSandbox })));
const AdjectiveEngine = lazy(() => import('./modules/grammar/AdjectiveEngine').then((m) => ({ default: m.AdjectiveEngine })));
const CaseMachine = lazy(() => import('./modules/grammar/CaseMachine').then((m) => ({ default: m.CaseMachine })));
const WordOrderBuilder = lazy(() => import('./modules/grammar/WordOrderBuilder').then((m) => ({ default: m.WordOrderBuilder })));
const VerbSystems = lazy(() => import('./modules/grammar/VerbSystems').then((m) => ({ default: m.VerbSystems })));
const ParticlesPage = lazy(() => import('./modules/grammar/Particles').then((m) => ({ default: m.ParticlesPage })));
const ConnectorsPage = lazy(() => import('./modules/grammar/Particles').then((m) => ({ default: m.ConnectorsPage })));
const NominalisationPage = lazy(() => import('./modules/grammar/Particles').then((m) => ({ default: m.NominalisationPage })));

const ProduceHub = lazy(() => import('./modules/produce/ProduceHub').then((m) => ({ default: m.ProduceHub })));
const FreeWrite = lazy(() => import('./modules/produce/FreeWrite').then((m) => ({ default: m.FreeWrite })));
const SpeakAMinute = lazy(() => import('./modules/produce/FreeWrite').then((m) => ({ default: m.SpeakAMinute })));
const TransformGym = lazy(() => import('./modules/produce/TransformGym').then((m) => ({ default: m.TransformGym })));
const ChunkBuilder = lazy(() => import('./modules/produce/TransformGym').then((m) => ({ default: m.ChunkBuilder })));

const WeeklyReportPage = lazy(() => import('./modules/report/WeeklyReport').then((m) => ({ default: m.WeeklyReportPage })));
const MockExamPage = lazy(() => import('./modules/report/MockExam').then((m) => ({ default: m.MockExamPage })));
const SettingsPage = lazy(() => import('./modules/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

/** Announced politely so a screen reader is told a route is loading. */
function RouteFallback() {
  return (
    <p role="status" aria-live="polite" className="py-24 text-center text-2xs text-ink-600">
      Loading…
    </p>
  );
}

/**
 * Hash routing on purpose: SPEC §1 wants this deployable as a folder of static
 * files, and hash routes need no server rewrite rules to survive a refresh.
 */
export function Router() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route
            element={
              <Suspense fallback={<RouteFallback />}>
                <Outlet />
              </Suspense>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/review" element={<SessionRunner />} />
            <Route path="/cognates" element={<CognateHub />} />
            <Route path="/cognates/rule/:ruleId" element={<RuleCardPage />} />
            <Route path="/cognates/drill/:kind" element={<CognateDrillPage />} />
            <Route path="/factory" element={<FactoryHub />} />
            <Route path="/factory/prefixes" element={<PrefixMatrixPage />} />
            <Route path="/factory/drill/:kind" element={<FactoryDrillPage />} />
            <Route path="/read" element={<ReaderHub />} />
            {/* `import` before `:textId` — a literal segment must win over the param. */}
            <Route path="/read/import" element={<ImportText />} />
            <Route path="/read/:textId" element={<ReaderView />} />
            <Route path="/read/:textId/questions" element={<Comprehension />} />
            <Route path="/audio" element={<AudioHub />} />
            <Route path="/audio/dictation" element={<DictationPage />} />
            <Route path="/audio/pairs" element={<MinimalPairsPage />} />
            <Route path="/audio/shadow" element={<ShadowingPage />} />
            <Route path="/audio/pronounce" element={<PronunciationPage />} />
            <Route path="/grammar" element={<GrammarHub />} />
            <Route path="/grammar/wechsel" element={<WechselSandbox />} />
            <Route path="/grammar/adjectives" element={<AdjectiveEngine />} />
            <Route path="/grammar/case" element={<CaseMachine />} />
            <Route path="/grammar/order" element={<WordOrderBuilder />} />
            <Route path="/grammar/verbs" element={<VerbSystems />} />
            <Route path="/grammar/particles" element={<ParticlesPage />} />
            <Route path="/grammar/connectors" element={<ConnectorsPage />} />
            <Route path="/grammar/nominalisation" element={<NominalisationPage />} />
            <Route path="/produce" element={<ProduceHub />} />
            <Route path="/produce/write" element={<FreeWrite />} />
            <Route path="/produce/speak" element={<SpeakAMinute />} />
            <Route path="/produce/transform" element={<TransformGym />} />
            <Route path="/produce/chunks" element={<ChunkBuilder />} />
            <Route path="/report" element={<WeeklyReportPage />} />
            <Route path="/report/exam" element={<MockExamPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
    </HashRouter>
  );
}
