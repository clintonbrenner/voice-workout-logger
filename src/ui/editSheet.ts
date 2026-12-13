/**
 * The Edit / manual-add sheet that slides up from the bottom.
 * Big +/- steppers so you rarely need the keyboard (you can still tap a
 * number to type it).
 */
import { h, mount, $ } from './dom';
import { haptic } from '../device';

export interface SheetValues {
  exercise: string | null;
  weightLb: number | null;
  reps: number | null;
  /** 'seconds' for timed exercises (the reps box then holds seconds). */
  unit?: 'seconds';
  /** Planned exercise this one is done in place of (an alternative). */
  swappedFor?: string;
  bodyweight: boolean;
  notes: string;
}

/** One row in the exercise search. */
export interface PickerResult {
  name: string;
  detail: string;
  source: 'plan' | 'yours' | 'library';
}

export interface SheetOptions {
  title: string;
  values: SheetValues;
  exercises: string[];
  /** Fields to highlight (from the voice parser). */
  highlight?: string[];
  saveLabel?: string;
  /** Whether an exercise is measured in seconds (switches the reps box to seconds). */
  isTimed?: (exercise: string) => boolean;
  /** Exercise search (plans, yours, library). */
  search?: (query: string) => PickerResult[];
  /** The planned exercise this set belongs to; picking something else offers a swap. */
  plannedFor?: string;
  onSave: (v: SheetValues & { exercise: string; reps: number }) => void;
  onDelete?: () => void;
  onCancel?: () => void;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** "cable crossover" → "Cable Crossover" for new exercises you type in. */
function tidyName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function openEditSheet(opts: SheetOptions): void {
  const v: SheetValues = { ...opts.values };
  const highlight = new Set(opts.highlight ?? []);
  const sheet = $('sheet');
  let picking = false;
  let query = '';

  const close = () => {
    sheet.hidden = true;
    mount(sheet);
  };

  /** Choose an exercise (from search or typed in as new). */
  const choose = (name: string) => {
    haptic();
    v.exercise = name;
    v.unit = opts.isTimed?.(name) ? 'seconds' : undefined;
    // Picking something other than the planned exercise = an alternative (swap) by default.
    v.swappedFor = opts.plannedFor && name.toLowerCase() !== opts.plannedFor.toLowerCase() ? opts.plannedFor : undefined;
    highlight.delete('exercise');
    picking = false;
    query = '';
    render();
  };

  /** The exercise search screen (shown inside the same sheet). */
  const renderPicker = () => {
    const list = h('div', { class: 'pick-list' });
    const fill = () => {
      const rs: PickerResult[] = opts.search
        ? opts.search(query)
        : opts.exercises.filter((n) => n.toLowerCase().includes(query.toLowerCase())).map((n) => ({ name: n, detail: '', source: 'plan' }));
      let lastSource = '';
      mount(list,
        rs.map((r) => {
          const heading = r.source !== lastSource
            ? h('div', { class: 'field-label pick-head' }, r.source === 'plan' ? 'In your plans' : r.source === 'yours' ? 'Logged before' : 'Library')
            : null;
          lastSource = r.source;
          return [heading, h('button', { class: 'pick-row', type: 'button', onclick: () => choose(r.name) },
            h('span', null, r.name), h('span', { class: 'muted small' }, r.detail))];
        }),
        !rs.length && !query.trim() ? h('div', { class: 'muted small pick-empty' }, 'Type a name, muscle or machine.') : null,
        !rs.length && query.trim() ? h('div', { class: 'muted pick-empty' }, 'No results found') : null,
        query.trim() && !rs.some((r) => r.name.toLowerCase() === query.trim().toLowerCase())
          ? h('button', { class: 'pick-row pick-new', type: 'button', onclick: () => choose(tidyName(query)) }, `+ Add “${tidyName(query)}” as a new exercise`)
          : null,
      );
    };
    const input = h('input', {
      class: 'text', type: 'search', placeholder: 'Search: name, muscle or machine', value: query, enterkeyhint: 'search',
      oninput: (e: Event) => {
        query = (e.target as HTMLInputElement).value;
        fill();
      },
    });
    fill();
    mount(
      sheet,
      h('div', { class: 'sheet-backdrop', onclick: () => { picking = false; render(); } }),
      h('div', { class: 'sheet-panel picker', role: 'dialog', 'aria-label': 'Choose exercise' },
        h('div', { class: 'pick-top' }, input,
          h('button', { class: 'btn small', type: 'button', onclick: () => { picking = false; query = ''; render(); } }, 'Cancel')),
        list),
    );
    input.focus();
  };

  const render = () => {
    if (picking) return renderPicker();
    const canSave = !!v.exercise && v.reps !== null && v.reps > 0 && (v.bodyweight || v.weightLb !== null);

    const stepper = (
      label: string,
      field: 'weightLb' | 'reps',
      steps: number[],
      suffix: string,
    ) => {
      const value = v[field];
      const input = h('input', {
        class: 'step-value',
        type: 'number',
        inputmode: field === 'reps' ? 'numeric' : 'decimal',
        value: value === null ? '' : String(value),
        placeholder: '?',
        onchange: (e: Event) => {
          const n = parseFloat((e.target as HTMLInputElement).value);
          v[field] = Number.isFinite(n) ? n : null;
          highlight.delete(field === 'reps' ? 'reps' : 'weight');
          render();
        },
      });
      const bump = (d: number) => () => {
        haptic();
        const base = v[field] ?? (field === 'reps' ? 0 : 45);
        v[field] = Math.max(0, round(base + d));
        highlight.delete(field === 'reps' ? 'reps' : 'weight');
        render();
      };
      const neg = steps.map((s) => h('button', { class: 'step-btn', type: 'button', onclick: bump(-s) }, `−${s}`));
      const pos = steps.map((s) => h('button', { class: 'step-btn', type: 'button', onclick: bump(s) }, `+${s}`)).reverse();
      return h(
        'div',
        { class: `field ${highlight.has(field === 'reps' ? 'reps' : 'weight') ? 'doubt' : ''}` },
        h('div', { class: 'field-label' }, label),
        // layout: [−5][−2.5]  value  [+2.5][+5]
        h('div', { class: 'stepper' }, ...neg, h('div', { class: 'step-center' }, input, h('span', null, suffix)), ...pos),
      );
    };

    mount(
      sheet,
      h('div', { class: 'sheet-backdrop', onclick: () => { opts.onCancel?.(); close(); } }),
      h(
        'div',
        { class: 'sheet-panel', role: 'dialog', 'aria-label': opts.title },
        h('div', { class: 'sheet-title' }, opts.title),

        h(
          'div',
          { class: `field ${highlight.has('exercise') ? 'doubt' : ''}` },
          h('div', { class: 'field-label' }, 'Exercise'),
          // Tap to search for any exercise (or add a new one).
          h('button', { class: 'big-select pick-open', type: 'button', onclick: () => { picking = true; render(); } },
            h('span', null, v.exercise ?? 'Choose…'), h('span', { class: 'muted' }, '›')),
          // Only shown when this replaces a planned exercise.
          v.exercise && opts.plannedFor && v.exercise.toLowerCase() !== opts.plannedFor.toLowerCase()
            ? h('button', {
                class: `toggle swap-toggle ${v.swappedFor ? 'on' : ''}`, type: 'button',
                onclick: () => { v.swappedFor = v.swappedFor ? undefined : opts.plannedFor; render(); },
              }, v.swappedFor ? `⇄ Alternative for ${opts.plannedFor} today` : `Alternative for ${opts.plannedFor}?`)
            : null,
        ),

        stepper(v.bodyweight ? 'Added weight' : 'Weight', 'weightLb', [5, 2.5], 'lb'),
        h(
          'button',
          {
            class: `toggle ${v.bodyweight ? 'on' : ''}`,
            type: 'button',
            onclick: () => {
              v.bodyweight = !v.bodyweight;
              if (v.bodyweight && v.weightLb === null) v.weightLb = 0;
              render();
            },
          },
          v.bodyweight ? '✓ Bodyweight exercise' : 'Bodyweight exercise?',
        ),
        v.unit === 'seconds' ? stepper('Seconds', 'reps', [5], 's') : stepper('Reps', 'reps', [1], ''),

        h('input', {
          class: 'note-input',
          type: 'text',
          placeholder: 'Note (optional)',
          value: v.notes,
          oninput: (e: Event) => (v.notes = (e.target as HTMLInputElement).value),
        }),

        h(
          'div',
          { class: 'sheet-actions' },
          opts.onDelete
            ? h('button', { class: 'btn danger', type: 'button', onclick: () => { opts.onDelete!(); close(); } }, 'Delete')
            : null,
          h('button', { class: 'btn', type: 'button', onclick: () => { opts.onCancel?.(); close(); } }, 'Cancel'),
          h(
            'button',
            {
              class: 'btn primary',
              type: 'button',
              disabled: !canSave,
              onclick: () => {
                if (!canSave) return;
                haptic();
                opts.onSave({ ...v, exercise: v.exercise!, reps: v.reps!, weightLb: v.weightLb ?? 0 });
                close();
              },
            },
            opts.saveLabel ?? 'Save',
          ),
        ),
      ),
    );
  };

  render();
  sheet.hidden = false;
}
