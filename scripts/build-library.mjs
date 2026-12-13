// Slims the downloaded free-exercise-db (public domain) into the app's library file.
// Usage: node build-library.mjs <exercises.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [, , src, out] = process.argv;
const all = JSON.parse(readFileSync(src, 'utf8'));
const KEEP = new Set(['strength', 'powerlifting', 'olympic weightlifting', 'strongman', 'plyometrics']);
const EQUIP = { 'body only': 'bodyweight', 'e-z curl bar': 'ez bar', kettlebells: 'kettlebell', 'medicine ball': 'medicine ball', 'exercise ball': 'exercise ball', bands: 'band' };

const stem = (w) => (w.endsWith('sses') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const SYN = { dumbbells: 'dumbbell', biceps: 'bicep', triceps: 'tricep', db: 'dumbbell', bb: 'barbell' };
const key = (name) =>
  name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !['with', 'the', 'a', 'on', 'of', 'and', 'to'].includes(w))
    .map((w) => stem(SYN[w] ?? w)).sort().join(' ');

const seen = new Map();
for (const e of all) {
  if (!KEEP.has(e.category)) continue;
  const name = String(e.name).replace(/\s+/g, ' ').trim();
  const k = key(name);
  if (!k || seen.has(k)) continue; // duplicate (same words, different order/plural)
  seen.set(k, {
    n: name,
    e: EQUIP[e.equipment] ?? e.equipment ?? '',
    m: e.primaryMuscles ?? [],
    s: e.secondaryMuscles ?? [],
  });
}
const list = [...seen.values()].sort((a, b) => a.n.localeCompare(b.n));
writeFileSync(out, JSON.stringify(list));
console.log(`kept ${list.length} of ${all.length}; ${(JSON.stringify(list).length / 1024).toFixed(0)} KB`);
