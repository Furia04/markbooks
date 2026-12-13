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
