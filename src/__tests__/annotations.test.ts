import { describe, expect, it } from 'vitest';
import {
  computeSelectionAnchor,
  findTextOffsetsInBlock,
  wrapTextRangeWithMark,
} from '../reader/annotations';

describe('annotation anchoring and quote fallback', () => {
  it('matches exact offsets when document is unchanged', () => {
    const p = document.createElement('p');
    p.textContent = 'To read well is to inhabit another mind without hurry.';

    const res = findTextOffsetsInBlock(p, 'inhabit another mind', 19, 39);
    expect(res).toEqual({ start: 19, end: 39 });
  });

  it('falls back to quote search when offsets drift after external edit', () => {
    const p = document.createElement('p');
    p.textContent = 'Indeed, to read well is to inhabit another mind without hurry.';

    // Old offsets (19, 39) no longer match due to inserted prefix "Indeed, "
    const res = findTextOffsetsInBlock(p, 'inhabit another mind', 19, 39);
    expect(res).toEqual({ start: 27, end: 47 });
  });

  it('picks the occurrence closest to preferredStart when quote repeats', () => {
    const p = document.createElement('p');
    p.textContent = 'word one, then word two, and finally word three.';

    const res = findTextOffsetsInBlock(p, 'word', 35, 39);
    expect(res).toEqual({ start: 37, end: 41 });
  });

  it('returns null without throwing when quote is missing', () => {
    const p = document.createElement('p');
    p.textContent = 'Completely rewritten paragraph.';

    const res = findTextOffsetsInBlock(p, 'inhabit another mind', 19, 39);
    expect(res).toBeNull();
  });

  it('wraps text ranges across inline formatting nodes cleanly', () => {
    const p = document.createElement('p');
    p.dataset.blockId = 'b-3';
    p.innerHTML = 'Hello <em>quiet</em> world of books.';

    const marks = wrapTextRangeWithMark(p, 6, 17, 'ann-1', 'sage');
    expect(marks.length).toBe(2);
    expect(marks.map((m) => m.textContent).join('')).toBe('quiet world');
    expect(marks[0].dataset.annotationId).toBe('ann-1');
    expect(marks[0].dataset.color).toBe('sage');
    expect(p.textContent).toBe('Hello quiet world of books.');
  });

  it('computes selection anchor relative to nearest data-block-id', () => {
    const root = document.createElement('div');
    const p = document.createElement('p');
    p.dataset.blockId = 'b-7';
    p.textContent = 'The margin note remembers.';
    root.appendChild(p);

    const range = document.createRange();
    range.setStart(p.firstChild!, 4);
    range.setEnd(p.firstChild!, 15);

    const anchor = computeSelectionAnchor(root, range);
    expect(anchor).toEqual({
      blockId: 'b-7',
      startOffset: 4,
      endOffset: 15,
      quote: 'margin note',
    });
  });
});
