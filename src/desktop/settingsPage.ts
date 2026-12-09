import type {
  ApplicationCommand,
  DesktopSettingsBridge,
  LocalImportPreview,
  LocalImportSource,
  SettingsSnapshot,
  SetupSettings,
} from './bridge';

declare global {
  interface Window {
    keraiDesktopSettings: DesktopSettingsBridge;
  }
}

const api = window.keraiDesktopSettings;
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => get<HTMLInputElement>(id);
const button = (id: string) => get<HTMLButtonElement>(id);
const textarea = (id: string) => get<HTMLTextAreaElement>(id);
const feedback = get('settings-status');
const sourceSelect = get<HTMLSelectElement>('import-source');
const importSummary = get('import-summary');
const importWarnings = get<HTMLUListElement>('import-warnings');
const commandFields: (() => ApplicationCommand)[] = [];
let dirty = false;
let exclusiveAction = false;
let importReady = false;

function showStatus(message: string, error = false) {
  feedback.textContent = message;
  feedback.toggleAttribute('data-error', error);
}

function errorText(error: unknown) {
  return String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': Error: /,
    '',
  );
}

async function perform(control: HTMLButtonElement, work: () => Promise<void>) {
  if (exclusiveAction) return;
  exclusiveAction = true;
  control.disabled = true;
  showStatus('');
  try {
    await work();
  } catch (error) {
    showStatus(errorText(error), true);
  } finally {
    exclusiveAction = false;
    control.disabled = control.id === 'apply-import' && !importReady;
  }
}

function click(id: string, work: () => Promise<void>) {
  const control = button(id);
  control.addEventListener('click', () => {
    void perform(control, work);
  });
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function timedButton(label: string, work: () => Promise<void>) {
  const element = make('button', label);
  element.type = 'button';
  element.addEventListener('click', () => {
    void perform(element, work);
  });
  return element;
}

function rows(text: string) {
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

function addCommand(command?: ApplicationCommand) {
  const card = make('div');
  card.className = 'command';
  const addField = (title: string, value: string, directoryOrExe?: 'directory' | 'exe') => {
    const label = make('label', title);
    const field = make('input');
    field.type = 'text';
    field.value = value;
    field.required = true;
    if (directoryOrExe) {
      const wrapper = make('div');
      wrapper.className = 'field-action';
      wrapper.append(
        field,
        timedButton('Parcourir…', async () => {
          const selected =
            directoryOrExe === 'directory'
              ? await api.pickCommandDirectory()
              : await api.pickExecutable('command');
          if (selected) {
            field.value = selected;
            dirty = true;
          }
        }),
      );
      label.append(wrapper);
    } else label.append(field);
    card.append(label);
    return field;
  };
  const name = addField('Nom de la tâche', command?.name ?? '');
  const directory = addField('Dossier du projet', command?.directory ?? '', 'directory');
  const executable = addField('Exécutable', command?.executable ?? '', 'exe');
  const argsLabel = make('label', 'Arguments, un par ligne');
  const args = make('textarea');
  args.rows = 3;
  args.value = command?.arguments.join('\n') ?? '';
  argsLabel.append(args);
  const values = () => ({
    name: name.value,
    directory: directory.value,
    executable: executable.value,
    arguments: rows(args.value),
  });
  const remove = make('button', 'Supprimer cette commande');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    commandFields.splice(commandFields.indexOf(values), 1);
    card.remove();
    dirty = true;
  });
  card.append(argsLabel, remove);
  commandFields.push(values);
  get('commands').append(card);
  if (!command) name.focus();
}

function updateFields(values: SetupSettings) {
  input('cli-path').value = values.cliPath === 'auto' ? '' : values.cliPath;
  input('editor-path').value = values.editor.executable;
  textarea('editor-file-args').value = values.editor.arguments.join('\n');
  textarea('editor-folder-args').value = values.editor.folderArguments.join('\n');
  textarea('editor-diff-args').value = values.editor.diffArguments.join('\n');
  get('commands').replaceChildren();
  commandFields.length = 0;
  values.commands.forEach(addCommand);
  dirty = false;
}

async function save() {
  if (!get<HTMLFormElement>('setup-form').reportValidity())
    throw new Error('Complète les champs de la commande.');
  await api.save({
    cliPath: input('cli-path').value,
    editor: {
      executable: input('editor-path').value,
      arguments: rows(textarea('editor-file-args').value),
      folderArguments: rows(textarea('editor-folder-args').value),
      diffArguments: rows(textarea('editor-diff-args').value),
    },
    commands: commandFields.map((values) => values()),
  });
  dirty = false;
}

function updateStatus(snapshot: SettingsSnapshot) {
  get('welcome').hidden = !snapshot.firstLaunch;
  button('continue-to-cockpit').hidden = !snapshot.firstLaunch;
  get('migration').hidden = !snapshot.canImport && !importSummary.textContent;
  get('update-status').textContent = snapshot.updateStatus;
  button('install-update').disabled =
    !snapshot.canInstallUpdate && snapshot.update?.phase !== 'manual';
  button('install-update').textContent =
    snapshot.update?.phase === 'manual'
      ? 'Ouvrir la version disponible'
      : 'Installer et redémarrer';
  get<HTMLInputElement>('automatic-updates').checked = snapshot.update?.automatic !== false;

  get('personal-access').textContent = snapshot.personalAccess
    ? 'Cockpit personnel autorisé.'
    : 'Cockpit personnel à autoriser.';
  button('toggle-personal-access').textContent = snapshot.personalAccess
    ? 'Retirer l’accès'
    : 'Autoriser';
  const trusted = get('trusted-projects');
  trusted.replaceChildren(
    ...snapshot.trustedProjects.map((directory) => {
      const row = make('div');
      row.className = 'field-action';
      row.append(
        make('p', directory),
        timedButton('Retirer la confiance', async () => {
          await api.removeProjectTrust(directory);
          updateStatus(await api.load());
        }),
      );
      return row;
    }),
  );
  if (!snapshot.trustedProjects.length)
    trusted.append(make('p', 'Tu peux autoriser chaque projet dans le cockpit.'));

  const active = get('running-commands');
  active.replaceChildren(
    ...snapshot.runningCommands.map(({ id, name, directory }) => {
      const row = make('div');
      row.className = 'field-action';
      row.append(
        make('p', `${name} · ${directory}`),
        timedButton('Arrêter', async () => {
          await api.stopCommand(id);
          updateStatus(await api.load());
        }),
      );
      return row;
    }),
  );
  if (!snapshot.runningCommands.length) active.append(make('p', 'Aucune commande en cours.'));
}

function addSource({ id, label, path }: LocalImportSource) {
  if (Array.from(sourceSelect.options).some((option) => option.value === id)) return;
  const option = make('option', `${label} · ${path}`);
  option.value = id;
  sourceSelect.append(option);
}

function resetImportPreview() {
  importReady = false;
  button('choose-state').disabled = !sourceSelect.value;
  button('preview-import').disabled = !sourceSelect.value;
  button('apply-import').disabled = true;
  importWarnings.replaceChildren();
  importWarnings.hidden = true;
  importSummary.textContent = '';
}

function showImportPreview(preview: LocalImportPreview) {
  importReady = preview.ready;
  importSummary.textContent = preview.summary;
  importWarnings.replaceChildren(...preview.warnings.map((warning) => make('li', warning)));
  importWarnings.hidden = !preview.warnings.length;
  button('apply-import').disabled = !preview.ready;
}

sourceSelect.addEventListener('change', resetImportPreview);
click('discover-sources', async () => {
  const sources = await api.findImportSources();
  sources.forEach(addSource);
  if (sources.length === 1 && !sourceSelect.value) {
    sourceSelect.value = sources[0].id;
    resetImportPreview();
  }
  if (!sources.length) showStatus('Aucun stockage trouvé. Tu peux choisir un dossier source.');
});
click('add-source', async () => {
  const source = await api.addImportSource();
  if (source) {
    addSource(source);
    sourceSelect.value = source.id;
    resetImportPreview();
  }
});
click('choose-state', async () => {
  await api.chooseImportState(sourceSelect.value);
  resetImportPreview();
});
click('preview-import', async () => {
  const id = sourceSelect.value;
  const preview = await api.previewImport(id);
  if (sourceSelect.value !== id) return;
  showImportPreview(preview);
});
click('apply-import', async () => {
  if (dirty) await save();
  showImportPreview(await api.applyImport(sourceSelect.value));
  const snapshot = await api.load();
  updateFields(snapshot.values);
  updateStatus(snapshot);
});
for (const [id, kind, field] of [
  ['pick-cli', 'copilot', 'cli-path'],
  ['pick-editor', 'editor', 'editor-path'],
] as const) {
  click(id, async () => {
    const result = await api.pickExecutable(kind);
    if (result) {
      input(field).value = result;
      dirty = true;
    }
  });
}
click('diagnose', async () => {
  if (dirty) await save();
  const results = get('tool-results');
  results.replaceChildren(make('dt', 'Diagnostic'), make('dd', 'Vérification en cours…'));
  try {
    const tools = await api.diagnose();
    results.replaceChildren(
      ...tools.flatMap(({ label, status }) => [make('dt', label), make('dd', status)]),
    );
  } catch (error) {
    results.replaceChildren();
    throw error;
  }
});
click('toggle-personal-access', async () => {
  await api.togglePersonalAccess();
  updateStatus(await api.load());
});
click('refresh-commands', async () => {
  updateStatus(await api.load());
});
click('continue-to-cockpit', async () => {
  if (dirty) await save();
  await api.continueToCockpit();
});
click('check-updates', async () => {
  get('update-status').textContent = 'Vérification en cours…';
  await api.checkUpdates();
  updateStatus(await api.load());
});
click('install-update', async () => {
  get('update-status').textContent = await api.installUpdate();
});
button('add-command').addEventListener('click', () => {
  addCommand();
  dirty = true;
});
const form = get<HTMLFormElement>('setup-form');
form.addEventListener('input', () => {
  dirty = true;
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void perform(button('save-settings'), async () => {
    await save();
    showStatus('Réglages enregistrés.');
  });
});
void api
  .load()
  .then((snapshot) => {
    updateFields(snapshot.values);
    updateStatus(snapshot);
  })
  .catch((error) => showStatus(errorText(error), true));

get('automatic-updates').addEventListener('input', (event) => event.stopPropagation());
get('automatic-updates').addEventListener('change', () => {
  void api
    .automaticUpdates(get<HTMLInputElement>('automatic-updates').checked)
    .then(async () => updateStatus(await api.load()))
    .catch((error) => showStatus(errorText(error), true));
});
setInterval(() => {
  if (!document.hidden && !exclusiveAction)
    void api
      .load()
      .then((snapshot) => {
        get('update-status').textContent = snapshot.updateStatus;
        button('install-update').disabled =
          !snapshot.canInstallUpdate && snapshot.update?.phase !== 'manual';
        button('install-update').textContent =
          snapshot.update?.phase === 'manual'
            ? 'Ouvrir la version disponible'
            : 'Installer et redémarrer';
      })
      .catch(() => undefined);
}, 2000);
