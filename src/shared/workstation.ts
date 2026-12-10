export type DevTool = 'code' | 'visualStudio' | 'gitExtensions';
export type ContainerEngine = 'docker' | 'podman';
export type ContainerPreference = 'auto' | ContainerEngine;
export interface DevProjectSettings {
  favorite: boolean;
  tags: string[];
  editor: 'default' | 'code' | 'visualStudio';
  target: string;
  url: string;
  swagger: string;
}
export const defaultDevProject: DevProjectSettings = {
  favorite: false,
  tags: [],
  editor: 'default',
  target: '',
  url: '',
  swagger: '',
};
export interface LocalServiceConfig {
  id: string;
  projectId: string;
  name: string;
  executable: string;
  args: string[];
  directory: string;
  port?: number;
  healthUrl: string;
  dependencies: string[];
}
export interface LaunchProfile {
  id: string;
  name: string;
  serviceIds: string[];
}
export interface WorkstationConfig {
  version: 1;
  containerEngine?: ContainerPreference;
  tools: Record<DevTool, string>;
  projects: Record<string, DevProjectSettings>;
  services: LocalServiceConfig[];
  profiles: LaunchProfile[];
}
export const emptyWorkstationConfig: WorkstationConfig = {
  version: 1,
  tools: { code: '', visualStudio: '', gitExtensions: '' },
  projects: {},
  services: [],
  profiles: [],
};
export interface DevProject {
  id: string;
  name: string;
  path: string;
  available: boolean;
  trusted: boolean;
  branch?: string;
  changes?: number;
  editorState: 'confirmed' | 'requested' | 'unknown';
  editorDetail: string;
  settings: DevProjectSettings;
}
export interface LocalServiceState {
  id: string;
  status: 'running' | 'stopped' | 'exited' | 'failed';
  pid?: number;
  startedAt?: string;
  exitCode?: number | null;
  portState: 'open' | 'closed' | 'unknown';
  health: 'healthy' | 'unhealthy' | 'unchecked';
  owners: string[];
}
export interface DevContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  composeProject: string;
  composeService: string;
}
export interface WorkstationSnapshot {
  config: WorkstationConfig;
  projects: DevProject[];
  services: LocalServiceState[];
  tools: { id: DevTool; path?: string; available: boolean; detail: string }[];
  docker: {
    engine?: ContainerEngine;
    target?: string;
    available: boolean;
    context: string;
    local: boolean;
    error?: string;
    containers: DevContainer[];
  };
  refreshedAt: string;
}
export interface DevDiscovery {
  targets: string[];
  suggestions: LocalServiceConfig[];
  notes: string[];
}
export type WorkstationCommand =
  | { action: 'snapshot' }
  | { action: 'save'; config: WorkstationConfig }
  | { action: 'addProjects' }
  | { action: 'trust'; projectId: string }
  | { action: 'discover'; projectId: string }
  | {
      action: 'open';
      projectId: string;
      target:
        | 'editor'
        | 'code'
        | 'visualStudio'
        | 'gitExtensions'
        | 'terminal'
        | 'folder'
        | 'url'
        | 'swagger';
    }
  | { action: 'service'; id: string; operation: 'start' | 'stop' | 'restart' }
  | { action: 'profile'; id: string; operation: 'start' | 'stop' }
  | {
      action: 'logs';
      id: string;
      container?: boolean;
      diagnostic?: boolean;
      context?: string;
      engine?: ContainerEngine;
      target?: string;
    }
  | {
      action: 'container';
      id: string;
      operation: 'start' | 'stop' | 'restart';
      context: string;
      engine?: ContainerEngine;
      target?: string;
    };
export interface WorkstationMessage {
  type: 'workstation';
  requestId: string;
  command: WorkstationCommand;
}
export interface WorkstationResult {
  type: 'workstationResult';
  requestId: string;
  snapshot?: WorkstationSnapshot;
  discovery?: DevDiscovery;
  logs?: string;
  logPath?: string;
  notice?: string;
  error?: string;
}
