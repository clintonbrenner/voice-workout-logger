import { describe, expect, it } from 'vitest';
import { LIBRARY, LIBRARY_KNOWN, musclesFor, searchExercises } from '../src/library';
import { parseSet, type ParseContext } from '../src/parser';
import { PRESET_WORKOUTS } from '../src/data/presets';

const ARMS = PRESET_WORKOUTS[0].exercises.map((e) => e.name);
const ctx: ParseContext = { planExercises: ARMS, library: LIBRARY_KNOWN };

describe('exercise library', () => {
  it('is loaded and has no duplicate names', () => {
    expect(LIBRARY.length).toBeGreaterThan(600);
    const names = LIBRARY.map((x) => x.n.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('searches by name', () => {
    const r = searchExercises('dip', [], []).map((x) => x.name);
    expect(r).toEqual(expect.arrayContaining(['Bench Dips', 'Dip Machine']));
  });

  it('searches by machine and muscle together', () => {
    const r = searchExercises('cable triceps', [], []);
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => /cable/.test(x.detail))).toBe(true);
  });

  it('puts your plan and logged exercises before the library', () => {
    const r = searchExercises('pushdown', ARMS, ['Band Pushdown']);
    expect(r[0]).toMatchObject({ name: 'Rope Triceps Pushdown', source: 'plan' });
    expect(r[1]).toMatchObject({ name: 'Band Pushdown', source: 'yours' });
    expect(r.slice(2).every((x) => x.source === 'library')).toBe(true);
  });

  it('finds the muscles for an exercise, by name or close name', () => {
    expect(musclesFor('Bench Dips')?.primary).toEqual(['triceps']);
    expect(musclesFor('Preacher Curl')?.primary).toEqual(['biceps']);
    expect(musclesFor('Totally Made Up Move')).toBeNull();
  });
});

describe('voice: library and swaps', () => {
  it('recognizes a library exercise that is not in your plan', () => {
    const r = parseSet('dip machine 90 for 10', ctx);
    expect(r).toMatchObject({ exercise: 'Dip Machine', weightLb: 90, reps: 10, uncertain: [] });
  });

  it('your plan still wins over the library', () => {
    expect(parseSet('hammer curls 30 for 12', ctx).exercise).toBe('Dumbbell Hammer Curl');
  });

  it('"instead of pushdowns, dips 10" marks a swap', () => {
    const r = parseSet('instead of pushdowns, dips 10', ctx);
    expect(r).toMatchObject({ swappedFor: 'Rope Triceps Pushdown', reps: 10 });
    expect(r.exercise).toMatch(/dip/i);
  });

  it('"dips 10 instead of rope pushdown" works the other way round', () => {
    expect(parseSet('dips 10 instead of rope pushdown', ctx).swappedFor).toBe('Rope Triceps Pushdown');
  });

  it('"instead of hammer curls, cable curl 40 for 12" keeps "cable curl" as what you did', () => {
    const r = parseSet('instead of hammer curls, cable curl 40 for 12', { ...ctx, activeExercise: 'Rope Triceps Pushdown' });
    expect(r.swappedFor).toBe('Dumbbell Hammer Curl');
    expect(r.exercise).not.toBe('Rope Triceps Pushdown');
    expect(r.exercise).not.toBe('Dumbbell Hammer Curl');
    expect(r.exercise).toMatch(/curl/i);
    expect(r.alternatives).toContain('Cable Curl'); // what you said, as a one-tap choice
    expect(r).toMatchObject({ weightLb: 40, reps: 12 });
  });

  it('no "instead of" → no swap', () => {
    expect(parseSet('preacher curl 60 for 10', ctx).swappedFor).toBeNull();
  });
});

describe('fixes from the 12 Dec workout log', () => {
  const active: ParseContext = { ...ctx, activeExercise: 'EZ-Bar Preacher Curl' };
  it('"On 13 reps 50 pounds": a stray "On" is not an exercise name', () => {
    expect(parseSet('On 13 reps 50 pounds', active)).toMatchObject({
      exercise: 'EZ-Bar Preacher Curl', weightLb: 50, reps: 13, uncertain: [],
    });
  });
  it('"12 x 50" means 50 lb for 12 reps', () => {
    expect(parseSet('12 x 50', active)).toMatchObject({ weightLb: 50, reps: 12, uncertain: [] });
  });
  it('"185 x 8" is unchanged', () => {
    expect(parseSet('bench 185 x 8', {})).toMatchObject({ weightLb: 185, reps: 8 });
  });
});
