/**
 * The session plan (SPEC §3.7/§3.8, and the brief: "one button, no decisions").
 *
 * "Decisions are where study time dies" is exactly right, and it is why this
 * screen exists. It assembles a ~90-minute block from what is actually due, what
 * is actually weakest and which text is actually at the right coverage, then
 * runs the segments back to back with no menu in between.
 *
 * The plan is built from MEASUREMENTS, not from a fixed syllabus: due count
 * decides the review segment's length, the error log decides which grammar
 * module appears, and the coverage meter decides which text. If the numbers say
 * something different tomorrow, the plan is different tomorrow.
 */
import { db } from '../../db/schema';
import { countQueue } from '../../srs/queue';
import { topWeakSpots } from '../../srs/errorLog';
import { loadReaderTexts, readerSources } from '../../content/load';
import { rankTexts } from '../../engine/coverage';
import { lexemeStateMap } from '../../db/lexemes';
import type { KnownState, SkillTag } from '../../types';

export type SegmentKind = 'review' | 'gauntlet' | 'grammar' | 'read' | 'shadow' | 'write';

export interface PlanSegment {
  kind: SegmentKind;
  label: string;
  /** Why this segment is in today's plan, in one line. */
  because: string;
  minutes: number;
  route: string;
}

export interface SessionPlan {
  segments: PlanSegment[];
  totalMinutes: number;
  /** The weak tags that shaped the plan, worst first. */
  weakTags: SkillTag[];
}

/** Roughly where a weak tag should send you. */
const TAG_ROUTE: { match: (tag: string) => boolean; route: string; label: string }[] = [
  { match: (tag) => tag.startsWith('case.wechselprep'), route: '/grammar/wechsel', label: 'Wohin or wo?' },
  { match: (tag) => tag.startsWith('adj.'), route: '/grammar/adjectives', label: 'Adjective endings' },
  { match: (tag) => tag.startsWith('case.'), route: '/grammar/case', label: 'The Case Machine' },
  { match: (tag) => tag.startsWith('order.'), route: '/grammar/order', label: 'Word order builder' },
  { match: (tag) => tag.startsWith('verb.strong') || tag.startsWith('verb.perfekt'), route: '/grammar/verbs', label: 'Verb systems' },
  { match: (tag) => tag.startsWith('verb.'), route: '/grammar/verbs', label: 'Verb systems' },
  { match: (tag) => tag.startsWith('connector.'), route: '/grammar/connectors', label: 'Connectors ladder' },
  { match: (tag) => tag === 'nominalization', route: '/grammar/nominalisation', label: 'Nominalstil ↔ Verbalstil' },
  { match: (tag) => tag === 'particle.modal', route: '/grammar/particles', label: 'Modal particles' },
  { match: (tag) => tag.startsWith('pron.'), route: '/audio/pairs', label: 'Minimal pairs' },
  { match: (tag) => tag.startsWith('cognate.'), route: '/cognates', label: 'Cognate Bridge' },
  { match: (tag) => tag.startsWith('morph.'), route: '/factory', label: 'Word Factory' },
  { match: (tag) => tag === 'plural.formation' || tag === 'gender.assignment', route: '/factory/drill/gender-reflex', label: 'Gender Reflex' },
];

function routeForTag(tag: SkillTag): { route: string; label: string } {
  return (
    TAG_ROUTE.find((entry) => entry.match(tag)) ?? {
      route: '/grammar',
      label: 'Grammar Lab',
    }
  );
}

export const TARGET_MINUTES = 90;

/**
 * Builds today's block. Segment lengths are proportional to what is waiting
 * rather than fixed, so a day with 90 cards due does not spend the same twenty
 * minutes on review as a day with six.
 */
export async function buildSessionPlan(now: Date = new Date()): Promise<SessionPlan> {
  const [cards, weak, states] = await Promise.all([
    db.cards.toArray(),
    topWeakSpots(3, { days: 14 }),
    lexemeStateMap(),
  ]);

  const counts = countQueue(cards, now);
  const segments: PlanSegment[] = [];

  // 1. Reviews. Roughly six cards a minute, floored and capped so the block
  //    stays balanced even on a backlog day.
  const reviewMinutes = Math.min(35, Math.max(10, Math.round((counts.due + counts.newAvailable) / 6)));
  segments.push({
    kind: 'review',
    label: 'Due reviews',
    because:
      counts.due > 0
        ? `${counts.due} cards are due and ${counts.newAvailable} are new`
        : 'nothing is due, so this is new material only',
    minutes: reviewMinutes,
    route: '/review',
  });

  // 2. The weakest measured skill, if there is one.
  if (weak.length > 0) {
    const worst = weak[0]!;
    const destination = routeForTag(worst.skillTag);
    segments.push({
      kind: 'grammar',
      label: destination.label,
      because: `${worst.skillTag} is your weakest measured skill — ${worst.errors} errors in ${worst.attempts} attempts`,
      minutes: 15,
      route: destination.route,
    });
    segments.push({
      kind: 'gauntlet',
      label: 'Weak Spot Gauntlet',
      because: `15 cards drawn only from ${weak.map((stat) => stat.skillTag).join(', ')}`,
      minutes: 10,
      route: '/review?gauntlet=1',
    });
  }

  // 3. A reader text at the right coverage.
  const stateOf = (lemma: string): KnownState => states.get(lemma) ?? 'unknown';
  const texts = [...loadReaderTexts(), ...(await db.importedTexts.toArray())];
  const ranked = texts
    .map((text) => rankTexts([text], { ...readerSources(text).lemmatise, stateOf })[0]!)
    .sort((a, b) => a.coverage.distanceFromIdeal - b.coverage.distanceFromIdeal);
  const best = ranked[0];
  if (best) {
    segments.push({
      kind: 'read',
      label: `Read: ${best.text.title}`,
      because: `${(best.coverage.ratio * 100).toFixed(0)}% known — ${
        best.verdict === 'just-right' ? 'right in the i+1 band' : 'the closest you have to it'
      }`,
      minutes: 20,
      route: `/read/${best.text.id}`,
    });
  }

  // 4. Shadowing, then writing. Production last, because it is the most
  //    expensive and benefits from the input that came before it.
  segments.push({
    kind: 'shadow',
    label: 'Shadowing',
    because: 'output practice on sentences you have already met today',
    minutes: 10,
    route: '/audio/shadow',
  });
  segments.push({
    kind: 'write',
    label: 'Free write',
    because: 'the day’s prompt, with a model answer to compare against',
    minutes: 15,
    route: '/produce/write',
  });

  return {
    segments,
    totalMinutes: segments.reduce((sum, segment) => sum + segment.minutes, 0),
    weakTags: weak.map((stat) => stat.skillTag),
  };
}
