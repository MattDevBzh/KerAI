import type { SecretStore } from '../host/AzureDevOps';
import type { CodeSelection } from '../shared/codeSelection';
import type { HostMessage } from '../shared/types';

export interface Disposable {
  dispose(): void;
}
export type Surface = 'cockpit' | 'control';
export interface PageAppearance {
  theme: string;
  zoom: string | number;
  livingHq: boolean;
}
export interface HostPanel {
  readonly visible: boolean;
  readonly focused?: boolean;
  reveal(): void;
  dispose(): void;
  postMessage(message: HostMessage): PromiseLike<boolean>;
  onMessage(listener: (message: unknown) => void): Disposable;
  onClose(listener: () => void): Disposable;
  onVisibility(listener: () => void): Disposable;
  load(appearance: PageAppearance): Promise<void>;
}
export interface HostSettings {
  get<T>(key: string, fallback: T): T;
  get<T = unknown>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}
export interface FileDialog {
  title?: string;
  defaultPath?: string;
  filters?: Record<string, string[]>;
  saveLabel?: string;
  openLabel?: string;
  canSelectFolders?: boolean;
  canSelectFiles?: boolean;
  canSelectMany?: boolean;
}
export interface PromptOptions {
  title?: string;
  prompt?: string;
  password?: boolean;
  placeHolder?: string;
  ignoreFocusOut?: boolean;
  validateInput?: (value: string) => string | undefined;
}
export interface Choice {
  label: string;
  description?: string;
  detail?: string;
}
export type DiffSide = { path: string; text?: undefined } | { path: string; text: string };
export interface HostServices {
  readonly appPath: string;
  readonly storagePath: string;
  readonly legacyWorkspaceStoragePath?: string;
  readonly workspaceFolders: readonly string[];
  readonly settings: HostSettings;
  readonly globalState: HostSettings;
  readonly secrets: SecretStore;
  readonly output: { appendLine(message: string): void; show(preserveFocus?: boolean): void };
  isTrusted(projectRoot?: string): boolean;
  manageTrust(projectRoot?: string): Promise<void>;
  onTrustChanged(listener: () => void): Disposable;
  onSettingsChanged(listener: (key: string) => void): Disposable;
  createPanel(surface: Surface): HostPanel;
  detach(surface: Surface): Promise<void>;
  fullscreen(surface: Surface): Promise<void>;
  openDedicated(): Promise<void>;
  createShortcut(): Promise<string>;
  showSettings(): Promise<void>;
  canvasPreview?(key: string, html: string): string;
  isForeground?(): boolean;
  notifyAttention?(notification: {
    title: string;
    body: string;
    onActivate: () => void;
  }): void | Disposable;
  showInformationMessage(message: string, ...actions: string[]): PromiseLike<string | undefined>;
  showErrorMessage(message: string): void;
  showWarningMessage(
    message: string,
    options: { modal: true; detail?: string },
    ...actions: string[]
  ): PromiseLike<string | undefined>;
  showInputBox(options: PromptOptions): PromiseLike<string | undefined>;
  choose(
    items: Choice[],
    options: {
      title?: string;
      placeHolder?: string;
      canPickMany?: boolean;
      ignoreFocusOut?: boolean;
    },
  ): Promise<number[] | undefined>;
  showOpenDialog(options: FileDialog): Promise<string[] | undefined>;
  showSaveDialog(options: FileDialog): Promise<string | undefined>;
  openFile(file: string, options?: { preview?: boolean; media?: boolean }): Promise<void>;
  openFolder(directory: string): Promise<void>;
  openExternal?(url: string): Promise<void>;
  revealFolder?(directory: string): Promise<void>;
  openTerminal?(directory: string): Promise<void>;
  readonly editorWorkspaceFolders?: readonly string[];
  openSourceControl(directory: string): Promise<void>;
  openDiff(left: DiffSide, right: DiffSide, title: string): Promise<void>;
  editorSelection(roots: string[]): Promise<CodeSelection>;
  /** Verify saved buffers (returning a last-minute check) or request confirmation for an external editor. */
  ensureSaved(root: string, files?: string[]): Promise<void | (() => Promise<void>)>;
  runTask(directory: string, name: string): Promise<void>;
}
