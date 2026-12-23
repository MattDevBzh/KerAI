import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { deferred } from './DeferredScreen';
const DashboardWindow = deferred(() =>
  import('./DashboardUI').then((module) => module.DashboardWindow),
);
import './styles.css';
import './themes.css';
import './ergonomics.css';
import './desktop.css';
import './navigation.css';
import './azure-theme.css';
import './fil.css';
import { InterfaceProvider } from './FilPreferences';
import { ZoomProvider } from './ZoomControls';
import { ThemeProvider } from './ThemePicker';
import { SessionViewProvider } from './SessionViewPreference';
import { SessionLayoutProvider } from './SessionLayout';
import { RewardProvider } from './RewardProvider';
import { SecretThemeProvider } from './SecretThemes';
import { installDesktopAppearance } from './environment';
installDesktopAppearance();
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ZoomProvider>
      <RewardProvider>
        <SecretThemeProvider>
          <ThemeProvider>
            <SessionViewProvider>
              <SessionLayoutProvider>
                {window.keraiDesktop?.windowKind === 'dashboard' ||
                document.documentElement.dataset.studioSurface === 'control' ||
                new URLSearchParams(location.search).get('surface') === 'control' ? (
                  <DashboardWindow />
                ) : (
                  <InterfaceProvider>
                    <App />
                  </InterfaceProvider>
                )}
              </SessionLayoutProvider>
            </SessionViewProvider>
          </ThemeProvider>
        </SecretThemeProvider>
      </RewardProvider>
    </ZoomProvider>
  </React.StrictMode>,
);
