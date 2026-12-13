/**
 * The Workout tab: workout picker, today's exercise menu, the confirmation
 * card after each voice clip, and the "Logged · Undo" toast.
 * (The record button itself lives in app.ts, because it must never be re-created
 * while your thumb is on it.)
 */
import { h, mount, $ } from './dom';
import { openEditSheet } from './editSheet';
import { haptic, isStandalone, keepScreenAwake, warmUpMic } from '../device';
import { restSecondsFor, startRest } from '../restTimer';
import { searchExercises } from '../library';
import { formatSet, formatTarget, type LoggedSet } from '../models';
import * as store from '../store';
import { state } from '../store';

// ---------------------------------------------------------------------------
// Header + exercise list
// ---------------------------------------------------------------------------
export function renderWorkout(): void {
  const workout = store.selectedWorkout();
  const session = state.session;

  mount(
    $('workout-header'),
    h(
      'select',
      {
        class: 'workout-select',
        'aria-label': 'Workout',
        onchange: (e: Event) => void store.selectWorkout((e.target as HTMLSelectElement).value),
      },
      state.workouts.length === 0 ? h('option', null, 'No workouts — import one in Plan') : null,
      state.workouts.map((w) => h('option', { value: w.id, selected: w.id === workout?.id }, w.name)),
    ),
    session
      ? h('button', { class: 'btn finish', type: 'button', onclick: confirmFinish }, 'Finish')
      : h('button', { class: 'btn primary', type: 'button', onclick: startWorkout }, 'Start'),
  );

  const list = store.menuExercises();
  mount(
    $('exercise-list'),
    installCard(),
    list.length === 0
      ? h('p', { class: 'empty' }, 'No exercises yet. Go to the Plan tab to import your workout.')
      : list.map((ex) => exerciseCard(ex.name, ex.sets ? formatTarget(ex) : 'Extra exercise', ex.sets, ex.restSecMin, ex.restSecMax)),
  );

  renderConfirm();
}

/** Shown in a normal browser tab: how to install the app on the Home Screen. */
function installCard() {
  if (isStandalone || localStorage.getItem('liftlog.hideInstall') === '1') return null;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return h('section', { class: 'panel install' },
    h('b', null, 'Install Lift Log on your Home Screen'),
    ios
      ? h('ol', { class: 'small' },
          h('li', null, 'Tap the Share button (square with an arrow) in Safari.'),
          h('li', null, 'Scroll down and tap “Add to Home Screen”.'),
          h('li', null, 'Tap Add, then open Lift Log from its icon.'))
      : h('p', { class: 'small muted' }, 'Use your browser menu → “Install app” or “Add to Home screen”.'),
    h('p', { class: 'small muted' }, 'It then opens full-screen and works offline. Your data stays on this device.'),
    h('button', { class: 'btn small', type: 'button', onclick: () => { localStorage.setItem('liftlog.hideInstall', '1'); renderWorkout(); } }, 'Got it'));
}

function exerciseCard(name: string, target: string, targetSets: number, restMin?: number, restMax?: number) {
  const done = store.setsFor(name);
  const last = store.lastTime(name);
  const active = state.activeExercise === name;
  const complete = targetSets > 0 && done.length >= targetSets;
  const rest = restMin ? ` · rest ${restMin === restMax ? `${restMin}s` : `${restMin}–${restMax}s`}` : '';

  return h(
    'div',
    {
      class: `ex-card ${active ? 'active' : ''} ${complete ? 'complete' : ''}`,
      onclick: () => {
        store.setActive(name);
        haptic();
      },
    },
    h(
      'div',
      { class: 'ex-top' },
      h('div', { class: 'ex-name' }, complete ? '✓ ' : '', name),
      h(
        'button',
        {
          class: 'add-btn',
          type: 'button',
          'aria-label': `Add a set of ${name}`,
          onclick: (e: Event) => {
            e.stopPropagation();
            manualAdd(name);
          },
        },
        '+',
      ),
    ),
    h('div', { class: 'ex-target' }, `${target}${rest}`, h('span', { class: 'ex-count' }, targetSets ? ` · ${done.length}/${targetSets}` : '')),
    done.length
      ? h(
          'div',
          { class: 'chips' },
          done.map((s, i) =>
            h(
              'button',
              {
                class: 'chip',
                type: 'button',
                onclick: (e: Event) => {
                  e.stopPropagation();
                  editSet(s);
                },
              },
              h('b', null, `${i + 1}`),
              ` ${formatSet(s)}`,
            ),
          ),
        )
      : null,
    // Alternatives done in place of this exercise today (don't count toward its sets).
    swapGroups(name).map(([alt, sets]) =>
      h('div', { class: 'ex-swap' },
        h('div', { class: 'ex-swap-name' }, '⇄ Alternative: ', h('b', null, alt)),
        h('div', { class: 'chips' }, sets.map((s, i) =>
          h('button', { class: 'chip', type: 'button', onclick: (e: Event) => { e.stopPropagation(); editSet(s); } },
            h('b', null, `${i + 1}`), ` ${formatSet(s)}`))))),
    last.length ? h('div', { class: 'ex-last' }, `Last time: ${last.map(formatSet).join(', ')}`) : null,
  );
}

/** Today's alternatives for a planned exercise, grouped by the exercise actually done. */
function swapGroups(planned: string): [string, LoggedSet[]][] {
  const groups = new Map<string, LoggedSet[]>();
  for (const s of store.swapsFor(planned)) groups.set(s.exercise, [...(groups.get(s.exercise) ?? []), s]);
  return [...groups.entries()];
}

/** Exercise search for the edit screen: today's plan, your other plans, exercises you've logged, then the library. */
function searchFn(query: string) {
  const today = store.menuExercises().filter((e) => e.sets > 0).map((e) => e.name);
  const otherPlans = state.workouts.flatMap((w) => w.exercises.map((e) => e.name));
  return searchExercises(query, [...new Set([...today, ...otherPlans])], store.loggedExerciseNames());
}

/** Is this exercise in today's plan? */
function isPlanned(name: string | null | undefined): boolean {
  return !!name && store.menuExercises().some((e) => e.sets > 0 && e.name === name);
}

async function startWorkout(): Promise<void> {
  haptic();
  // Ask for the mic now, so the iPhone prompt doesn't interrupt your first set.
  void warmUpMic();
  void keepScreenAwake(true);
  await store.startSession();
}

function confirmFinish(): void {
  const n = state.sessionSets.length;
  if (confirm(n ? `Finish this workout? (${n} set${n === 1 ? '' : 's'} logged)` : 'End this workout? Nothing was logged.')) {
    void keepScreenAwake(false);
    void store.finishSession();
  }
}

function exerciseChoices(): string[] {
  const plan = store.menuExercises().map((e) => e.name);
  const all = store.knownExercises().map((e) => e.name).filter((n) => !plan.includes(n)).sort();
  return [...plan, ...all];
}

/** Start the rest timer for an exercise, using the rest time from the plan. */
function restAfter(exercise: string): void {
  // Today's plan first, then any other workout that has this exercise.
  const plan =
    store.menuExercises().find((e) => e.name === exercise && (e.restSecMin || e.restSecMax)) ??
    state.workouts.flatMap((w) => w.exercises).find((e) => e.name === exercise && (e.restSecMin || e.restSecMax));
  startRest(restSecondsFor(plan));
}

/** "+" on an exercise card: start from your last set of it. */
function manualAdd(exercise: string): void {
  const prev = store.setsFor(exercise).at(-1) ?? store.lastTime(exercise).at(-1);
  openEditSheet({
    title: 'Add set',
    values: {
      exercise,
      weightLb: prev?.weightLb ?? null,
      reps: prev?.reps ?? null,
      unit: store.isTimed(exercise) ? 'seconds' : undefined,
      bodyweight: prev?.bodyweight ?? store.isTimed(exercise),
      notes: '',
    },
    exercises: exerciseChoices(),
    isTimed: store.isTimed,
    search: searchFn,
    plannedFor: isPlanned(exercise) ? exercise : undefined,
    saveLabel: 'Add set',
    onSave: async (v) => {
      await store.addSet(v);
      restAfter(v.swappedFor ?? v.exercise);
      showToast('Set added');
    },
  });
}

/** Tap a logged set to fix or delete it. */
export function editSet(s: LoggedSet): void {
  openEditSheet({
    title: 'Edit set',
    values: { exercise: s.exercise, weightLb: s.weightLb, reps: s.reps, unit: s.unit, swappedFor: s.swappedFor, bodyweight: s.bodyweight, notes: s.notes },
    exercises: exerciseChoices(),
    isTimed: store.isTimed,
    search: searchFn,
    plannedFor: s.swappedFor ?? (isPlanned(s.exercise) ? s.exercise : undefined),
    onSave: (v) => void store.updateSet(s, v),
    onDelete: async () => {
      const removed = await store.removeSet(s.id, s);
      if (removed) showToast('Set deleted', () => void store.restoreSet(removed));
    },
  });
}

// ---------------------------------------------------------------------------
// Confirmation card
// ---------------------------------------------------------------------------
let autoTimer: number | undefined;

export function clearAutoAccept(): void {
  clearTimeout(autoTimer);
  autoTimer = undefined;
}

/**
 * Saves the pending set. Returns false if it's missing something.
 * `withRest` = start the rest timer (not when you're already recording the next set).
 */
export async function acceptPending(withRest = true): Promise<boolean> {
  clearAutoAccept();
  const p = state.pending;
  if (!p || !store.isComplete(p)) return false;
  state.pending = null;
  haptic();
  const set = await store.addSet({
    exercise: p.exercise!,
    weightLb: p.weightLb,
    reps: p.reps!,
    unit: p.unit,
    swappedFor: p.swappedFor,
    bodyweight: p.bodyweight,
    transcript: p.transcript,
  });
  if (withRest) restAfter(set.swappedFor ?? set.exercise);
  showToast(`Logged ${set.exercise}: ${formatSet(set)}`, () => void store.removeSet(set.id));
  return true;
}

function discardPending(): void {
  clearAutoAccept();
  haptic();
  store.setPending(null);
}

function editPending(): void {
  clearAutoAccept();
  const p = state.pending!;
  openEditSheet({
    title: 'Fix this set',
    values: { exercise: p.exercise, weightLb: p.weightLb, reps: p.reps, unit: p.unit, swappedFor: p.swappedFor, bodyweight: p.bodyweight, notes: '' },
    exercises: exerciseChoices(),
    isTimed: store.isTimed,
    search: searchFn,
    // The planned exercise you were on: picking a different one offers to log it as its alternative.
    plannedFor: p.swappedFor ?? (isPlanned(p.exercise) ? p.exercise! : isPlanned(state.activeExercise) ? state.activeExercise! : undefined),
    highlight: p.uncertain,
    saveLabel: 'Log set',
    onSave: async (v) => {
      state.pending = null;
      const set = await store.addSet({ ...v, transcript: p.transcript });
      restAfter(set.swappedFor ?? set.exercise);
      showToast(`Logged ${set.exercise}: ${formatSet(set)}`, () => void store.removeSet(set.id));
    },
  });
}

/** Start the auto-save countdown for a fresh, confident result. */
export function armAutoAccept(): void {
  clearAutoAccept();
  const p = state.pending;
  const secs = state.settings.autoAcceptSec;
  if (!p || !secs || p.uncertain.length || !store.isComplete(p)) return;
  autoTimer = window.setTimeout(() => void acceptPending(), secs * 1000);
  renderConfirm();
}

export function renderConfirm(): void {
  const el = $('confirm');
  const p = state.pending;
  if (!p) {
    el.hidden = true;
    mount(el);
    return;
  }
  const doubt = (f: string) => (p.uncertain.includes(f as never) ? 'doubt' : '');
  const weightText = p.bodyweight
    ? p.weightLb ? `BW+${p.weightLb}` : 'BW'
    : p.weightLb !== null ? `${p.weightLb} lb` : '? lb';
  const counting = autoTimer !== undefined;
  const pickAlt = p.uncertain.includes('exercise') && p.alternatives.length;

  mount(
    el,
    h(
      'div',
      { class: 'confirm-body', onclick: editPending },
      h('div', { class: `confirm-ex ${doubt('exercise')}` }, p.exercise ?? 'Which exercise?'),
      p.swappedFor ? h('div', { class: 'confirm-transcript' }, `⇄ alternative for ${p.swappedFor}`) : null,
      h(
        'div',
        { class: 'confirm-set' },
        h('span', { class: doubt('weight') }, weightText),
        ' × ',
        h('span', { class: doubt('reps') }, `${p.reps ?? '?'}${p.unit === 'seconds' ? ' s' : ''}`),
      ),
      h('div', { class: 'confirm-transcript' }, `“${p.transcript}”`, p.corrected ? ' · correction applied' : ''),
    ),
    pickAlt
      ? h(
          'div',
          { class: 'alts' },
          [p.exercise, ...p.alternatives].filter(Boolean).slice(0, 4).map((name) =>
            h(
              'button',
              {
                class: 'chip',
                type: 'button',
                onclick: () => {
                  haptic();
                  store.updatePending({ exercise: name, uncertain: p.uncertain.filter((f) => f !== 'exercise') });
                  armAutoAccept();
                },
              },
              name,
            ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'confirm-actions' },
      h('button', { class: 'btn', type: 'button', onclick: discardPending }, 'Undo'),
      h('button', { class: 'btn', type: 'button', onclick: editPending }, 'Edit'),
      h(
        'button',
        { class: 'btn primary', type: 'button', disabled: !store.isComplete(p), onclick: () => void acceptPending() },
        'Save',
      ),
    ),
    counting
      ? h('div', { class: 'countdown', style: `animation-duration:${state.settings.autoAcceptSec}s` })
      : null,
  );
  el.hidden = false;
}

// ---------------------------------------------------------------------------
// Keyboard dictation (safety net after a failed clip)
// ---------------------------------------------------------------------------
/**
 * Opens a text box with the keyboard up. Tap the 🎤 key on the iPhone keyboard,
 * say the set, then tap "Log it" (or Return). Uses Apple's own dictation, which
 * copes fine with music and AirPods.
 */
export function openDictation(onText: (text: string) => void): void {
  const sheet = $('sheet');
  const close = () => {
    sheet.hidden = true;
    mount(sheet);
  };
  const submit = () => {
    const text = box.value.trim();
    if (!text) return;
    close();
    onText(text);
  };
  const box = h('textarea', {
    class: 'paste-box dictate-box',
    rows: 2,
    placeholder: 'e.g. bench 185 for 8',
    enterkeyhint: 'done',
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    },
  });
  mount(
    sheet,
    h('div', { class: 'sheet-backdrop', onclick: close }),
    h('div', { class: 'sheet-panel', role: 'dialog', 'aria-label': 'Dictate a set' },
      h('div', { class: 'sheet-title' }, 'Say your set'),
      h('div', { class: 'dictate-hint' }, 'Tap the 🎤 on the keyboard, say the set, then tap Log it.'),
      box,
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'button', onclick: submit }, 'Log it')),
    ),
  );
  sheet.hidden = false;
  box.focus(); // inside the tap, so iPhone shows the keyboard right away
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
let toastTimer: number | undefined;

export function showToast(text: string, undo?: () => void, actionLabel = 'Undo', ms = 5000): void {
  const el = $('toast');
  clearTimeout(toastTimer);
  mount(
    el,
    h('span', null, text),
    undo
      ? h('button', {
          class: 'toast-undo',
          type: 'button',
          onclick: () => {
            undo();
            el.hidden = true;
            haptic();
          },
        }, actionLabel)
      : null,
  );
  el.hidden = false;
  toastTimer = window.setTimeout(() => (el.hidden = true), ms);
}
