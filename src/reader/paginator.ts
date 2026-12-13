import type { ReadingMode } from '../types';
import { saveProgress } from '../api';

export interface ProgressSnapshot {
  blockId: string;
  scrollRatio: number;
  percent: number;
  currentSpread: number;
  totalSpreads: number;
}

/**
 * Pure pagination math: compute total number of 2-column spreads.
 * Each spread advances by (viewportWidth + columnGap).
 */
export function calculateTotalSpreads(
  scrollWidth: number,
  viewportWidth: number,
  columnGap: number
): number {
  if (viewportWidth <= 0) return 1;
  const stride = viewportWidth + Math.max(0, columnGap);
  if (stride <= 0) return 1;
  // Add small epsilon (2px) to avoid off-by-one from subpixel rounding
  const count = Math.ceil((scrollWidth - 2) / stride);
  return Math.max(1, count);
}

export function clampSpreadIndex(index: number, totalSpreads: number): number {
  const maxIndex = Math.max(0, totalSpreads - 1);
  return Math.min(maxIndex, Math.max(0, Math.round(index)));
}

export function calculateSpreadOffsetPx(
  index: number,
  viewportWidth: number,
  columnGap: number
): number {
  const stride = Math.max(0, viewportWidth) + Math.max(0, columnGap);
  return Math.max(0, index) * stride;
}

export function findSpreadForElementOffset(
  offsetLeft: number,
  viewportWidth: number,
  columnGap: number,
  totalSpreads: number
): number {
  const stride = Math.max(1, viewportWidth + Math.max(0, columnGap));
  const raw = Math.floor(Math.max(0, offsetLeft) / stride);
  return clampSpreadIndex(raw, totalSpreads);
}

export function isMobileViewport(): boolean {
  if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) {
    return true;
  }
  if (typeof window !== 'undefined' && window.innerWidth <= 720) {
    return true;
  }
  return false;
}

export class Paginator {
  private viewportEl: HTMLElement;
  private contentEl: HTMLElement;
  private docHash: string | null = null;
  private mode: ReadingMode = 'spread';
  private currentSpread = 0;
  private totalSpreads = 1;
  private saveTimer: number | null = null;
  private onProgressChange?: (snapshot: ProgressSnapshot) => void;
  private resizeObserver: ResizeObserver | null = null;
  private lastAnchorBlockId = 'b-0';
  private lastScrollRatio = 0;

  constructor(
    viewportEl: HTMLElement,
    contentEl: HTMLElement,
    onProgressChange?: (snapshot: ProgressSnapshot) => void
  ) {
    this.viewportEl = viewportEl;
    this.contentEl = contentEl;
    this.onProgressChange = onProgressChange;

    this.viewportEl.addEventListener('scroll', this.handleScroll, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.recalculateLayout(true);
      });
      this.resizeObserver.observe(this.viewportEl);
    }
  }

  public setDocument(
    docHash: string,
    mode: ReadingMode,
    initialBlockId?: string | null,
    initialScrollRatio?: number | null
  ): void {
    this.docHash = docHash;
    this.mode = mode;
    this.lastAnchorBlockId = initialBlockId || 'b-0';
    this.lastScrollRatio = initialScrollRatio ?? 0;
    this.applyModeClass();

    requestAnimationFrame(() => {
      this.recalculateLayout(false);
      this.restorePosition(this.lastAnchorBlockId, this.lastScrollRatio);
    });
  }

  public setMode(mode: ReadingMode): void {
    if (this.mode === mode) return;
    const anchor = this.captureCurrentAnchor();
    this.lastAnchorBlockId = anchor.blockId;
    this.lastScrollRatio = anchor.scrollRatio;
    this.mode = mode;
    this.applyModeClass();

    requestAnimationFrame(() => {
      this.recalculateLayout(false);
      this.restorePosition(this.lastAnchorBlockId, this.lastScrollRatio);
    });
  }

  public getMode(): ReadingMode {
    return this.mode;
  }

  public nextSpread(): void {
    if (this.mode !== 'spread') return;
    this.goToSpread(this.currentSpread + 1);
  }

  public prevSpread(): void {
    if (this.mode !== 'spread') return;
    this.goToSpread(this.currentSpread - 1);
  }

  public goToSpread(index: number): void {
    if (this.mode !== 'spread') return;
    this.currentSpread = clampSpreadIndex(index, this.totalSpreads);
    const { viewportWidth, columnGap } = this.measureSpreadMetrics();
    const offset = calculateSpreadOffsetPx(this.currentSpread, viewportWidth, columnGap);
    this.contentEl.style.transform = `translate3d(-${offset}px, 0, 0)`;

    const anchor = this.captureCurrentAnchor();
    this.lastAnchorBlockId = anchor.blockId;
    this.lastScrollRatio = anchor.scrollRatio;
    this.emitAndScheduleSave(anchor.blockId, anchor.scrollRatio);
  }

  public jumpToBlock(blockId: string): void {
    const el = this.contentEl.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`);
    if (!el) return;
    this.restorePosition(blockId, 0);
    this.emitAndScheduleSave(blockId, 0);
  }

  public recalculateLayout(preserveAnchor: boolean): void {
    const anchor = preserveAnchor ? this.captureCurrentAnchor() : null;

    if (this.mode === 'spread') {
      const { viewportWidth, columnGap } = this.measureSpreadMetrics();
      this.totalSpreads = calculateTotalSpreads(
        this.contentEl.scrollWidth,
        viewportWidth,
        columnGap
      );
      if (anchor) {
        this.restorePosition(anchor.blockId, anchor.scrollRatio);
      } else {
        this.goToSpread(this.currentSpread);
      }
    } else {
      this.contentEl.style.transform = '';
      this.totalSpreads = 1;
      this.currentSpread = 0;
      if (anchor) {
        this.restorePosition(anchor.blockId, anchor.scrollRatio);
      }
    }
  }

  public destroy(): void {
    this.viewportEl.removeEventListener('scroll', this.handleScroll);
    this.resizeObserver?.disconnect();
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
  }

  private applyModeClass(): void {
    this.viewportEl.classList.remove('mode-spread', 'mode-scroll');
    this.viewportEl.classList.add(this.mode === 'spread' ? 'mode-spread' : 'mode-scroll');
    if (this.mode === 'scroll') {
      this.contentEl.style.transform = '';
    }
  }

  private measureSpreadMetrics(): { viewportWidth: number; columnGap: number } {
    const track = this.contentEl.parentElement ?? this.viewportEl;
    const viewportWidth = track.clientWidth;
    const computed = window.getComputedStyle(this.contentEl);
    const parsedGap = parseFloat(computed.columnGap || '0');
    const columnGap = Number.isFinite(parsedGap) ? parsedGap : 0;
    return { viewportWidth, columnGap };
  }

  private restorePosition(blockId: string, scrollRatio: number): void {
    const target = this.contentEl.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(blockId)}"]`
    );

    if (this.mode === 'spread') {
      const { viewportWidth, columnGap } = this.measureSpreadMetrics();
      this.totalSpreads = calculateTotalSpreads(
        this.contentEl.scrollWidth,
        viewportWidth,
        columnGap
      );
      if (target) {
        // Temporarily reset transform to measure true layout offsetLeft
        const prevTransform = this.contentEl.style.transform;
        this.contentEl.style.transform = 'none';
        const offsetLeft = target.offsetLeft;
        this.contentEl.style.transform = prevTransform;
        const spread = findSpreadForElementOffset(
          offsetLeft,
          viewportWidth,
          columnGap,
          this.totalSpreads
        );
        this.goToSpread(spread);
      } else {
        const approx = Math.round(scrollRatio * Math.max(0, this.totalSpreads - 1));
        this.goToSpread(approx);
      }
      return;
    }

    // Continuous scroll mode
    if (target) {
      const vpRect = this.viewportEl.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const top = this.viewportEl.scrollTop + (targetRect.top - vpRect.top) - 56;
      this.viewportEl.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    } else {
      const maxScroll = Math.max(
        0,
        this.viewportEl.scrollHeight - this.viewportEl.clientHeight
      );
      this.viewportEl.scrollTo({ top: scrollRatio * maxScroll, behavior: 'auto' });
    }
    this.emitSnapshot(blockId, scrollRatio);
  }

  private captureCurrentAnchor(): { blockId: string; scrollRatio: number } {
    const blocks = Array.from(
      this.contentEl.querySelectorAll<HTMLElement>('[data-block-id]')
    );
    if (blocks.length === 0) {
      return { blockId: 'b-0', scrollRatio: 0 };
    }

    if (this.mode === 'spread') {
      const trackRect = (this.contentEl.parentElement ?? this.viewportEl).getBoundingClientRect();
      let bestBlock = blocks[0];
      for (const block of blocks) {
        const rect = block.getBoundingClientRect();
        if (rect.right > trackRect.left + 8 && rect.left < trackRect.right - 8) {
          bestBlock = block;
          break;
        }
      }
      const ratio =
        this.totalSpreads > 1 ? this.currentSpread / (this.totalSpreads - 1) : 0;
      return {
        blockId: bestBlock.dataset.blockId || 'b-0',
        scrollRatio: Math.min(1, Math.max(0, ratio)),
      };
    }

    // Scroll mode: find top-most visible block
    const vpTop = this.viewportEl.getBoundingClientRect().top + 48;
    let bestBlock = blocks[0];
    for (const block of blocks) {
      const rect = block.getBoundingClientRect();
      if (rect.bottom >= vpTop) {
        bestBlock = block;
        break;
      }
    }
    const maxScroll = Math.max(
      1,
      this.viewportEl.scrollHeight - this.viewportEl.clientHeight
    );
    const ratio = Math.min(1, Math.max(0, this.viewportEl.scrollTop / maxScroll));
    return {
      blockId: bestBlock.dataset.blockId || 'b-0',
      scrollRatio: ratio,
    };
  }

  private handleScroll = (): void => {
    if (this.mode !== 'scroll') return;
    const anchor = this.captureCurrentAnchor();
    this.lastAnchorBlockId = anchor.blockId;
    this.lastScrollRatio = anchor.scrollRatio;
    this.emitAndScheduleSave(anchor.blockId, anchor.scrollRatio);
  };

  private emitAndScheduleSave(blockId: string, scrollRatio: number): void {
    this.emitSnapshot(blockId, scrollRatio);
    if (!this.docHash) return;
    const docHash = this.docHash;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      void saveProgress(docHash, blockId, scrollRatio);
    }, 500);
  }

  private emitSnapshot(blockId: string, scrollRatio: number): void {
    const percent =
      this.mode === 'spread'
        ? this.totalSpreads <= 1
          ? 100
          : Math.round(((this.currentSpread + 1) / this.totalSpreads) * 100)
        : Math.round(scrollRatio * 100);

    this.onProgressChange?.({
      blockId,
      scrollRatio,
      percent: Math.min(100, Math.max(0, percent)),
      currentSpread: this.currentSpread + 1,
      totalSpreads: this.totalSpreads,
    });
  }
}
