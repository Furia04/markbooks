import type { TocEntry } from '../types';

export class TocController {
  private drawerEl: HTMLElement;
  private listEl: HTMLElement;
  private entries: TocEntry[] = [];
  private onSelect: (blockId: string) => void;

  constructor(drawerEl: HTMLElement, onSelect: (blockId: string) => void) {
    this.drawerEl = drawerEl;
    this.onSelect = onSelect;
    const body = drawerEl.querySelector<HTMLElement>('.mb-drawer-body');
    this.listEl = body ?? drawerEl;
  }

  public setEntries(entries: TocEntry[]): void {
    this.entries = entries;
    this.render();
  }

  public setActiveBlock(blockId: string): void {
    // Highlight the nearest preceding heading in the TOC
    const buttons = this.listEl.querySelectorAll<HTMLButtonElement>('.toc-link');
    const targetNum = parseBlockNum(blockId);
    let activeEntryId: string | null = null;

    for (const entry of this.entries) {
      const entryNum = parseBlockNum(entry.id);
      if (entryNum <= targetNum) {
        activeEntryId = entry.id;
      } else {
        break;
      }
    }

    buttons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.blockId === activeEntryId);
    });
  }

  public open(): void {
    this.drawerEl.classList.add('is-open');
  }

  public close(): void {
    this.drawerEl.classList.remove('is-open');
  }

  public toggle(): boolean {
    const isOpen = this.drawerEl.classList.toggle('is-open');
    return isOpen;
  }

  public isOpen(): boolean {
    return this.drawerEl.classList.contains('is-open');
  }

  private render(): void {
    this.listEl.innerHTML = '';

    if (this.entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'drawer-empty';
      empty.textContent = 'No chapters or headings found in this document.';
      this.listEl.appendChild(empty);
      return;
    }

    const ul = document.createElement('ul');
    ul.className = 'toc-list';

    for (const entry of this.entries) {
      const li = document.createElement('li');
      li.className = 'toc-item';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `toc-link toc-level-${Math.min(4, Math.max(1, entry.level))}`;
      btn.dataset.blockId = entry.id;
      btn.textContent = entry.title;
      btn.addEventListener('click', () => {
        this.onSelect(entry.id);
        if (window.innerWidth <= 900) {
          this.close();
        }
      });

      li.appendChild(btn);
      ul.appendChild(li);
    }

    this.listEl.appendChild(ul);
  }
}

function parseBlockNum(blockId: string): number {
  const match = /^b-(\d+)$/.exec(blockId);
  return match ? parseInt(match[1], 10) : 0;
}
