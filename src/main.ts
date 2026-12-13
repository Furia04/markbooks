import '@fontsource-variable/literata';
import './styles/themes.css';
import './styles/reader.css';
import './styles/chrome.css';

import {
  getLastDocument,
  getPreferences,
  isTauriEnvironment,
  openDocument,
  openDocumentContent,
} from './api';
import { MarkbooksApp } from './reader/chrome';

async function bootstrap(): Promise<void> {
  const rootEl = document.getElementById('app');
  if (!rootEl) return;

  const prefs = await getPreferences();
  const app = new MarkbooksApp(rootEl, prefs);

  if (!isTauriEnvironment() && new URLSearchParams(window.location.search).get('demo') === '1') {
    try {
      const res = await fetch('/samples/demo.pmd');
      if (res.ok) {
        const doc = await openDocumentContent(await res.text(), 'demo.pmd');
        app.loadDocument(doc);
        return;
      }
    } catch {
      // Fall through to welcome screen
    }
  }

  try {
    const lastPath = await getLastDocument();
    if (lastPath) {
      const doc = await openDocument(lastPath);
      app.loadDocument(doc);
      return;
    }
  } catch {
    // Last document missing or moved: show clean welcome screen
  }

  app.showWelcome();
}

void bootstrap();
