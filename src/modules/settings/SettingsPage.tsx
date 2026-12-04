import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../../store/settings';
import { GenderLegend } from '../../components/GenderChip';
import { exportProgress, importProgress, suggestedFilename } from '../../db/transfer';
import { saveJson } from '../../lib/download';
import {
  formatBytes,
  PERSIST_COPY,
  requestPersistence,
  storageStatus,
  type StorageStatus,
} from '../../db/persist';
import { pausedReason, sinceLabel, useBackup } from '../../lib/useBackup';
import {
  germanVoices,
  isSupported,
  loadVoices,
  speak,
  MAX_RATE,
  MIN_RATE,
  type VoiceOption,
} from '../../audio/tts';
import { VoiceWarning } from '../../components/VoiceWarning';
import { MAX_RETENTION, MIN_RETENTION } from '../../srs/fsrs';
import { CONTENT_VERSION } from '../../content/load';
import { SCHEMA_VERSION } from '../../db/migrations';

const SAMPLE = 'Ich hätte gern einen Kaffee mit Milch.';

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-ink-800 py-4 last:border-0">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <div className="text-sm text-ink-100">{label}</div>
          {hint && <div className="mt-0.5 text-2xs leading-relaxed text-ink-500">{hint}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-3">{children}</div>
      </div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`h-5 w-9 rounded-full border transition-colors ${
        checked ? 'border-ink-400 bg-ink-300' : 'border-ink-600 bg-ink-800'
      }`}
    >
      <span
        className={`block h-3.5 w-3.5 rounded-full bg-ink-950 transition-transform ${
          checked ? 'translate-x-[1.15rem]' : 'translate-x-[0.15rem]'
        }`}
      />
    </button>
  );
}

export function SettingsPage() {
  const { settings, update } = useSettings();
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [status, setStatus] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const backup = useBackup();

  useEffect(() => {
    void loadVoices().then(setVoices);
  }, []);

  // Read-only. main.tsx already asked for persistence at boot; asking again
  // here would re-prompt in Firefox on every visit to this page.
  useEffect(() => {
    void storageStatus().then(setStorage);
  }, []);

  const de = germanVoices(voices);

  const handleProtect = async (): Promise<void> => {
    const next = await requestPersistence();
    setStorage(next);
    setStatus(
      next.state === 'persistent'
        ? { tone: 'ok', text: 'Storage is now protected from automatic deletion.' }
        : {
            tone: 'bad',
            text: 'The browser declined. Install this as an app (or use the macOS build) and try again — browsers grant persistence far more readily to installed apps. Export regularly either way.',
          },
    );
  };

  const handleExport = async (): Promise<void> => {
    saveJson(await exportProgress(), suggestedFilename());
    setStatus({ tone: 'ok', text: 'Exported.' });
  };

  const handleImport = async (file: File): Promise<void> => {
    const confirmed = window.confirm(
      'Importing replaces ALL current progress — cards, scheduling, and the error log. Export first if you are unsure. Continue?',
    );
    if (!confirmed) return;
    try {
      const report = await importProgress(await file.text());
      setStatus({
        tone: 'ok',
        text: `Imported ${report.cards} cards, ${report.errors} error events.${
          report.contentVersionMatches
            ? ''
            : ` Note: export was made against content ${report.importedContentVersion}, this build has ${CONTENT_VERSION}.`
        }`,
      });
      await useSettings.getState().load();
    } catch (error) {
      setStatus({ tone: 'bad', text: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-8 text-lg font-medium text-ink-50">Settings</h1>

      <section className="panel px-5">
        <div className="border-b border-ink-800 py-3">
          <div className="label">Scheduling</div>
        </div>

        <Row
          label="Desired retention"
          hint="FSRS target. Higher means shorter intervals and more reviews per day. 0.90 is the default and hard to improve on."
        >
          <input
            type="range"
            min={MIN_RETENTION}
            max={MAX_RETENTION}
            step={0.01}
            value={settings.retention}
            onChange={(event) => void update({ retention: Number(event.target.value) })}
            className="w-40"
            aria-label="Desired retention"
          />
          <span className="w-10 text-right font-mono text-sm tabular-nums text-ink-200">
            {settings.retention.toFixed(2)}
          </span>
        </Row>

        <Row label="New cards per day" hint="Cards introduced for the first time.">
          <input
            type="number"
            min={0}
            max={200}
            value={settings.dailyNewLimit}
            onChange={(event) => void update({ dailyNewLimit: Number(event.target.value) })}
            className="field w-20 text-right font-mono tabular-nums"
            aria-label="New cards per day"
          />
        </Row>

        <Row label="Review cap per day" hint="0 means no cap. Capping reviews grows a backlog.">
          <input
            type="number"
            min={0}
            max={2000}
            value={settings.dailyReviewLimit}
            onChange={(event) => void update({ dailyReviewLimit: Number(event.target.value) })}
            className="field w-20 text-right font-mono tabular-nums"
            aria-label="Review cap per day"
          />
        </Row>

        <Row label="Leech threshold" hint="Lapses before a card is suspended and offered for rewording.">
          <input
            type="number"
            min={2}
            max={20}
            value={settings.leechThreshold}
            onChange={(event) => void update({ leechThreshold: Number(event.target.value) })}
            className="field w-20 text-right font-mono tabular-nums"
            aria-label="Leech threshold"
          />
        </Row>
      </section>

      <section className="panel mt-4 px-5">
        <div className="border-b border-ink-800 py-3">
          <div className="label">Typing</div>
        </div>

        <Row
          label="Convert ae / oe / ue"
          hint="Typing ae becomes ä. Backspace immediately after undoes it. Not applied after a, e, o or q, so Bauer and neue are safe."
        >
          <Toggle
            checked={settings.umlautAutoConvert}
            onChange={(value) => void update({ umlautAutoConvert: value })}
            label="Convert ae, oe, ue"
          />
        </Row>

        <Row
          label="Convert ss → ß"
          hint="Spec default is on. Worth knowing: ss is a real digraph in essen, Wasser, dass, Fluss — with this on you will be pressing Backspace fairly often."
        >
          <Toggle
            checked={settings.umlautAutoConvertSS}
            onChange={(value) => void update({ umlautAutoConvertSS: value })}
            label="Convert ss to eszett"
          />
        </Row>
      </section>

      <section className="panel mt-4 px-5">
        <div className="border-b border-ink-800 py-3">
          <div className="label">Audio</div>
        </div>

        <Row label="Voice" hint={isSupported() ? undefined : 'This browser has no speech synthesis.'}>
          <select
            value={settings.ttsVoiceURI ?? ''}
            onChange={(event) => void update({ ttsVoiceURI: event.target.value || null })}
            className="field w-56"
            aria-label="Voice"
          >
            <option value="">Automatic (first de-DE)</option>
            {de.map((voice) => (
              <option key={voice.uri} value={voice.uri}>
                {voice.name} ({voice.lang})
              </option>
            ))}
          </select>
        </Row>

        {de.length === 0 && isSupported() && (
          <div className="pb-3">
            <VoiceWarning className="mb-0" />
          </div>
        )}

        <Row label="Rate">
          <input
            type="range"
            min={MIN_RATE}
            max={MAX_RATE}
            step={0.05}
            value={settings.ttsRate}
            onChange={(event) => void update({ ttsRate: Number(event.target.value) })}
            className="w-40"
            aria-label="Speech rate"
          />
          <span className="w-10 text-right font-mono text-sm tabular-nums text-ink-200">
            {settings.ttsRate.toFixed(2)}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() =>
              speak(SAMPLE, { voiceURI: settings.ttsVoiceURI, rate: settings.ttsRate })
            }
          >
            Test
          </button>
        </Row>
      </section>

      <section className="panel mt-4 px-5">
        <div className="border-b border-ink-800 py-3">
          <div className="label">Your data</div>
        </div>

        {/* The folder is the only copy that outlives this machine without the
            learner remembering anything, so it comes before manual export. */}
        <Row
          label="Backup folder"
          hint={
            backup.available
              ? 'Every few minutes, and after each session, your whole progress is written here as one file. Pick a folder inside iCloud Drive, Dropbox or Google Drive and it reaches your other machines too. This is backup and restore, not sync: studying on two machines at once means one of them wins.'
              : 'This browser cannot write to a folder on its own, so progress has to be exported by hand. The macOS app can, and so can Chrome and Edge.'
          }
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            {backup.label && (
              <span className="font-mono text-2xs text-ink-300">{backup.label}</span>
            )}
            <button
              type="button"
              className="btn"
              disabled={!backup.available || backup.busy}
              onClick={() => void backup.choose()}
            >
              {backup.label ? 'Change…' : 'Choose…'}
            </button>
            {backup.label && (
              <button
                type="button"
                className="btn"
                disabled={backup.busy}
                onClick={() => void backup.forget()}
              >
                Forget
              </button>
            )}
          </div>
        </Row>

        {backup.available && backup.readiness !== 'unset' && (
          <Row
            label="Last backup"
            hint={
              backup.journal.lastError
                ? backup.journal.lastError
                : backup.readiness === 'needs-permission'
                  ? pausedReason(backup.kind)
                  : 'Written automatically, a couple of minutes after you stop and at the end of each session. Pressing the button does it now.'
            }
          >
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span
                className={`font-mono text-2xs ${
                  backup.journal.lastError ? 'text-bad' : 'text-ok'
                }`}
              >
                {backup.journal.lastError ? '!' : '\u2713'} {sinceLabel(backup.journal.lastOkAt)}
              </span>
              {backup.journal.lastBytes != null && (
                <span className="font-mono text-2xs text-ink-500">
                  {formatBytes(backup.journal.lastBytes)}
                </span>
              )}
              {backup.readiness === 'needs-permission' ? (
                <button
                  type="button"
                  className="btn"
                  disabled={backup.busy}
                  onClick={() => void backup.resume()}
                >
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={backup.busy}
                  onClick={() => {
                    void backup.run().then((outcome) => {
                      if (!outcome) return;
                      setStatus(
                        outcome.status === 'written'
                          ? { tone: 'ok', text: `Backed up ${formatBytes(outcome.bytes)}.` }
                          : outcome.status === 'conflict'
                            ? {
                                tone: 'bad',
                                text: 'That folder holds more progress than this machine. Restore from it, or overwrite it deliberately.',
                              }
                            : outcome.status === 'failed'
                              ? { tone: 'bad', text: outcome.error }
                              : outcome.status === 'skipped' && outcome.reason === 'nothing-yet'
                                ? {
                                    tone: 'ok',
                                    text: 'Nothing to back up yet — do a session first.',
                                  }
                                : { tone: 'bad', text: 'Nothing was written.' },
                      );
                    });
                  }}
                >
                  Back up now
                </button>
              )}
            </div>
          </Row>
        )}

        {backup.conflict && (
          <Row
            label={backup.conflict.relation === 'diverged' ? 'Folder has diverged' : 'Folder is ahead'}
            hint={
              backup.conflict.relation === 'diverged'
                ? `That folder and this machine each hold work the other does not: ${backup.conflict.file.reviews} reviews there against ${backup.conflict.local.reviews} here, and the other counts differ too. Nothing can merge them — whichever you pick, the other side's work is lost. Export this machine first if you are unsure.`
                : `That folder holds ${backup.conflict.file.reviews} reviews; this machine has ${backup.conflict.local.reviews}. Automatic backups are paused so the better copy is not overwritten. Restoring replaces everything here. Overwriting replaces everything there, keeping one rotated copy behind it.`
            }
          >
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="btn"
                disabled={backup.busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      `Restoring replaces ALL progress on this machine with the copy in that folder: ${backup.conflict?.file.reviews ?? 0} reviews there against ${backup.conflict?.local.reviews ?? 0} here. Anything this machine has that the folder does not will be gone. Continue?`,
                    )
                  )
                    return;
                  void backup.restore().then(({ ok, text }) => {
                    setStatus({ tone: ok ? 'ok' : 'bad', text });
                  });
                }}
              >
                Restore from folder
              </button>
              <button
                type="button"
                className="btn"
                disabled={backup.busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      'The folder holds more progress than this machine. Overwriting replaces it with what is here. The previous backup is kept alongside as sprachwerk-progress.previous.json. Continue?',
                    )
                  )
                    return;
                  void backup.run({ force: true }).then((outcome) => {
                    setStatus(
                      outcome?.status === 'written'
                        ? { tone: 'ok', text: 'Folder overwritten.' }
                        : {
                            tone: 'bad',
                            text:
                              outcome?.status === 'failed'
                                ? outcome.error
                                : 'Nothing was written.',
                          },
                    );
                  });
                }}
              >
                Overwrite anyway
              </button>
            </div>
          </Row>
        )}

        {/* Whether the browser may delete this data is the single most
            consequential fact about it, and until now it was invisible. It sits
            above export because it is the reason export matters. */}
        <Row
          label="Storage"
          hint={storage ? PERSIST_COPY[storage.state].detail : 'Checking…'}
        >
          <div className="flex items-center gap-3">
            {storage && (
              <span className={`font-mono text-2xs ${PERSIST_COPY[storage.state].tone}`}>
                {PERSIST_COPY[storage.state].glyph} {PERSIST_COPY[storage.state].label}
              </span>
            )}
            {storage?.usage != null && (
              <span className="font-mono text-2xs text-ink-500">{formatBytes(storage.usage)}</span>
            )}
            {/* Only 'best-effort' can be acted on. In the macOS app the answer
                is already yes, and 'unsupported' means there is no API to ask. */}
            {storage?.state === 'best-effort' && (
              <button type="button" className="btn" onClick={() => void handleProtect()}>
                Protect
              </button>
            )}
          </div>
        </Row>

        <Row
          label="Export progress"
          hint="One JSON file: cards, scheduling, review history, error log, settings. Content is not included — it lives in /content."
        >
          <button type="button" className="btn" onClick={() => void handleExport()}>
            Export
          </button>
        </Row>

        <Row label="Import progress" hint="Replaces everything currently stored. You will be asked to confirm.">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void handleImport(file);
            }}
          />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Import…
          </button>
        </Row>

        {status && (
          <div
            className={`pb-4 text-2xs leading-relaxed ${
              status.tone === 'ok' ? 'text-ok' : 'text-bad'
            }`}
          >
            {status.text}
          </div>
        )}
      </section>

      <section className="panel mt-4 px-5">
        <div className="border-b border-ink-800 py-3">
          <div className="label">Gender colours</div>
        </div>
        <div className="py-4">
          <GenderLegend />
          <p className="mt-3 text-2xs leading-relaxed text-ink-500">
            Fixed for the whole app. Each chip carries three redundant cues — hue, shape and letter
            — so nothing depends on colour vision alone.
          </p>
        </div>
      </section>

      <p className="mt-6 font-mono text-2xs text-ink-600">
        content {CONTENT_VERSION} · db schema v{SCHEMA_VERSION}
      </p>
    </div>
  );
}
