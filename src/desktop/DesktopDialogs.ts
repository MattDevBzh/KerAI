import { dialog, shell, type MessageBoxOptions, type OpenDialogOptions } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Choice, DiffSide, FileDialog, PromptOptions } from '../platform/HostServices';
import type { CodeSelection } from '../shared/codeSelection';
import type { DesktopLog } from './DesktopLog';
import type { DesktopWindows } from './DesktopWindows';
import type { EditorSettings } from './bridge';
import { canonicalDirectory } from './persistence';
import { containsPath } from './security';
import { fillArguments, launchExternal } from './tools';

const filters = (options: FileDialog) =>
  Object.entries(options.filters ?? {}).map(([name, extensions]) => ({ name, extensions }));

export class DesktopDialogs {
  constructor(
    private readonly windows: DesktopWindows,
    private readonly log: DesktopLog,
    private readonly storage: string,
    private readonly editor: () => EditorSettings,
  ) {}

  async message(options: MessageBoxOptions) {
    const parent = this.windows.foreground();
    const settings = { noLink: true, ...options };
    return parent ? dialog.showMessageBox(parent, settings) : dialog.showMessageBox(settings);
  }

  async showInformationMessage(message: string, ...actions: string[]) {
    const buttons = actions.length ? [...actions, 'Fermer'] : ['OK'];
    const { response } = await this.message({
      type: 'info',
      title: 'KerAI',
      message: this.log.filter(message),
      buttons,
      cancelId: buttons.length - 1,
    });
    return actions[response];
  }

  showErrorMessage(message: string) {
    void this.message({ type: 'error', title: 'KerAI', message: this.log.filter(message) });
  }

  async showWarningMessage(
    message: string,
    options: { modal: true; detail?: string },
    ...actions: string[]
  ) {
    const buttons = actions.length ? ['Annuler', ...actions] : ['OK'];
    const { response } = await this.message({
      type: 'warning',
      title: 'KerAI',
      message: this.log.filter(message),
      detail: options.detail && this.log.filter(options.detail),
      buttons,
      cancelId: 0,
      defaultId: 0,
    });
    return actions[response - 1];
  }

  async showOpenDialog(options: FileDialog) {
    const properties: NonNullable<OpenDialogOptions['properties']> = [];
    if (options.canSelectFiles || !options.canSelectFolders) properties.push('openFile');
    if (options.canSelectFolders) properties.push('openDirectory');
    if (options.canSelectMany) properties.push('multiSelections');
    const settings = {
      title: options.title,
      defaultPath: options.defaultPath,
      buttonLabel: options.openLabel,
      properties,
      filters: filters(options),
    };
    const parent = this.windows.foreground();
    const result = await (parent
      ? dialog.showOpenDialog(parent, settings)
      : dialog.showOpenDialog(settings));
    return result.canceled ? undefined : result.filePaths;
  }

  async showSaveDialog(options: FileDialog) {
    const settings = {
      title: options.title,
      defaultPath: options.defaultPath,
      buttonLabel: options.saveLabel,
      filters: filters(options),
    };
    const parent = this.windows.foreground();
    const result = await (parent
      ? dialog.showSaveDialog(parent, settings)
      : dialog.showSaveDialog(settings));
    return result.canceled ? undefined : result.filePath;
  }

  private interactive() {
    const parent = this.windows.foreground();
    return this.windows.create('auxiliary', {
      ...(parent ? { parent, modal: true } : {}),
      width: 580,
      height: 450,
    });
  }

  private async interactiveValue<T>(
    entry: ReturnType<DesktopWindows['create']>,
    configure: (resolve: (value: T) => void) => NonNullable<typeof entry.auxiliary>,
  ): Promise<T | undefined> {
    return new Promise<T | undefined>((resolve, reject) => {
      entry.window.once('closed', () => resolve(undefined));
      entry.auxiliary = configure((value) => {
        resolve(value);
        queueMicrotask(() => {
          if (!entry.window.isDestroyed()) entry.window.close();
        });
      });
      void this.windows.load(entry).catch((error) => {
        reject(error);
        if (!entry.window.isDestroyed()) entry.window.destroy();
      });
    });
  }

  showInputBox(options: PromptOptions) {
    const entry = this.interactive();
    return this.interactiveValue<string>(entry, (resolve) => ({
      view: {
        kind: 'input',
        title: options.title ?? 'KerAI',
        description: options.prompt,
        placeholder: options.placeHolder,
        password: options.password === true,
      },
      submit: (value) => {
        if (typeof value !== 'string' || value.length > 65_536) return 'Saisie invalide.';
        const error = options.validateInput?.(value);
        if (error) return this.log.filter(error);
        resolve(value);
      },
    }));
  }

  choose(
    items: Choice[],
    options: { title?: string; placeHolder?: string; canPickMany?: boolean },
  ) {
    const entry = this.interactive();
    return this.interactiveValue<number[]>(entry, (resolve) => ({
      view: {
        kind: 'choice',
        title: options.title ?? 'Choisir',
        placeholder: options.placeHolder,
        items,
        multiple: options.canPickMany === true,
      },
      submit: (value) => {
        if (
          !Array.isArray(value) ||
          !value.length ||
          (!options.canPickMany && value.length !== 1) ||
          value.length > items.length ||
          new Set(value).size !== value.length ||
          value.some((i) => !Number.isInteger(i) || i < 0 || i >= items.length)
        )
          return 'Choisis au moins un élément.';
        resolve(value);
      },
    }));
  }

  async ensureSaved(root: string, files?: string[]) {
    const detail = [
      root,
      ...(files?.slice(0, 5) ?? []),
      'Enregistre le travail en cours dans ton éditeur. KerAI poursuit ensuite avec les fichiers présents sur disque.',
    ].join('\n\n');
    if (
      (await this.showWarningMessage(
        'Vérifier les fichiers avant de continuer',
        {
          modal: true,
          detail,
        },
        'J’ai enregistré mon travail',
      )) !== 'J’ai enregistré mon travail'
    )
      throw new Error('Opération annulée.');
  }

  async editorSelection(roots: string[]): Promise<CodeSelection> {
    const [selected] =
      (await this.showOpenDialog({
        title: 'Joindre des lignes d’un fichier enregistré',
        defaultPath: roots[0],
      })) ?? [];
    if (!selected) throw new Error('Sélection annulée.');
    const actual = await realpath(selected);
    const allowed = await Promise.all(roots.map((root) => realpath(root)));
    if (!allowed.some((root) => containsPath(root, actual)))
      throw new Error('Sélectionne un fichier dans le projet de la session.');
    const info = await stat(actual);
    if (!info.isFile() || info.size > 5_000_000)
      throw new Error('Le fichier sélectionné est trop volumineux.');
    const content = await readFile(actual, 'utf8');
    if (content.includes('\0'))
      throw new Error('Le fichier sélectionné contient des données binaires.');
    const lines = content.split(/\r?\n/);
    const interval = (value: string): [number, number] | undefined => {
      const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(value.trim());
      if (!match) return;
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : start;
      if (start < 1 || end < start || end > lines.length) return;
      return [start, end];
    };
    const range = await this.showInputBox({
      title: path.basename(actual),
      prompt: `Choisis une ligne ou une plage parmi les ${lines.length} lignes du fichier.`,
      placeHolder: '12-28',
      validateInput: (value) => {
        const bounds = interval(value);
        if (!bounds) return 'Indique une ligne ou une plage valide.';
        if (lines.slice(bounds[0] - 1, bounds[1]).join('\n').length > 32_000)
          return 'Choisis un extrait plus court.';
      },
    });
    if (!range) throw new Error('Sélection annulée.');
    const [startLine, endLine] = interval(range)!;
    return {
      path: actual,
      startLine,
      endLine,
      text: lines.slice(startLine - 1, endLine).join('\n'),
      hash: createHash('sha256').update(content).digest('hex'),
    };
  }

  async openFile(file: string, options?: { preview?: boolean; media?: boolean }) {
    if (!path.isAbsolute(file)) throw new Error('Fichier local invalide.');
    const actual = await realpath(file);
    if (!(await stat(actual)).isFile()) throw new Error('Le chemin ne désigne pas un fichier.');
    const editor = this.editor();
    if (editor.executable && !options?.media)
      return launchExternal(
        editor.executable,
        fillArguments(editor.arguments, {
          path: actual,
          line: '1',
          column: '1',
          root: path.dirname(actual),
        }),
      );
    // Unknown file associations can run executables. Reveal files with unsafe or ambiguous types.
    if (
      !/\.(?:png|jpe?g|gif|webp|pdf|txt|md|json|yaml|yml|log|html|xml|csv|docx|pptx|xlsx)$/i.test(
        actual,
      )
    ) {
      shell.showItemInFolder(actual);
      if (!editor.executable && !options?.media)
        this.log.appendLine(
          'Configure un éditeur dans les réglages pour ouvrir ce type de fichier.',
        );
      return;
    }
    const error = await shell.openPath(actual);
    if (error) throw new Error(error);
  }

  async openFolder(directory: string) {
    const root = canonicalDirectory(directory);
    const editor = this.editor();
    if (editor.executable)
      return launchExternal(
        editor.executable,
        fillArguments(editor.folderArguments, { root, path: root }),
      );
    const error = await shell.openPath(root);
    if (error) throw new Error(error);
  }

  async openDiff(left: DiffSide, right: DiffSide, title: string) {
    const [before, after] = await Promise.all([this.readDiff(left), this.readDiff(right)]);
    const external = this.editor();
    const editorAvailable = Boolean(external.executable && external.diffArguments.length);
    const entry = this.windows.create('auxiliary', { title });
    entry.auxiliary = {
      view: { kind: 'diff', title, left: before, right: after, editorAvailable },
      openComparisonInEditor: editorAvailable
        ? async () => {
            const root = path.join(this.storage, 'comparisons');
            await mkdir(root, { recursive: true, mode: 0o700 });
            const directory = await mkdtemp(path.join(root, 'diff-'));
            const copies = [before, after].map((side, index) => {
              const extension = path.extname(side.path).match(/^\.[a-z0-9]{1,14}$/i)?.[0] ?? '.txt';
              return path.join(directory, (index === 0 ? 'avant' : 'apres') + extension);
            });
            await Promise.all(
              [before, after].map((side, index) =>
                writeFile(copies[index], side.text ?? '', { mode: 0o600, flag: 'wx' }),
              ),
            );
            return launchExternal(
              external.executable,
              fillArguments(external.diffArguments, {
                before: copies[0],
                after: copies[1],
                root: directory,
                path: copies[1],
              }),
            );
          }
        : undefined,
    };
    await this.windows.load(entry);
  }

  private async readDiff(side: DiffSide) {
    let text = side.text;
    if (text === undefined) {
      if (!path.isAbsolute(side.path)) throw new Error('Fichier local invalide.');
      const file = await realpath(side.path);
      const info = await stat(file);
      if (!info.isFile() || info.size > 2_000_000)
        throw new Error('Fichier trop volumineux pour la comparaison.');
      text = await readFile(file, 'utf8');
    }
    if (text.includes('\0'))
      throw new Error('La comparaison des fichiers binaires est indisponible.');
    if (text.length > 2_000_000) throw new Error('Fichier trop volumineux pour la comparaison.');
    return { path: side.path, text };
  }

  async openLog(preserveFocus = false) {
    const active = this.windows.foreground();
    const entry = this.windows.create('auxiliary', { title: 'Journal de KerAI' });
    entry.auxiliary = {
      view: { kind: 'log', title: 'Journal de KerAI', lines: this.log.lines() },
      logLines: () => this.log.lines(),
      exportLog: async () => {
        const file = await this.showSaveDialog({
          title: 'Exporter le journal filtré',
          defaultPath: 'kerai.log',
          filters: { Journal: ['log', 'txt'] },
        });
        if (!file) return false;
        await writeFile(file, this.log.lines().join('\n') + '\n', { mode: 0o600 });
        return true;
      },
    };
    await this.windows.load(entry);
    if (preserveFocus) active?.focus();
  }
}
