/**
 * Says plainly when there is no German voice (SPEC §3.6.1).
 *
 * An audio module that silently falls back to an English voice reading German
 * text does active harm — it models wrong pronunciation while looking like it is
 * working. So the check runs on mount and the remedy is spelled out for the
 * operating system the learner is actually on.
 */
import { useEffect, useState } from 'react';
import { voiceStatus, type VoiceStatus } from '../audio/tts';

export function VoiceWarning({ className = '' }: { className?: string }) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    void voiceStatus().then((value) => {
      if (!cancelled) setStatus(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status || status.health === 'ok') return null;

  return (
    <div className={`mb-5 rounded-lg border border-almost/40 bg-almost/10 p-4 ${className}`}>
      <p className="text-sm text-almost">
        {status.health === 'unsupported'
          ? 'No speech synthesis available here'
          : 'No German voice installed'}
      </p>
      <p className="mt-1.5 text-2xs leading-relaxed text-ink-300">
        {status.health === 'no-german-voice'
          ? 'Your system has ' +
            `${status.voices.length} voice${status.voices.length === 1 ? '' : 's'}, none of them German. ` +
            'Playing German text with an English voice would teach you the wrong sounds, so playback is left to you to fix rather than faked.'
          : 'This module needs the Web Speech API.'}
      </p>
      {status.remedy && (
        <p className="mt-2 rounded bg-ink-950/50 px-3 py-2 font-mono text-2xs leading-relaxed text-ink-400">
          {status.remedy}
        </p>
      )}
    </div>
  );
}
