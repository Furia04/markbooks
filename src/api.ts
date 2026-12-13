import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  Annotation,
  AnnotationInput,
  DocumentPayload,
  ReaderPreferences,
} from './types';
import { DEFAULT_PREFERENCES } from './types';

export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function openDocument(path: string): Promise<DocumentPayload> {
  return invoke<DocumentPayload>('open_document', { path });
}

export async function openDocumentContent(
  content: string,
  name: string
): Promise<DocumentPayload> {
  if (!isTauriEnvironment()) {
    return parseMarkdownWebPreview(content, name);
  }
  return invoke<DocumentPayload>('open_document_content', { content, name });
}

export async function getLastDocument(): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  return invoke<string | null>('get_last_document');
}

export async function saveProgress(
  docHash: string,
  blockId: string,
  scrollRatio: number
): Promise<void> {
  if (!isTauriEnvironment()) return;
  await invoke<void>('save_progress', { docHash, blockId, scrollRatio });
}

export async function saveAnnotation(
  input: AnnotationInput
): Promise<Annotation> {
  return invoke<Annotation>('save_annotation', { input });
}

export async function deleteAnnotation(id: string): Promise<void> {
  await invoke<void>('delete_annotation', { id });
}

export async function getPreferences(): Promise<ReaderPreferences> {
  if (!isTauriEnvironment()) return { ...DEFAULT_PREFERENCES };
  return invoke<ReaderPreferences>('get_preferences');
}

export async function savePreferences(prefs: ReaderPreferences): Promise<void> {
  if (!isTauriEnvironment()) return;
  await invoke<void>('save_preferences', { prefs });
}

export async function setWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    const win = getCurrentWindow();
    await win.setFullscreen(fullscreen);
  } catch {
    // Ignore on platforms where window fullscreen is unsupported (e.g. mobile)
  }
}

export async function pickAndReadDocument(): Promise<DocumentPayload | null> {
  if (!isTauriEnvironment()) {
    return pickWebDocumentFallback();
  }

  const selected = await openDialog({
    multiple: false,
    title: 'Open Markbook',
    filters: [
      {
        name: 'Markbooks & Markdown',
        extensions: ['pmd', 'md', 'markdown'],
      },
    ],
  });

  if (!selected) return null;
  const path = Array.isArray(selected) ? selected[0] : selected;
  if (!path) return null;

  // On Android content:// URIs or when direct fs read is needed, fall back to content IPC
  if (path.startsWith('content://')) {
    const content = await readTextFile(path);
    const name = path.split('/').pop() || 'document.pmd';
    return openDocumentContent(content, name);
  }

  try {
    return await openDocument(path);
  } catch {
    const content = await readTextFile(path);
    const name = path.split(/[\\/]/).pop() || 'document.pmd';
    return openDocumentContent(content, name);
  }
}

function pickWebDocumentFallback(): Promise<DocumentPayload | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pmd,.md,.markdown,text/markdown,text/plain';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const text = await file.text();
      try {
        const payload = await openDocumentContent(text, file.name);
        resolve(payload);
      } catch {
        resolve(null);
      }
    };
    input.click();
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInline(str: string): string {
  return escapeHtml(str)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function parseMarkdownWebPreview(content: string, name: string): DocumentPayload {
  let title = name.replace(/\.(pmd|md|markdown)$/i, '');
  let author: string | null = null;
  let language: string | null = 'en';
  let body = content.replace(/\r\n/g, '\n');

  const fmMatch = body.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const m = line.match(/^(\w+):\s*(.+)$/);
      if (!m) continue;
      if (m[1] === 'title') title = m[2].trim();
      if (m[1] === 'author') author = m[2].trim();
      if (m[1] === 'language' || m[1] === 'lang') language = m[2].trim();
    }
    body = body.slice(fmMatch[0].length);
  }

  const toc: { id: string; level: number; title: string }[] = [];
  const blocks: string[] = [];
  const lines = body.split('\n');
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const id = `b-${blockIdx++}`;
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      toc.push({ id, level, title: text });
      blocks.push(`<h${level} data-block-id="${id}">${formatInline(text)}</h${level}>`);
      i++;
      continue;
    }

    if (line.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(`<pre data-block-id="${id}"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].slice(2));
        i++;
      }
      blocks.push(`<blockquote data-block-id="${id}"><p>${formatInline(quoteLines.join(' '))}</p></blockquote>`);
      continue;
    }

    if (line.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith('- ')) {
        items.push(`<li>${formatInline(lines[i].slice(2))}</li>`);
        i++;
      }
      blocks.push(`<ul data-block-id="${id}">${items.join('')}</ul>`);
      continue;
    }

    if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].includes('---')) {
      const headerCells = line.split('|').slice(1, -1).map((c) => `<th>${formatInline(c.trim())}</th>`).join('');
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        const cells = lines[i].split('|').slice(1, -1).map((c) => `<td>${formatInline(c.trim())}</td>`).join('');
        rows.push(`<tr>${cells}</tr>`);
        i++;
      }
      blocks.push(`<table data-block-id="${id}"><thead><tr>${headerCells}</tr></thead><tbody>${rows.join('')}</tbody></table>`);
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|> |- |\|)/.test(lines[i])) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p data-block-id="${id}">${formatInline(paraLines.join(' '))}</p>`);
  }

  return {
    doc_hash: `web-preview-${name}`,
    title,
    author,
    language,
    html: blocks.join('\n'),
    custom_css: null,
    toc,
    progress: null,
    annotations: [],
  };
}
