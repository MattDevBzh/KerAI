import { contextBridge, ipcRenderer } from 'electron';
import {
  channel,
  type DesktopAuxiliaryBridge,
  type DesktopBridge,
  type DesktopSettingsBridge,
  type ViewBootstrap,
} from './bridge';
import type { HostMessage } from '../shared/types';

if (
  process.isMainFrame &&
  window.location.protocol === 'kerai:' &&
  window.location.host === 'app'
) {
  switch (window.location.pathname) {
    case '/':
    case '/dashboard': {
      const bootstrap: ViewBootstrap | undefined = ipcRenderer.sendSync(channel.bootstrap);
      if (!bootstrap) break;
      let state = bootstrap.state;
      let revision = bootstrap.revision;
      const bridge: DesktopBridge = {
        windowKind: bootstrap.windowKind,
        postMessage: (message) => ipcRenderer.send(channel.message, message),
        subscribe(listener) {
          const receive = (_event: unknown, message: HostMessage) => listener(message);
          ipcRenderer.on(channel.hostMessage, receive);
          return () => {
            ipcRenderer.removeListener(channel.hostMessage, receive);
          };
        },
        getState: () => state,
        setState(next) {
          state = next;
          ipcRenderer.send(channel.viewState, { revision: ++revision, state: next });
        },
        openSettings: () => ipcRenderer.invoke(channel.openSettings),
      };
      contextBridge.exposeInMainWorld('keraiDesktop', bridge);
      break;
    }
    case '/settings': {
      const bridge: DesktopSettingsBridge = {
        load: () => ipcRenderer.invoke(channel.settings, 'load'),
        save: (values) => ipcRenderer.invoke(channel.settings, 'save', values),
        pickExecutable: (kind) => ipcRenderer.invoke(channel.settings, 'pickExecutable', kind),
        pickCommandDirectory: () => ipcRenderer.invoke(channel.settings, 'pickCommandDirectory'),
        diagnose: () => ipcRenderer.invoke(channel.settings, 'diagnose'),
        togglePersonalAccess: () => ipcRenderer.invoke(channel.settings, 'togglePersonalAccess'),
        removeProjectTrust: (root) =>
          ipcRenderer.invoke(channel.settings, 'removeProjectTrust', root),
        stopCommand: (id) => ipcRenderer.invoke(channel.settings, 'stopCommand', id),
        findImportSources: () => ipcRenderer.invoke(channel.settings, 'findImportSources'),
        addImportSource: () => ipcRenderer.invoke(channel.settings, 'addImportSource'),
        chooseImportState: (id) => ipcRenderer.invoke(channel.settings, 'chooseImportState', id),
        previewImport: (id) => ipcRenderer.invoke(channel.settings, 'previewImport', id),
        applyImport: (id) => ipcRenderer.invoke(channel.settings, 'applyImport', id),
        continueToCockpit: () => ipcRenderer.invoke(channel.settings, 'continueToCockpit'),
        checkUpdates: () => ipcRenderer.invoke(channel.settings, 'checkUpdates'),
        installUpdate: () => ipcRenderer.invoke(channel.settings, 'installUpdate'),
      };
      contextBridge.exposeInMainWorld('keraiDesktopSettings', bridge);
      break;
    }
    case '/diff': {
      const bridge: DesktopAuxiliaryBridge = {
        load: () => ipcRenderer.invoke(channel.auxiliary, 'load'),
        close: () => ipcRenderer.invoke(channel.auxiliary, 'close'),
        submit: (value) => ipcRenderer.invoke(channel.auxiliary, 'submit', value),
        openComparisonInEditor: () =>
          ipcRenderer.invoke(channel.auxiliary, 'openComparisonInEditor'),
        exportLog: () => ipcRenderer.invoke(channel.auxiliary, 'exportLog'),
      };
      contextBridge.exposeInMainWorld('keraiDesktopAuxiliary', bridge);
    }
  }
}
