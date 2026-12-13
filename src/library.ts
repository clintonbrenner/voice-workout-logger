/**
 * Exercise library: ~740 strength exercises with equipment and muscles, from
 * Free Exercise DB (public domain, github.com/yuhonas/free-exercise-db),
 * slimmed and de-duplicated by scripts/build-library.mjs.
 *
 * Used for: the exercise search when swapping or adding an exercise, voice
 * recognition of exercises that aren't in your plans, and storing which
 * muscles each set worked (for a future muscle-group diagram).
 */
import raw from './data/library.json';
import { normalize } from './parser/normalize';
import { exerciseTokens, matchExercise, type KnownExercise } from './parser/exercises';

export interface LibraryExercise {
  /** Name */
  n: string;
  /** Equipment: barbell, dumbbell, cable, machine, bodyweight, ez bar, kettlebell, band, other… */
  e: string;
  /** Primary muscles */
  m: string[];
  /** Secondary muscles */
  s: string[];
}

export const LIBRARY = raw as LibraryExercise[];

/** The library in the shape the voice matcher uses. */
export const LIBRARY_KNOWN: KnownExercise[] = LIBRARY.map((x) => ({ name: x.n, bodyweight: x.e === 'bodyweight' }));

export interface Muscles {
  primary: string[];
  secondary: string[];
}

const cache = new Map<string, Muscles | null>();

/** Muscles an exercise works, looked up in the library (by name, or the closest name). */
export function musclesFor(exercise: string): Muscles | null {
  if (cache.has(exercise)) return cache.get(exercise)!;
  const exact = LIBRARY.find((x) => x.n.toLowerCase() === exercise.toLowerCase());
  let hit = exact ?? null;
  if (!hit) {
    const m = matchExercise(normalize(exercise), { known: LIBRARY_KNOWN });
    if (m.name && m.confident && m.score >= 0.75) hit = LIBRARY.find((x) => x.n === m.name) ?? null;
  }
  const result = hit ? { primary: hit.m, secondary: hit.s } : null;
  cache.set(exercise, result);
  return result;
}

export interface SearchResult {
  name: string;
  /** e.g. "cable · triceps" */
  detail: string;
  source: 'plan' | 'yours' | 'library';
}

/**
 * Search by name, muscle or equipment ("dip", "triceps", "cable").
 * Your plan exercises come first, then exercises you've logged, then the library.
 */
export function searchExercises(query: string, plan: string[], yours: string[], limit = 40): SearchResult[] {
  const q = exerciseTokens(normalize(query));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const nameTokens = (name: string) => exerciseTokens(normalize(name));
  // Every typed word must match the start of a word in the name, equipment or muscles.
  const matches = (name: string, extra: string[] = []) => {
    if (!q.length) return true;
    const hay = [...nameTokens(name), ...extra.flatMap((x) => x.toLowerCase().split(/\s+/))];
    return q.every((t, i) => hay.some((h) => h.startsWith(t) || h.startsWith(words[i] ?? t)));
  };
  // Names that start with the search come first.
  const rank = (name: string) => (q.length && nameTokens(name)[0]?.startsWith(q[0]) ? 0 : 1);

  const seen = new Set<string>();
  const out: SearchResult[] = [];
  const add = (r: SearchResult) => {
    const k = r.name.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(r);
  };
  const lib = (name: string) => LIBRARY.find((x) => x.n.toLowerCase() === name.toLowerCase());
  const detailOf = (x?: LibraryExercise) => (x ? [x.e, x.m[0]].filter(Boolean).join(' · ') : '');

  for (const n of plan.filter((n) => matches(n, lib(n) ? [lib(n)!.e, ...lib(n)!.m] : [])).sort((a, b) => rank(a) - rank(b))) {
    add({ name: n, detail: detailOf(lib(n)) || 'in your plan', source: 'plan' });
  }
  for (const n of yours.filter((n) => matches(n)).sort((a, b) => rank(a) - rank(b))) {
    add({ name: n, detail: detailOf(lib(n)) || 'logged before', source: 'yours' });
  }
  if (q.length) {
    const libHits = LIBRARY.filter((x) => matches(x.n, [x.e, ...x.m])).sort((a, b) => rank(a.n) - rank(b.n) || a.n.length - b.n.length);
    for (const x of libHits) {
      if (out.length >= limit) break;
      add({ name: x.n, detail: detailOf(x), source: 'library' });
    }
  }
  return out.slice(0, limit);
}
