import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/source-serif-4';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app/App.tsx';
import { applyTheme, getThemePreference } from './lib/theme.ts';

registerSW({ immediate: true }); // o app abre offline e se atualiza sozinho (os dados ficam no IndexedDB, não no cache)
applyTheme(getThemePreference());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
