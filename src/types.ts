export type ThemeId = 'sepia' | 'light' | 'dark' | 'no-blue' | 'eink-bw';
export type ReadingMode = 'spread' | 'scroll';
export type HighlightColor = 'amber' | 'sage' | 'rose';

export interface TocEntry {
  id: string;
  level: number;
  title: string;
}

export interface ProgressRecord {
  block_id: string;
  scroll_ratio: number;
}

export interface Annotation {
  id: string;
  doc_hash: string;
  block_id: string;
  start_offset: number;
  end_offset: number;
  quote: string;
  color: HighlightColor;
  note: string | null;
  created_at: number;
  updated_at: number;
}

export interface AnnotationInput {
  id?: string | null;
  doc_hash: string;
  block_id: string;
  start_offset: number;
  end_offset: number;
  quote: string;
  color: HighlightColor;
  note: string | null;
}

export interface DocumentPayload {
  doc_hash: string;
  title: string;
  author: string | null;
  language: string | null;
  html: string;
  custom_css: string | null;
  toc: TocEntry[];
  progress: ProgressRecord | null;
  annotations: Annotation[];
}

export interface ReaderPreferences {
  theme: ThemeId;
  font_size_px: number;
  line_height: number;
  desktop_reading_mode: ReadingMode;
}

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  theme: 'sepia',
  font_size_px: 19,
  line_height: 1.7,
  desktop_reading_mode: 'spread',
};
