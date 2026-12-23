import type { ClientMessage, HostMessage } from '../shared/types';

export type DesktopView = 'cockpit' | 'dashboard';
export type WindowKind = DesktopView | 'settings' | 'auxiliary' | 'tabs';
export type ViewState = Record<string, unknown>;

export interface DesktopBridge {
  readonly windowKind: DesktopView;
  postMessage(message: ClientMessage): void;
  subscribe(listener: (message: HostMessage) => void): () => void;
  getState(): ViewState | undefined;
  setState(state: ViewState): void;
  openSettings(): Promise<void>;
  openTab?(
    target: import('../shared/desktopTabs').DesktopTarget,
    options?: { background?: boolean; newWindow?: boolean },
  ): Promise<void>;
  tabMetadata?(metadata: import('../shared/desktopTabs').TabMetadata): void;
}

export interface DesktopTabsBridge {
  load(): Promise<import('../shared/desktopTabs').TabsSnapshot>;
  command(command: import('../shared/desktopTabs').TabsCommand): Promise<void>;
  subscribe(listener: (state: import('../shared/desktopTabs').TabsSnapshot) => void): () => void;
}

export interface EditorSettings {
  executable: string;
  arguments: string[];
  folderArguments: string[];
  diffArguments: string[];
}

export interface ApplicationCommand {
  directory: string;
  name: string;
  executable: string;
  arguments: string[];
}

export interface SetupSettings {
  cliPath: string;
  editor: EditorSettings;
  commands: ApplicationCommand[];
}

export interface ToolStatus {
  label: string;
  status: string;
}

export interface LocalImportSource {
  id: string;
  label: string;
  path: string;
}

export interface LocalImportPreview {
  summary: string;
  warnings: string[];
  ready: boolean;
}

export interface SettingsSnapshot {
  firstLaunch: boolean;
  values: SetupSettings;
  trustedProjects: string[];
  personalAccess: boolean;
  canImport: boolean;
  updateStatus: string;
  canInstallUpdate: boolean;
  update?: import('../shared/desktopTabs').UpdateSnapshot;
  runningCommands: { id: string; name: string; directory: string }[];
}

export interface DesktopSettingsBridge {
  load(): Promise<SettingsSnapshot>;
  save(values: SetupSettings): Promise<void>;
  pickExecutable(kind: 'editor' | 'copilot' | 'command'): Promise<string | undefined>;
  pickCommandDirectory(): Promise<string | undefined>;
  diagnose(): Promise<ToolStatus[]>;
  togglePersonalAccess(): Promise<void>;
  removeProjectTrust(project: string): Promise<void>;
  stopCommand(id: string): Promise<void>;
  findImportSources(): Promise<LocalImportSource[]>;
  addImportSource(): Promise<LocalImportSource | undefined>;
  chooseImportState(id: string): Promise<void>;
  previewImport(id: string): Promise<LocalImportPreview>;
  applyImport(id: string): Promise<LocalImportPreview>;
  continueToCockpit(): Promise<void>;
  checkUpdates(): Promise<string>;
  installUpdate(): Promise<string>;
  automaticUpdates(enabled: boolean): Promise<void>;
}

export type AuxiliaryView =
  | { kind: 'input'; title: string; description?: string; placeholder?: string; password: boolean }
  | {
      kind: 'choice';
      title: string;
      placeholder?: string;
      multiple: boolean;
      items: { label: string; description?: string; detail?: string }[];
    }
  | {
      kind: 'diff';
      title: string;
      left: { path: string; text?: string };
      right: { path: string; text?: string };
      editorAvailable: boolean;
    }
  | { kind: 'log'; title: string; lines: string[] };

export interface DesktopAuxiliaryBridge {
  load(): Promise<AuxiliaryView>;
  close(): Promise<void>;
  submit(value: string | number[]): Promise<string | undefined>;
  openComparisonInEditor(): Promise<void>;
  exportLog(): Promise<boolean>;
}

export interface ViewBootstrap {
  windowKind: DesktopView;
  revision: number;
  state?: ViewState;
}

export const channel = {
  bootstrap: 'kerai:view-bootstrap',
  message: 'kerai:client-message',
  hostMessage: 'kerai:host-message',
  viewState: 'kerai:view-state',
  openSettings: 'kerai:open-settings',
  settings: 'kerai:settings',
  auxiliary: 'kerai:auxiliary',
  tabs: 'kerai:tabs',
  tabsState: 'kerai:tabs-state',
  tabMetadata: 'kerai:tab-metadata',
} as const;
