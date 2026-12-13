import type { DocumentPayload, ReaderPreferences, ReadingMode, ThemeId } from '../types';
import {
  openDocumentContent,
  pickAndReadDocument,
  savePreferences,
} from '../api';
import { applyTypography, renderDocument } from './renderer';
import { isMobileViewport, Paginator, type ProgressSnapshot } from './paginator';
import { TocController } from './toc';
import { AnnotationManager } from './annotations';
import { THEME_OPTIONS, ThemeManager } from './themes';

export class MarkbooksApp {
  private rootEl: HTMLElement;
  private prefs: ReaderPreferences;
  private currentDoc: DocumentPayload | null = null;

  private toolbarEl!: HTMLElement;
  private titleEl!: HTMLElement;
  private modeToggleBtn!: HTMLButtonElement;
  private footerLeftEl!: HTMLElement;
  private footerFillEl!: HTMLElement;
  private footerRightEl!: HTMLElement;
  private welcomeEl!: HTMLElement;
  private dropOverlayEl!: HTMLElement;
  private typographyPopoverEl!: HTMLElement;
  private themePopoverEl!: HTMLElement;
  private fontSizeValueEl!: HTMLElement;
  private lineHeightValueEl!: HTMLElement;

  private paginator!: Paginator;
  private toc!: TocController;
  private annotations!: AnnotationManager;
  private themeManager = new ThemeManager();
  private hideToolbarTimer: number | null = null;

  constructor(rootEl: HTMLElement, initialPrefs: ReaderPreferences) {
    this.rootEl = rootEl;
    this.prefs = initialPrefs;
    this.buildShell();
    this.bindGlobalEvents();
    void this.themeManager.applyTheme(this.prefs.theme, this.prefs, false);
    applyTypography(this.prefs.font_size_px, this.prefs.line_height);
    this.syncTypographyLabels();
  }

  public loadDocument(doc: DocumentPayload): void {
    this.currentDoc = doc;
    this.welcomeEl.style.display = 'none';
    this.titleEl.textContent = doc.title || 'Untitled';

    const contentEl = this.rootEl.querySelector<HTMLElement>('.reader-content')!;
    renderDocument(contentEl, doc);

    const effectiveMode: ReadingMode = isMobileViewport()
      ? 'scroll'
      : this.prefs.desktop_reading_mode;

    this.updateModeButtonLabel(effectiveMode);
    this.paginator.setDocument(
      doc.doc_hash,
      effectiveMode,
      doc.progress?.block_id ?? null,
      doc.progress?.scroll_ratio ?? null
    );
    this.toc.setEntries(doc.toc);
    this.annotations.setDocument(doc.doc_hash, doc.annotations);
    this.scheduleToolbarHide();
  }

  public showWelcome(message?: string): void {
    this.welcomeEl.style.display = 'flex';
    const descEl = this.welcomeEl.querySelector<HTMLElement>('.welcome-desc');
    if (descEl && message) {
      descEl.textContent = message;
    }
  }

  private buildShell(): void {
    this.rootEl.innerHTML = `
      <div class="paper-grain" aria-hidden="true"></div>
      <div class="mb-toolbar-hover-zone" aria-hidden="true"></div>

      <header class="mb-toolbar" role="toolbar" aria-label="Reader controls">
        <div class="mb-toolbar-group">
          <button type="button" class="paper-btn" data-action="open" title="Open Book (Ctrl+O)">Open</button>
          <button type="button" class="paper-btn" data-action="toc" title="Table of Contents (T)">Index</button>
          <button type="button" class="paper-btn" data-action="notes" title="Highlights & Notes (N)">Notes</button>
        </div>

        <div class="mb-doc-title">Markbooks</div>

        <div class="mb-toolbar-group">
          <button type="button" class="paper-btn" data-action="mode" title="Toggle Spread / Scroll">Spread</button>
          <button type="button" class="paper-btn" data-action="typography" title="Font Size & Line Height">Aa</button>
          <button type="button" class="paper-btn" data-action="theme" title="Paper Theme">Theme</button>
          <button type="button" class="paper-btn" data-action="eink" title="Fullscreen B&W E-Ink (B)">E-Ink</button>
        </div>
      </header>

      <main class="reader-stage">
        <div class="reader-viewport mode-spread">
          <div class="spread-spine" aria-hidden="true"></div>
          <button type="button" class="spread-nav-zone prev" aria-label="Previous spread"></button>
          <button type="button" class="spread-nav-zone next" aria-label="Next spread"></button>
          <div class="spread-track">
            <article class="reader-content"></article>
          </div>
        </div>

        <section class="welcome-screen">
          <div class="welcome-card">
            <h1>Markbooks</h1>
            <p class="welcome-desc">
              A quiet, tactile notebook for Portable Markdown (<code>.pmd</code>) and Markdown (<code>.md</code>) books.
            </p>
            <button type="button" class="paper-btn" data-action="welcome-open">Open Book</button>
            <p class="welcome-hint">Or drag and drop a <code>.pmd</code> / <code>.md</code> file anywhere here.</p>
          </div>
        </section>
      </main>

      <footer class="mb-footer" aria-live="polite">
        <span class="mb-footer-left"></span>
        <div class="mb-footer-track"><div class="mb-footer-fill"></div></div>
        <span class="mb-footer-right"></span>
      </footer>

      <aside class="mb-drawer left" id="toc-drawer" aria-label="Table of Contents">
        <div class="mb-drawer-header">
          <span>Table of Contents</span>
          <button type="button" class="paper-btn paper-btn-icon" data-action="close-toc" aria-label="Close">×</button>
        </div>
        <div class="mb-drawer-body"></div>
      </aside>

      <aside class="mb-drawer right" id="notes-drawer" aria-label="Highlights and Notes">
        <div class="mb-drawer-header">
          <span>Highlights &amp; Notes</span>
          <button type="button" class="paper-btn paper-btn-icon" data-action="close-notes" aria-label="Close">×</button>
        </div>
        <div class="mb-drawer-body"></div>
      </aside>

      <div class="mb-popover" id="typography-popover" role="dialog" aria-label="Typography settings">
        <div class="mb-popover-row">
          <span>Font Size</span>
          <div class="mb-toolbar-group">
            <button type="button" class="paper-btn paper-btn-icon" data-action="font-dec">−</button>
            <span id="font-size-val">19px</span>
            <button type="button" class="paper-btn paper-btn-icon" data-action="font-inc">+</button>
          </div>
        </div>
        <div class="mb-popover-row">
          <span>Line Height</span>
          <div class="mb-toolbar-group">
            <button type="button" class="paper-btn paper-btn-icon" data-action="lh-dec">−</button>
            <span id="line-height-val">1.70</span>
            <button type="button" class="paper-btn paper-btn-icon" data-action="lh-inc">+</button>
          </div>
        </div>
      </div>

      <div class="mb-popover" id="theme-popover" role="dialog" aria-label="Theme selection">
        <div class="theme-grid"></div>
      </div>

      <div class="selection-popover" id="selection-popover" role="dialog" aria-label="Highlight text">
        <div class="selection-colors">
          <button type="button" class="swatch-btn is-selected" data-color="amber" title="Amber highlight"></button>
          <button type="button" class="swatch-btn" data-color="sage" title="Sage highlight"></button>
          <button type="button" class="swatch-btn" data-color="rose" title="Rose highlight"></button>
        </div>
        <textarea class="selection-note-input" placeholder="Optional margin note..."></textarea>
        <div class="mb-toolbar-group" style="justify-content: flex-end;">
          <button type="button" class="paper-btn" data-action="cancel-highlight">Cancel</button>
          <button type="button" class="paper-btn" data-action="save-highlight">Save</button>
        </div>
      </div>

      <div class="drop-overlay" aria-hidden="true">
        <div class="drop-overlay-box">Drop .pmd or .md file to open</div>
      </div>
    `;

    this.toolbarEl = this.rootEl.querySelector('.mb-toolbar')!;
    this.titleEl = this.rootEl.querySelector('.mb-doc-title')!;
    this.modeToggleBtn = this.rootEl.querySelector('[data-action="mode"]')!;
    this.footerLeftEl = this.rootEl.querySelector('.mb-footer-left')!;
    this.footerFillEl = this.rootEl.querySelector('.mb-footer-fill')!;
    this.footerRightEl = this.rootEl.querySelector('.mb-footer-right')!;
    this.welcomeEl = this.rootEl.querySelector('.welcome-screen')!;
    this.dropOverlayEl = this.rootEl.querySelector('.drop-overlay')!;
    this.typographyPopoverEl = this.rootEl.querySelector('#typography-popover')!;
    this.themePopoverEl = this.rootEl.querySelector('#theme-popover')!;
    this.fontSizeValueEl = this.rootEl.querySelector('#font-size-val')!;
    this.lineHeightValueEl = this.rootEl.querySelector('#line-height-val')!;

    if (isMobileViewport()) {
      this.modeToggleBtn.style.display = 'none';
    }

    const viewportEl = this.rootEl.querySelector<HTMLElement>('.reader-viewport')!;
    const contentEl = this.rootEl.querySelector<HTMLElement>('.reader-content')!;
    const tocDrawerEl = this.rootEl.querySelector<HTMLElement>('#toc-drawer')!;
    const notesDrawerEl = this.rootEl.querySelector<HTMLElement>('#notes-drawer')!;
    const selPopoverEl = this.rootEl.querySelector<HTMLElement>('#selection-popover')!;

    this.paginator = new Paginator(viewportEl, contentEl, (snapshot) =>
      this.handleProgressUpdate(snapshot)
    );
    this.toc = new TocController(tocDrawerEl, (blockId) => {
      this.paginator.jumpToBlock(blockId);
    });
    this.annotations = new AnnotationManager(
      contentEl,
      notesDrawerEl,
      selPopoverEl,
      (blockId) => {
        this.paginator.jumpToBlock(blockId);
      }
    );

    this.populateThemeOptions();
  }

  private populateThemeOptions(): void {
    const grid = this.themePopoverEl.querySelector<HTMLElement>('.theme-grid')!;
    grid.innerHTML = '';

    for (const opt of THEME_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'paper-btn theme-option';
      btn.dataset.themeId = opt.id;
      btn.innerHTML = `<span>${opt.label}</span><span class="theme-swatch" style="background:${opt.swatchColor}"></span>`;
      btn.addEventListener('click', () => {
        void this.selectTheme(opt.id);
        this.closePopovers();
      });
      grid.appendChild(btn);
    }
    this.syncThemeActiveState();
  }

  private bindGlobalEvents(): void {
    // Toolbar buttons
    this.rootEl
      .querySelector('[data-action="open"]')
      ?.addEventListener('click', () => void this.handleOpenFile());
    this.rootEl
      .querySelector('[data-action="welcome-open"]')
      ?.addEventListener('click', () => void this.handleOpenFile());

    this.rootEl.querySelector('[data-action="toc"]')?.addEventListener('click', () => {
      this.annotations.closeDrawer();
      this.closePopovers();
      this.toc.toggle();
    });
    this.rootEl
      .querySelector('[data-action="close-toc"]')
      ?.addEventListener('click', () => this.toc.close());

    this.rootEl.querySelector('[data-action="notes"]')?.addEventListener('click', () => {
      this.toc.close();
      this.closePopovers();
      this.annotations.toggleDrawer();
    });
    this.rootEl
      .querySelector('[data-action="close-notes"]')
      ?.addEventListener('click', () => this.annotations.closeDrawer());

    this.modeToggleBtn.addEventListener('click', () => void this.toggleReadingMode());

    this.rootEl
      .querySelector('[data-action="typography"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePopover(this.typographyPopoverEl, e.currentTarget as HTMLElement);
      });

    this.rootEl
      .querySelector('[data-action="theme"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePopover(this.themePopoverEl, e.currentTarget as HTMLElement);
      });

    this.rootEl
      .querySelector('[data-action="eink"]')
      ?.addEventListener('click', () => void this.toggleEinkMode());

    // Typography steppers
    this.rootEl
      .querySelector('[data-action="font-dec"]')
      ?.addEventListener('click', () => void this.adjustFontSize(-1));
    this.rootEl
      .querySelector('[data-action="font-inc"]')
      ?.addEventListener('click', () => void this.adjustFontSize(1));
    this.rootEl
      .querySelector('[data-action="lh-dec"]')
      ?.addEventListener('click', () => void this.adjustLineHeight(-0.05));
    this.rootEl
      .querySelector('[data-action="lh-inc"]')
      ?.addEventListener('click', () => void this.adjustLineHeight(0.05));

    // Spread edge click zones
    this.rootEl
      .querySelector('.spread-nav-zone.prev')
      ?.addEventListener('click', () => this.paginator.prevSpread());
    this.rootEl
      .querySelector('.spread-nav-zone.next')
      ?.addEventListener('click', () => this.paginator.nextSpread());

    // Auto-hiding toolbar hover / tap
    const hoverZone = this.rootEl.querySelector('.mb-toolbar-hover-zone')!;
    hoverZone.addEventListener('mouseenter', () => this.showToolbar());
    this.toolbarEl.addEventListener('mouseenter', () => this.cancelToolbarHide());
    this.toolbarEl.addEventListener('mouseleave', () => this.scheduleToolbarHide());

    // Tap top edge on touch devices to reveal toolbar
    this.rootEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (
        !this.typographyPopoverEl.contains(target) &&
        !this.themePopoverEl.contains(target)
      ) {
        this.closePopovers();
      }
      if (e.clientY <= 56 && this.currentDoc) {
        this.showToolbar();
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));

    // Drag and drop .pmd / .md
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.dropOverlayEl.classList.add('is-active');
    });
    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null) {
        this.dropOverlayEl.classList.remove('is-active');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropOverlayEl.classList.remove('is-active');
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!/\.(pmd|md|markdown)$/i.test(file.name)) return;
      void file.text().then(async (text) => {
        const doc = await openDocumentContent(text, file.name);
        this.loadDocument(doc);
      });
    });
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') {
        this.annotations.hidePopover();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      void this.handleOpenFile();
      return;
    }

    switch (e.key) {
      case 'ArrowRight':
      case ' ':
        if (this.paginator.getMode() === 'spread' && this.currentDoc) {
          e.preventDefault();
          this.paginator.nextSpread();
        }
        break;
      case 'ArrowLeft':
        if (this.paginator.getMode() === 'spread' && this.currentDoc) {
          e.preventDefault();
          this.paginator.prevSpread();
        }
        break;
      case 't':
      case 'T':
        if (this.currentDoc) {
          this.annotations.closeDrawer();
          this.toc.toggle();
        }
        break;
      case 'n':
      case 'N':
        if (this.currentDoc) {
          this.toc.close();
          this.annotations.toggleDrawer();
        }
        break;
      case 'b':
      case 'B':
      case 'F11':
        e.preventDefault();
        void this.toggleEinkMode();
        break;
      case 'Escape':
        this.closePopovers();
        this.toc.close();
        this.annotations.closeDrawer();
        this.annotations.hidePopover();
        if (this.themeManager.getTheme() === 'eink-bw') {
          void this.selectTheme(this.themeManager.getPreviousNonEinkTheme());
        }
        break;
    }
  }

  private async handleOpenFile(): Promise<void> {
    try {
      const doc = await pickAndReadDocument();
      if (doc) {
        this.loadDocument(doc);
      }
    } catch (err) {
      this.showWelcome(
        `Could not open document: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async toggleReadingMode(): Promise<void> {
    const next: ReadingMode =
      this.paginator.getMode() === 'spread' ? 'scroll' : 'spread';
    this.paginator.setMode(next);
    this.updateModeButtonLabel(next);
    this.prefs = { ...this.prefs, desktop_reading_mode: next };
    await savePreferences(this.prefs);
  }

  private updateModeButtonLabel(mode: ReadingMode): void {
    this.modeToggleBtn.textContent = mode === 'spread' ? 'Spread' : 'Scroll';
    this.modeToggleBtn.classList.toggle('is-active', mode === 'spread');
  }

  private async adjustFontSize(delta: number): Promise<void> {
    const next = Math.min(28, Math.max(15, this.prefs.font_size_px + delta));
    if (next === this.prefs.font_size_px) return;
    this.prefs = { ...this.prefs, font_size_px: next };
    applyTypography(this.prefs.font_size_px, this.prefs.line_height);
    this.syncTypographyLabels();
    this.paginator.recalculateLayout(true);
    await savePreferences(this.prefs);
  }

  private async adjustLineHeight(delta: number): Promise<void> {
    const rounded = Math.round((this.prefs.line_height + delta) * 100) / 100;
    const next = Math.min(2.0, Math.max(1.45, rounded));
    if (next === this.prefs.line_height) return;
    this.prefs = { ...this.prefs, line_height: next };
    applyTypography(this.prefs.font_size_px, this.prefs.line_height);
    this.syncTypographyLabels();
    this.paginator.recalculateLayout(true);
    await savePreferences(this.prefs);
  }

  private syncTypographyLabels(): void {
    this.fontSizeValueEl.textContent = `${this.prefs.font_size_px}px`;
    this.lineHeightValueEl.textContent = this.prefs.line_height.toFixed(2);
  }

  private async selectTheme(theme: ThemeId): Promise<void> {
    this.prefs = await this.themeManager.applyTheme(theme, this.prefs, true);
    this.syncThemeActiveState();
    if (theme === 'eink-bw') {
      this.toolbarEl.classList.add('is-hidden');
    } else {
      this.showToolbar();
    }
  }

  private async toggleEinkMode(): Promise<void> {
    const next =
      this.themeManager.getTheme() === 'eink-bw'
        ? this.themeManager.getPreviousNonEinkTheme()
        : 'eink-bw';
    await this.selectTheme(next);
  }

  private syncThemeActiveState(): void {
    const active = this.themeManager.getTheme();
    this.themePopoverEl
      .querySelectorAll<HTMLButtonElement>('.theme-option')
      .forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.themeId === active);
      });
  }

  private togglePopover(popover: HTMLElement, anchor: HTMLElement): void {
    const wasOpen = popover.classList.contains('is-open');
    this.closePopovers();
    if (wasOpen) return;

    const rect = anchor.getBoundingClientRect();
    popover.style.top = `${rect.bottom + 8}px`;
    popover.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
    popover.classList.add('is-open');
    this.cancelToolbarHide();
  }

  private closePopovers(): void {
    this.typographyPopoverEl.classList.remove('is-open');
    this.themePopoverEl.classList.remove('is-open');
  }

  private showToolbar(): void {
    this.toolbarEl.classList.remove('is-hidden');
    this.scheduleToolbarHide();
  }

  private cancelToolbarHide(): void {
    if (this.hideToolbarTimer !== null) {
      window.clearTimeout(this.hideToolbarTimer);
      this.hideToolbarTimer = null;
    }
  }

  private scheduleToolbarHide(): void {
    this.cancelToolbarHide();
    if (!this.currentDoc) return;
    this.hideToolbarTimer = window.setTimeout(() => {
      if (
        !this.typographyPopoverEl.classList.contains('is-open') &&
        !this.themePopoverEl.classList.contains('is-open') &&
        !this.toc.isOpen() &&
        !this.annotations.isDrawerOpen()
      ) {
        this.toolbarEl.classList.add('is-hidden');
      }
    }, 3000);
  }

  private handleProgressUpdate(snapshot: ProgressSnapshot): void {
    this.toc.setActiveBlock(snapshot.blockId);
    this.footerFillEl.style.width = `${snapshot.percent}%`;
    this.footerRightEl.textContent = `${snapshot.percent}%`;

    if (this.paginator.getMode() === 'spread') {
      this.footerLeftEl.textContent = `Spread ${snapshot.currentSpread} / ${snapshot.totalSpreads}`;
    } else {
      this.footerLeftEl.textContent = 'Scroll';
    }
  }
}
