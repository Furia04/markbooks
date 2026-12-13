import type { Annotation, HighlightColor } from '../types';
import { deleteAnnotation, saveAnnotation } from '../api';

export interface SelectionAnchor {
  blockId: string;
  startOffset: number;
  endOffset: number;
  quote: string;
}

/**
 * Pure anchoring & fallback helper:
 * 1. Check if `blockEl.textContent` at `[preferredStart, preferredEnd)` matches `quote`.
 * 2. If not (e.g. file edited externally), search for `quote` in `blockEl.textContent`
 *    picking the occurrence closest to `preferredStart`.
 * 3. Return null if `quote` is not found in `blockEl` (note remains in drawer).
 */
export function findTextOffsetsInBlock(
  blockEl: HTMLElement,
  quote: string,
  preferredStart: number,
  preferredEnd: number
): { start: number; end: number } | null {
  if (!quote) return null;
  const fullText = blockEl.textContent ?? '';
  if (!fullText) return null;

  if (
    preferredStart >= 0 &&
    preferredEnd <= fullText.length &&
    preferredEnd > preferredStart &&
    fullText.slice(preferredStart, preferredEnd) === quote
  ) {
    return { start: preferredStart, end: preferredEnd };
  }

  // Fallback: search for quote inside the block
  let bestIndex = -1;
  let bestDistance = Infinity;
  let searchFrom = 0;

  while (searchFrom <= fullText.length - quote.length) {
    const idx = fullText.indexOf(quote, searchFrom);
    if (idx === -1) break;
    const dist = Math.abs(idx - preferredStart);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestIndex = idx;
    }
    searchFrom = idx + 1;
  }

  if (bestIndex === -1) return null;
  return { start: bestIndex, end: bestIndex + quote.length };
}

/**
 * Wraps character offsets [startOffset, endOffset) inside `blockEl` with <mark class="mb-highlight">.
 * Handles ranges spanning multiple text nodes without corrupting sibling tags.
 */
export function wrapTextRangeWithMark(
  blockEl: HTMLElement,
  startOffset: number,
  endOffset: number,
  annotationId: string,
  color: HighlightColor
): HTMLElement[] {
  if (endOffset <= startOffset) return [];
  const doc = blockEl.ownerDocument;
  const walker = doc.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  const textNodes: Array<{ node: Text; start: number; end: number }> = [];

  let cursor = 0;
  let current = walker.nextNode() as Text | null;
  while (current) {
    const len = current.nodeValue?.length ?? 0;
    textNodes.push({ node: current, start: cursor, end: cursor + len });
    cursor += len;
    current = walker.nextNode() as Text | null;
  }

  const createdMarks: HTMLElement[] = [];

  for (const entry of textNodes) {
    if (entry.end <= startOffset || entry.start >= endOffset) continue;

    const localStart = Math.max(0, startOffset - entry.start);
    const localEnd = Math.min(entry.node.nodeValue?.length ?? 0, endOffset - entry.start);
    if (localEnd <= localStart) continue;

    let targetNode = entry.node;
    if (localStart > 0) {
      targetNode = targetNode.splitText(localStart);
    }
    const sliceLen = localEnd - localStart;
    if (sliceLen < (targetNode.nodeValue?.length ?? 0)) {
      targetNode.splitText(sliceLen);
    }

    const mark = doc.createElement('mark');
    mark.className = 'mb-highlight';
    mark.dataset.annotationId = annotationId;
    mark.dataset.color = color;
    targetNode.parentNode?.insertBefore(mark, targetNode);
    mark.appendChild(targetNode);
    createdMarks.push(mark);
  }

  return createdMarks;
}

export function computeSelectionAnchor(
  contentEl: HTMLElement,
  range: Range
): SelectionAnchor | null {
  if (range.collapsed) return null;
  const quote = range.toString();
  if (!quote.trim()) return null;

  const startContainer = range.startContainer;
  const startEl =
    startContainer.nodeType === Node.ELEMENT_NODE
      ? (startContainer as HTMLElement)
      : startContainer.parentElement;

  const blockEl = startEl?.closest<HTMLElement>('[data-block-id]');
  if (!blockEl || !contentEl.contains(blockEl)) return null;

  const endContainer = range.endContainer;
  const endEl =
    endContainer.nodeType === Node.ELEMENT_NODE
      ? (endContainer as HTMLElement)
      : endContainer.parentElement;
  const endBlock = endEl?.closest<HTMLElement>('[data-block-id]');

  // Keep highlight anchored within a single top-level block
  if (endBlock !== blockEl) return null;

  const preRange = blockEl.ownerDocument.createRange();
  preRange.selectNodeContents(blockEl);
  preRange.setEnd(range.startContainer, range.startOffset);
  const startOffset = preRange.toString().length;
  const endOffset = startOffset + quote.length;

  const blockId = blockEl.dataset.blockId;
  if (!blockId) return null;

  return { blockId, startOffset, endOffset, quote };
}

export class AnnotationManager {
  private contentEl: HTMLElement;
  private drawerEl: HTMLElement;
  private drawerListEl: HTMLElement;
  private popoverEl: HTMLElement;
  private noteInputEl: HTMLTextAreaElement;
  private docHash: string | null = null;
  private annotations: Annotation[] = [];
  private selectedColor: HighlightColor = 'amber';
  private pendingAnchor: SelectionAnchor | null = null;
  private onJumpToBlock: (blockId: string) => void;

  constructor(
    contentEl: HTMLElement,
    drawerEl: HTMLElement,
    popoverEl: HTMLElement,
    onJumpToBlock: (blockId: string) => void
  ) {
    this.contentEl = contentEl;
    this.drawerEl = drawerEl;
    this.drawerListEl =
      drawerEl.querySelector<HTMLElement>('.mb-drawer-body') ?? drawerEl;
    this.popoverEl = popoverEl;
    this.onJumpToBlock = onJumpToBlock;

    this.noteInputEl = popoverEl.querySelector<HTMLTextAreaElement>(
      '.selection-note-input'
    )!;

    this.bindPopoverEvents();
    this.contentEl.addEventListener('mouseup', this.handleSelectionEnd);
    this.contentEl.addEventListener('touchend', this.handleSelectionEnd);
  }

  public setDocument(docHash: string, annotations: Annotation[]): void {
    this.docHash = docHash;
    this.annotations = [...annotations];
    this.hidePopover();
    this.hydrateAllHighlights();
    this.renderDrawer();
  }

  public openDrawer(): void {
    this.drawerEl.classList.add('is-open');
  }

  public closeDrawer(): void {
    this.drawerEl.classList.remove('is-open');
  }

  public toggleDrawer(): boolean {
    return this.drawerEl.classList.toggle('is-open');
  }

  public isDrawerOpen(): boolean {
    return this.drawerEl.classList.contains('is-open');
  }

  public hidePopover(): void {
    this.popoverEl.classList.remove('is-open');
    this.pendingAnchor = null;
  }

  public destroy(): void {
    this.contentEl.removeEventListener('mouseup', this.handleSelectionEnd);
    this.contentEl.removeEventListener('touchend', this.handleSelectionEnd);
  }

  private hydrateAllHighlights(): void {
    // Clear existing marks if re-hydrating
    const existing = this.contentEl.querySelectorAll('mark.mb-highlight');
    existing.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      parent.normalize();
    });

    for (const ann of this.annotations) {
      this.applyHighlightToDom(ann);
    }
  }

  private applyHighlightToDom(ann: Annotation): void {
    const blockEl = this.contentEl.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(ann.block_id)}"]`
    );
    if (!blockEl) return;

    const offsets = findTextOffsetsInBlock(
      blockEl,
      ann.quote,
      ann.start_offset,
      ann.end_offset
    );
    if (!offsets) return;

    wrapTextRangeWithMark(blockEl, offsets.start, offsets.end, ann.id, ann.color);
  }

  private handleSelectionEnd = (): void => {
    window.setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        return;
      }

      const range = selection.getRangeAt(0);
      const anchor = computeSelectionAnchor(this.contentEl, range);
      if (!anchor) {
        this.hidePopover();
        return;
      }

      this.pendingAnchor = anchor;
      this.noteInputEl.value = '';
      this.positionPopover(range);
      this.popoverEl.classList.add('is-open');
    }, 10);
  };

  private positionPopover(range: Range): void {
    const rect = range.getBoundingClientRect();
    const popWidth = 248;
    const left = Math.min(
      window.innerWidth - popWidth - 12,
      Math.max(12, rect.left + rect.width / 2 - popWidth / 2)
    );
    const top = Math.max(12, rect.bottom + 8);
    this.popoverEl.style.left = `${left}px`;
    this.popoverEl.style.top = `${Math.min(window.innerHeight - 160, top)}px`;
  }

  private bindPopoverEvents(): void {
    const swatches = this.popoverEl.querySelectorAll<HTMLButtonElement>('.swatch-btn');
    swatches.forEach((btn) => {
      btn.addEventListener('click', () => {
        const color = (btn.dataset.color as HighlightColor) || 'amber';
        this.selectedColor = color;
        swatches.forEach((s) => s.classList.toggle('is-selected', s === btn));
      });
    });

    const saveBtn = this.popoverEl.querySelector<HTMLButtonElement>('[data-action="save-highlight"]');
    const cancelBtn = this.popoverEl.querySelector<HTMLButtonElement>('[data-action="cancel-highlight"]');

    saveBtn?.addEventListener('click', () => {
      void this.commitPendingHighlight();
    });

    cancelBtn?.addEventListener('click', () => {
      this.hidePopover();
      window.getSelection()?.removeAllRanges();
    });
  }

  private async commitPendingHighlight(): Promise<void> {
    if (!this.pendingAnchor || !this.docHash) return;
    const anchor = this.pendingAnchor;
    const noteText = this.noteInputEl.value.trim();

    const saved = await saveAnnotation({
      doc_hash: this.docHash,
      block_id: anchor.blockId,
      start_offset: anchor.startOffset,
      end_offset: anchor.endOffset,
      quote: anchor.quote,
      color: this.selectedColor,
      note: noteText.length > 0 ? noteText : null,
    });

    this.annotations.push(saved);
    this.applyHighlightToDom(saved);
    this.renderDrawer();
    this.hidePopover();
    window.getSelection()?.removeAllRanges();
  }

  private renderDrawer(): void {
    this.drawerListEl.innerHTML = '';

    if (this.annotations.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'drawer-empty';
      empty.textContent = 'Select any passage in the book to highlight or add a margin note.';
      this.drawerListEl.appendChild(empty);
      return;
    }

    for (const ann of this.annotations) {
      const card = document.createElement('div');
      card.className = 'note-card';
      card.dataset.color = ann.color;

      const quoteEl = document.createElement('div');
      quoteEl.className = 'note-card-quote';
      quoteEl.textContent = `“${ann.quote}”`;
      quoteEl.addEventListener('click', () => {
        this.onJumpToBlock(ann.block_id);
        if (window.innerWidth <= 900) {
          this.closeDrawer();
        }
      });
      card.appendChild(quoteEl);

      if (ann.note) {
        const noteEl = document.createElement('div');
        noteEl.className = 'note-card-text';
        noteEl.textContent = ann.note;
        card.appendChild(noteEl);
      }

      const actions = document.createElement('div');
      actions.className = 'note-card-actions';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'paper-btn';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => {
        void this.removeAnnotation(ann.id);
      });

      actions.appendChild(delBtn);
      card.appendChild(actions);
      this.drawerListEl.appendChild(card);
    }
  }

  private async removeAnnotation(id: string): Promise<void> {
    await deleteAnnotation(id);
    this.annotations = this.annotations.filter((a) => a.id !== id);
    this.hydrateAllHighlights();
    this.renderDrawer();
  }
}
