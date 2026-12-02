import type { AuxiliaryView, DesktopAuxiliaryBridge } from './bridge';

declare global {
  interface Window {
    keraiDesktopAuxiliary: DesktopAuxiliaryBridge;
  }
}

const api = window.keraiDesktopAuxiliary;
const heading = document.getElementById('title')!;
const content = document.getElementById('content')!;
const feedback = document.getElementById('status')!;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function button(text: string, callback: () => Promise<unknown>) {
  const element = make('button', text);
  element.type = 'button';
  element.addEventListener('click', () => {
    element.disabled = true;
    void callback()
      .catch(showError)
      .finally(() => {
        element.disabled = false;
      });
  });
  return element;
}

function showError(error: unknown) {
  feedback.textContent = String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': Error: /,
    '',
  );
  feedback.setAttribute('data-error', '');
}

function promptForm(choice: () => string | number[]) {
  const form = make('form');
  const actions = make('div');
  actions.className = 'actions';
  const submit = make('button', 'Valider');
  submit.type = 'submit';
  submit.className = 'primary';
  actions.append(
    button('Annuler', () => api.close()),
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit.disabled = true;
    void api
      .submit(choice())
      .then((error) => {
        if (error) showError(error);
      })
      .catch(showError)
      .finally(() => {
        submit.disabled = false;
      });
  });
  return { form, actions };
}

type DiffRow = [number | undefined, number | undefined];

function align(before: string[], after: string[]): DiffRow[] {
  // Keep the common case of line-based edits aligned. Large files fall back to prefix/suffix matching.
  let head = 0;
  let tail = 0;
  const count = Math.min(before.length, after.length);
  while (head < count && before[head] === after[head]) head++;
  while (tail < count - head && before[before.length - 1 - tail] === after[after.length - 1 - tail])
    tail++;
  const leftEnd = before.length - tail;
  const rightEnd = after.length - tail;
  const leftCount = leftEnd - head;
  const rightCount = rightEnd - head;
  const rows: DiffRow[] = Array.from({ length: head }, (_, i) => [i, i]);
  if ((leftCount + 1) * (rightCount + 1) < 1_000_000 && leftCount < 10_000) {
    const table = Array.from({ length: leftCount + 1 }, () => new Uint32Array(rightCount + 1));
    for (let l = leftCount - 1; l >= 0; l--) {
      for (let r = rightCount - 1; r >= 0; r--) {
        table[l][r] =
          before[l + head] === after[r + head]
            ? 1 + table[l + 1][r + 1]
            : Math.max(table[l + 1][r], table[l][r + 1]);
      }
    }
    let l = 0,
      r = 0;
    while (l < leftCount && r < rightCount) {
      if (before[l + head] === after[r + head]) rows.push([head + l++, head + r++]);
      else if (table[l + 1][r] >= table[l][r + 1]) rows.push([head + l++, undefined]);
      else rows.push([undefined, head + r++]);
    }
    while (l < leftCount) rows.push([head + l++, undefined]);
    while (r < rightCount) rows.push([undefined, head + r++]);
  } else {
    for (let l = head; l < leftEnd; l++) rows.push([l, undefined]);
    for (let r = head; r < rightEnd; r++) rows.push([undefined, r]);
  }
  for (let i = 0; i < tail; i++) rows.push([leftEnd + i, rightEnd + i]);
  return rows;
}

function comparison(view: Extract<AuxiliaryView, { kind: 'diff' }>) {
  const lineLimit = 12_000;
  const before = (view.left.text ?? '').split(/\r?\n/, lineLimit + 1);
  const after = (view.right.text ?? '').split(/\r?\n/, lineLimit + 1);
  const lineLimitReached = before.length > lineLimit || after.length > lineLimit;
  if (before.length > lineLimit) before.pop();
  if (after.length > lineLimit) after.pop();
  const container = make('div');
  container.className = 'comparison';
  const rows = align(before, after);
  let shortened = false;
  for (const [index, side] of [view.left, view.right].entries()) {
    const column = make('div');
    column.className = 'surface';
    const label = index ? 'Après' : 'Avant';
    const title = make('h2', `${label} · ${side.path}`);
    const lines = make('pre');
    lines.tabIndex = 0;
    lines.setAttribute('aria-label', label);
    const active = index ? after : before;
    const visible = rows.length > 10_000 ? [...rows.slice(0, 5_000), ...rows.slice(-5_000)] : rows;
    shortened = visible.length < rows.length;
    const formattedLines = make('code');
    const width = String(active.length).length;
    for (let i = 0; i < visible.length; i++) {
      if (shortened && i === 5_000) formattedLines.append(make('span', '…'));
      const row = visible[i];
      const line = row[index];
      const difference = line !== undefined && row[1 - index] === undefined;
      const number = line === undefined ? ' '.repeat(width) : String(line + 1).padStart(width);
      const marker = difference ? (index ? '+' : '-') : ' ';
      const formatted = make(
        'span',
        `${number} ${marker} ${line === undefined ? '' : active[line]}`,
      );
      if (difference) formatted.className = index ? 'added' : 'removed';
      formattedLines.append(formatted);
    }
    lines.append(formattedLines);
    column.append(title, lines);
    container.append(column);
  }
  content.append(container);
  if (lineLimitReached) content.append(make('p', 'Aperçu limité au début des fichiers.'));
  else if (shortened) content.append(make('p', 'Aperçu limité aux premières et dernières lignes.'));
  if (view.editorAvailable) {
    content.append(
      button('Ouvrir la comparaison dans l’éditeur', () => api.openComparisonInEditor()),
    );
  }
}

function render(view: AuxiliaryView) {
  heading.textContent = view.title;
  if (view.kind === 'input') {
    const field = make('input');
    const label = make('label', view.description || (view.password ? 'Secret' : 'Saisie'));
    label.append(field);
    field.type = view.password ? 'password' : 'text';
    field.autocomplete = 'off';
    field.placeholder = view.placeholder ?? '';
    const { form, actions } = promptForm(() => field.value);
    form.append(label, actions);
    content.append(form);
    field.focus();
  } else if (view.kind === 'choice') {
    const selected: HTMLInputElement[] = [];
    const { form, actions } = promptForm(() =>
      selected.flatMap((field, index) => (field.checked ? [index] : [])),
    );
    if (view.placeholder) form.append(make('p', view.placeholder));
    for (const item of view.items) {
      const label = make('label');
      label.className = 'choice';
      const field = make('input');
      field.type = view.multiple ? 'checkbox' : 'radio';
      field.name = 'choice';
      selected.push(field);
      const description = make('span', item.label);
      if (item.description) description.append(make('span', item.description));
      if (item.detail) description.append(make('span', item.detail));
      label.append(field, description);
      form.append(label);
    }
    form.append(actions);
    content.append(form);
    selected[0]?.focus();
  } else if (view.kind === 'diff') comparison(view);
  else {
    const lines = make('pre', view.lines.join('\n') || 'Le journal est vide.');
    lines.className = 'surface log';
    lines.tabIndex = 0;
    content.append(
      lines,
      button('Actualiser', async () => {
        const fresh = await api.load();
        if (fresh.kind === 'log')
          lines.textContent = fresh.lines.join('\n') || 'Le journal est vide.';
      }),
      button('Exporter le journal filtré…', async () => {
        if (await api.exportLog()) feedback.textContent = 'Journal exporté.';
      }),
    );
  }
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') void api.close().catch(showError);
});
void api.load().then(render).catch(showError);
