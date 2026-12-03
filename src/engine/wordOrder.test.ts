import { describe, expect, it } from 'vitest';
import {
  assignFields,
  legalFrontings,
  renderTiles,
  validateOrder,
  type ClauseKind,
  type Tile,
  type TileRole,
} from './wordOrder';

let counter = 0;
const t = (text: string, role: TileRole): Tile => ({ id: `${role}-${counter++}`, text, role });

const check = (tiles: Tile[], kind: ClauseKind = 'main') => validateOrder(tiles, kind);
const rules = (tiles: Tile[], kind: ClauseKind = 'main') =>
  check(tiles, kind).violations.map((violation) => violation.rule);

describe('V2 in main clauses', () => {
  it('accepts subject first', () => {
    // Ich fahre morgen nach Berlin.
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('nach Berlin', 'lokal'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('accepts a fronted adverbial — anything may be the one constituent', () => {
    // Morgen fahre ich nach Berlin.
    const tiles = [
      t('Morgen', 'temporal'),
      t('fahre', 'finite-verb'),
      t('ich', 'pronoun-nom'),
      t('nach Berlin', 'lokal'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('rejects two constituents before the finite verb', () => {
    // *Morgen ich fahre nach Berlin.
    const tiles = [
      t('Morgen', 'temporal'),
      t('ich', 'pronoun-nom'),
      t('fahre', 'finite-verb'),
      t('nach Berlin', 'lokal'),
    ];
    expect(rules(tiles)).toContain('order.v2');
    expect(check(tiles).violations[0]?.message).toMatch(/second constituent/);
  });

  it('rejects a verb-first statement and says why it reads as a question', () => {
    const tiles = [t('Fahre', 'finite-verb'), t('ich', 'pronoun-nom'), t('morgen', 'temporal')];
    const violation = check(tiles).violations[0];
    expect(violation?.rule).toBe('order.v2');
    expect(violation?.message).toMatch(/yes\/no question/);
  });

  it('accepts a verb-first yes/no question', () => {
    const tiles = [t('Fährst', 'finite-verb'), t('du', 'pronoun-nom'), t('morgen', 'temporal')];
    expect(check(tiles, 'question-yesno').valid).toBe(true);
  });
});

describe('the Satzklammer', () => {
  it('accepts a participle closing the clause', () => {
    // Ich habe gestern einen Film gesehen.
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('gestern', 'temporal'),
      t('einen Film', 'object-acc'),
      t('gesehen', 'participle'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('rejects a participle stranded in the middle', () => {
    // *Ich habe gesehen einen Film.
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('gesehen', 'participle'),
      t('einen Film', 'object-acc'),
    ];
    expect(check(tiles).valid).toBe(false);
    expect(check(tiles).violations[0]?.message).toMatch(/closes the bracket/);
  });

  it('sends a separable prefix to the very end', () => {
    // Ich stehe jeden Tag um sechs Uhr auf.
    const good = [
      t('Ich', 'subject'),
      t('stehe', 'finite-verb'),
      t('jeden Tag', 'temporal'),
      t('auf', 'separable-prefix'),
    ];
    expect(check(good).valid).toBe(true);

    const bad = [
      t('Ich', 'subject'),
      t('stehe', 'finite-verb'),
      t('auf', 'separable-prefix'),
      t('jeden Tag', 'temporal'),
    ];
    expect(rules(bad)).toContain('order.separable-prefix');
  });

  it('draws the bracket around the middle field', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('gestern', 'temporal'),
      t('einen Film', 'object-acc'),
      t('gesehen', 'participle'),
    ];
    const fields = assignFields(tiles, 'main');
    expect(fields.find((f) => f.field === 'vorfeld')?.tiles.map((x) => x.text)).toEqual(['Ich']);
    expect(fields.find((f) => f.field === 'left-bracket')?.tiles.map((x) => x.text)).toEqual(['habe']);
    expect(fields.find((f) => f.field === 'mittelfeld')?.tiles.map((x) => x.text)).toEqual([
      'gestern',
      'einen Film',
    ]);
    expect(fields.find((f) => f.field === 'right-bracket')?.tiles.map((x) => x.text)).toEqual([
      'gesehen',
    ]);
  });
});

describe('subordinate clauses', () => {
  it('accepts the finite verb last', () => {
    // …, weil ich gestern einen Film gesehen habe.
    const tiles = [
      t('weil', 'conjunction'),
      t('ich', 'pronoun-nom'),
      t('gestern', 'temporal'),
      t('einen Film', 'object-acc'),
      t('gesehen', 'participle'),
      t('habe', 'finite-verb'),
    ];
    expect(check(tiles, 'subordinate').valid).toBe(true);
  });

  it('rejects V2 order after a subordinating conjunction', () => {
    // *…, weil ich habe einen Film gesehen.
    const tiles = [
      t('weil', 'conjunction'),
      t('ich', 'pronoun-nom'),
      t('habe', 'finite-verb'),
      t('einen Film', 'object-acc'),
      t('gesehen', 'participle'),
    ];
    expect(rules(tiles, 'subordinate')).toContain('order.verb-final');
  });

  it('requires the conjunction to open the clause', () => {
    const tiles = [
      t('ich', 'pronoun-nom'),
      t('weil', 'conjunction'),
      t('müde', 'modal-adverb'),
      t('bin', 'finite-verb'),
    ];
    expect(rules(tiles, 'subordinate')).toContain('order.verb-final');
  });

  /**
   * The exception that proves the learner has understood the rule rather than
   * memorised "verb goes last".
   */
  it('accepts the double infinitive, where the finite verb is NOT last', () => {
    // …, weil ich gestern habe arbeiten müssen.
    const tiles = [
      t('weil', 'conjunction'),
      t('ich', 'pronoun-nom'),
      t('gestern', 'temporal'),
      t('habe', 'finite-verb'),
      t('arbeiten', 'infinitive'),
      t('müssen', 'modal-infinitive'),
    ];
    expect(check(tiles, 'subordinate').valid).toBe(true);
  });

  it('rejects a double infinitive with the finite verb pushed to the end', () => {
    // *…, weil ich arbeiten müssen habe.
    const tiles = [
      t('weil', 'conjunction'),
      t('ich', 'pronoun-nom'),
      t('arbeiten', 'infinitive'),
      t('müssen', 'modal-infinitive'),
      t('habe', 'finite-verb'),
    ];
    const violation = check(tiles, 'subordinate').violations[0];
    expect(violation?.rule).toBe('order.verb-final');
    expect(violation?.message).toMatch(/does NOT go last/);
  });

  it('rejects the modal before the full verb', () => {
    // *… habe müssen arbeiten.
    const tiles = [
      t('weil', 'conjunction'),
      t('ich', 'pronoun-nom'),
      t('habe', 'finite-verb'),
      t('müssen', 'modal-infinitive'),
      t('arbeiten', 'infinitive'),
    ];
    expect(check(tiles, 'subordinate').valid).toBe(false);
  });
});

describe('TeKaMoLo in the middle field', () => {
  it('accepts time, reason, manner, place in order', () => {
    // Ich fahre morgen wegen der Arbeit mit dem Zug nach Berlin.
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('wegen der Arbeit', 'kausal'),
      t('mit dem Zug', 'modal-adverb'),
      t('nach Berlin', 'lokal'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('rejects place before time and names both', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('nach Berlin', 'lokal'),
      t('morgen', 'temporal'),
    ];
    const violation = check(tiles).violations[0];
    expect(violation?.rule).toBe('order.tekamolo');
    expect(violation?.message).toMatch(/morgen/);
    expect(violation?.message).toMatch(/nach Berlin/);
  });

  it('allows a gap in the sequence', () => {
    // Only temporal and local present — still in order.
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('nach Berlin', 'lokal'),
    ];
    expect(check(tiles).valid).toBe(true);
  });
});

describe('pronoun and object order', () => {
  it('accepts dative before accusative for nouns', () => {
    // Ich gebe dem Mann das Buch.
    const tiles = [
      t('Ich', 'subject'),
      t('gebe', 'finite-verb'),
      t('dem Mann', 'object-dat'),
      t('das Buch', 'object-acc'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('accepts accusative before dative for pronouns — the reversal', () => {
    // Ich gebe es ihm.
    const tiles = [
      t('Ich', 'subject'),
      t('gebe', 'finite-verb'),
      t('es', 'pronoun-acc'),
      t('ihm', 'pronoun-dat'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('rejects dative before accusative for pronouns', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('gebe', 'finite-verb'),
      t('ihm', 'pronoun-dat'),
      t('es', 'pronoun-acc'),
    ];
    const violation = check(tiles).violations.find((v) => v.rule === 'order.pronoun');
    expect(violation).toBeDefined();
    expect(violation?.message).toMatch(/reversal/);
  });

  it('rejects accusative before dative for nouns', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('gebe', 'finite-verb'),
      t('das Buch', 'object-acc'),
      t('dem Mann', 'object-dat'),
    ];
    expect(rules(tiles)).toContain('order.pronoun');
  });

  it('pushes pronouns ahead of full noun phrases', () => {
    // Ich habe es dem Mann gegeben.
    const good = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('es', 'pronoun-acc'),
      t('dem Mann', 'object-dat'),
      t('gegeben', 'participle'),
    ];
    expect(check(good).valid).toBe(true);

    const bad = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('dem Mann', 'object-dat'),
      t('es', 'pronoun-acc'),
      t('gegeben', 'participle'),
    ];
    expect(rules(bad)).toContain('order.pronoun');
  });
});

describe('legalFrontings — word order as a rhetorical choice', () => {
  it('offers every constituent that may take the Vorfeld', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('nach Berlin', 'lokal'),
    ];
    const options = legalFrontings(tiles, 'main');
    const fronted = options.map((option) => option[0]?.text);
    expect(fronted).toContain('Ich');
    expect(fronted).toContain('morgen');
    expect(fronted).toContain('nach Berlin');
  });

  it('never offers a non-finite verb part in the Vorfeld', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('einen Film', 'object-acc'),
      t('gesehen', 'participle'),
    ];
    for (const option of legalFrontings(tiles, 'main')) {
      expect(option[0]?.role).not.toBe('participle');
    }
  });

  it('every option it returns actually validates', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('nach Berlin', 'lokal'),
    ];
    for (const option of legalFrontings(tiles, 'main')) {
      expect(validateOrder(option, 'main').valid, renderTiles(option)).toBe(true);
    }
  });

  it('keeps the finite verb second in every option', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('fahre', 'finite-verb'),
      t('morgen', 'temporal'),
      t('nach Berlin', 'lokal'),
    ];
    for (const option of legalFrontings(tiles, 'main')) {
      expect(option[1]?.role).toBe('finite-verb');
    }
  });
});

describe('negation', () => {
  it('accepts nicht late in the middle field', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('das Buch', 'object-acc'),
      t('nicht', 'negation'),
      t('gelesen', 'participle'),
    ];
    expect(check(tiles).valid).toBe(true);
  });

  it('rejects nicht before the object', () => {
    const tiles = [
      t('Ich', 'subject'),
      t('habe', 'finite-verb'),
      t('nicht', 'negation'),
      t('das Buch', 'object-acc'),
      t('gelesen', 'participle'),
    ];
    expect(rules(tiles)).toContain('order.tekamolo');
  });
});

describe('every violation names a mechanism', () => {
  it('never returns a bare "wrong"', () => {
    const broken: [Tile[], ClauseKind][] = [
      [[t('Morgen', 'temporal'), t('ich', 'pronoun-nom'), t('fahre', 'finite-verb')], 'main'],
      [[t('weil', 'conjunction'), t('ich', 'pronoun-nom'), t('bin', 'finite-verb'), t('müde', 'modal-adverb')], 'subordinate'],
      [[t('Ich', 'subject'), t('fahre', 'finite-verb'), t('nach Berlin', 'lokal'), t('morgen', 'temporal')], 'main'],
    ];
    for (const [tiles, kind] of broken) {
      const result = validateOrder(tiles, kind);
      expect(result.valid).toBe(false);
      for (const violation of result.violations) {
        expect(violation.message.length).toBeGreaterThan(30);
        expect(violation.tileIds.length).toBeGreaterThan(0);
        expect(violation.label.length).toBeGreaterThan(0);
      }
    }
  });
});
