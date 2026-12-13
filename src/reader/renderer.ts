import type { DocumentPayload } from '../types';

const CUSTOM_STYLE_ID = 'pmd-custom-style';

export function applyTypography(fontSizePx: number, lineHeight: number): void {
  const clampedSize = Math.min(28, Math.max(15, fontSizePx));
  const clampedLineHeight = Math.min(2.0, Math.max(1.45, lineHeight));
  const root = document.documentElement.style;
  root.setProperty('--reader-font-size', `${clampedSize}px`);
  root.setProperty('--reader-line-height', `${clampedLineHeight.toFixed(2)}`);
}

export function renderDocument(
  container: HTMLElement,
  doc: DocumentPayload
): void {
  container.innerHTML = '';

  if (doc.language) {
    container.setAttribute('lang', doc.language);
  } else {
    container.setAttribute('lang', 'en');
  }

  // Optional frontmatter header if title or author is present and not already duplicated
  if (doc.title || doc.author) {
    const header = document.createElement('header');
    header.className = 'book-frontmatter';

    if (doc.title) {
      const titleEl = document.createElement('div');
      titleEl.className = 'book-frontmatter-title';
      titleEl.textContent = doc.title;
      header.appendChild(titleEl);
    }

    if (doc.author) {
      const authorEl = document.createElement('p');
      authorEl.className = 'book-frontmatter-author';
      authorEl.textContent = doc.author;
      header.appendChild(authorEl);
    }

    container.appendChild(header);
  }

  const bodyWrapper = document.createElement('div');
  bodyWrapper.className = 'book-body';
  bodyWrapper.innerHTML = doc.html;
  container.appendChild(bodyWrapper);

  applyCustomCss(doc.custom_css);
}

function applyCustomCss(customCss: string | null): void {
  let styleEl = document.getElementById(CUSTOM_STYLE_ID) as HTMLStyleElement | null;
  if (!customCss || !customCss.trim()) {
    styleEl?.remove();
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CUSTOM_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  // Scope rules inside .reader-content to protect app chrome & theme tokens
  styleEl.textContent = `.reader-content { ${customCss} }`;
}
