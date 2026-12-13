import type { ReaderPreferences, ThemeId } from '../types';
import { savePreferences, setWindowFullscreen } from '../api';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  swatchColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'sepia', label: 'Sepia Notebook', swatchColor: '#F4ECD8' },
  { id: 'light', label: 'Light Paper', swatchColor: '#FAF9F5' },
  { id: 'dark', label: 'Dark Charcoal', swatchColor: '#1E1D1B' },
  { id: 'no-blue', label: 'No Blue Light', swatchColor: '#1A1208' },
  { id: 'eink-bw', label: 'Fullscreen B&W (E-Ink)', swatchColor: '#FFFFFF' },
];

export class ThemeManager {
  private currentTheme: ThemeId = 'sepia';
  private previousNonEinkTheme: ThemeId = 'sepia';

  public async applyTheme(
    theme: ThemeId,
    prefs: ReaderPreferences,
    persist = true
  ): Promise<ReaderPreferences> {
    if (theme !== 'eink-bw') {
      this.previousNonEinkTheme = theme;
    }

    const wasEink = this.currentTheme === 'eink-bw';
    const isEink = theme === 'eink-bw';
    this.currentTheme = theme;

    document.documentElement.setAttribute('data-theme', theme);

    if (isEink && !wasEink) {
      await setWindowFullscreen(true);
    } else if (!isEink && wasEink) {
      await setWindowFullscreen(false);
    }

    const updated: ReaderPreferences = { ...prefs, theme };
    if (persist) {
      await savePreferences(updated);
    }
    return updated;
  }

  public getTheme(): ThemeId {
    return this.currentTheme;
  }

  public getPreviousNonEinkTheme(): ThemeId {
    return this.previousNonEinkTheme;
  }
}
