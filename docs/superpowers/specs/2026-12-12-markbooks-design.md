# Markbooks — Design Specification

**Date:** 2026-12-12  
**Status:** Draft (Pending User Review)  
**Target Platforms:** Windows, Linux, Android  
**Stack:** Tauri v2 (Rust Core + Lightweight Vite / TypeScript / Vanilla CSS Frontend)

---

## 1. Overview & Purpose

**Markbooks** is a lightweight, distraction-free, book-oriented reader for **Portable Markdown (`.pmd`)** and standard **Markdown (`.md`)** documents.

Traditional PDFs lock text into rigid pages that are painful to read across different screen sizes. Markbooks treats `.pmd` and `.md` files like real digital books: reflowable editorial typography, tactile paper-notebook aesthetics, adaptive layouts for desktop and mobile, persistent reading progress, and built-in highlights and annotations—all backed by a fast, minimal Rust core.

---

## 2. Scope

### Included in v1
- **Single-window direct reader:** Open `.pmd` or `.md` files via native file picker (or drag-and-drop on desktop). No bookshelf/library UI or cover gallery in v1.
- **Automatic reading progress:** Reopening any file resumes cleanly at the last read position, even after resizing the window or changing font size.
- **Book-oriented typography:**
  - Single embedded high-legibility book typeface (**Literata** variable font, OFL), plus a clean monospace fallback strictly for Markdown code blocks.
  - Justified text (`text-align: justify`) with automatic hyphenation (`hyphens: auto`).
  - Responsive margins that adapt to viewport width to keep comfortable reading proportions.
  - User controls for font size and line height with instant reflow.
- **Adaptive reading layouts:**
  - **Windows & Linux (Desktop):** Defaults to a **two-page spread** (50% / 50% open-book layout) with keyboard and click navigation, plus a one-click toggle to **continuous scroll**.
  - **Android (Mobile):** Defaults to **continuous scroll** optimized for touch and vertical screens.
- **5 Visual Modes / Themes:**
  1. **Sepia Notebook** *(default)* — warm cream paper, subtle paper grain, dark sepia ink, tactile paper-style buttons.
  2. **Light** — soft off-white paper with crisp high-contrast ink.
  3. **Dark** — warm charcoal background with soft ivory text.
  4. **No Blue Light (Amber Night)** — deep warm amber palette eliminating blue-spectrum tones for night reading.
  5. **Fullscreen B&W (E-Ink)** — enters fullscreen, hides chrome, and renders pure high-contrast black-on-white without shadows or color accents.
- **Table of Contents (TOC):** Auto-generated collapsible chapter index derived from Markdown headings (`h1`–`h4`), jumping directly to the corresponding section in both spread and scroll modes.
- **Highlights & Annotations:** Select text to highlight (3 soft ink tones) and optionally attach a margin note; persisted locally across sessions, with a collapsible notes drawer.

### Deferred (Post-v1)
- Bookshelf / library view with covers and collections.
- Multi-window or tabbed reading.
- Document editing / `.pmd` authoring.
- Cloud synchronization across devices.

---

## 3. Architecture & Module Boundaries

Markbooks splits strictly into a **Rust Core** (parsing, sanitization, file I/O, local persistence) and a **thin WebView UI** (book rendering, pagination, themes, selection overlay).

```
┌──────────────────────────────────────────────────────────┐
│                 Frontend (Vite + TS + CSS)               │
│  renderer.ts │ paginator.ts │ toc.ts │ annotations.ts    │
│  themes.ts   │ chrome.ts                                 │
└───────────────────────────┬──────────────────────────────┘
                            │ Tauri IPC (invoke)
┌───────────────────────────▼──────────────────────────────┐
│                  Rust Core (src-tauri)                   │
│  commands.rs ─► pmd/parser.rs (pulldown-cmark + ammonia) │
│              ─► storage/db.rs (SQLite via rusqlite)      │
└──────────────────────────────────────────────────────────┘
```

### 3.1 Rust Core (`src-tauri/src/`)

#### `pmd/parser.rs`
- **Responsibility:** Read UTF-8 `.pmd` and `.md` files and produce a structured `ParsedDocument`.
- **`.pmd` Handling:**
  - Parses frontmatter/metadata (title, author, language) when present.
  - Separates Markdown body, embedded safe style rules (`.pmd` CSS subset), Base64-embedded assets (images), and isolated comment blocks.
  - Falls back cleanly to standard Markdown if a file is `.md` or has partial/malformed `.pmd` sections.
- **HTML & TOC Generation:**
  - Converts Markdown to HTML with `pulldown-cmark` (tables, footnotes, strikethrough, task lists enabled).
  - Assigns deterministic block IDs (`data-block-id="b-0"`, `b-1`, …) to top-level structural elements (paragraphs, headings, blockquotes, lists, tables, code blocks) so reading progress and annotations remain anchored independently of screen size or font scaling.
  - Extracts `Vec<TocEntry>` (`id`, `level`, `title`) from heading blocks.
  - Sanitizes output HTML with `ammonia` (allowing safe semantic tags, `data-block-id`, and `data:image/` URIs; stripping scripts and unsafe attributes).

#### `storage/db.rs`
- **Responsibility:** Persist reading state, annotations, and user preferences in a single local SQLite database (`markbooks.db`) inside Tauri's app data directory using `rusqlite` (`bundled` feature for zero external dependency friction across Windows, Linux, and Android).
- **Schema:**
  - `documents`: `doc_hash TEXT PRIMARY KEY`, `title TEXT NOT NULL`, `last_path TEXT`, `last_opened_at INTEGER NOT NULL`
  - `progress`: `doc_hash TEXT PRIMARY KEY`, `block_id TEXT NOT NULL`, `scroll_ratio REAL NOT NULL`, `updated_at INTEGER NOT NULL`
  - `annotations`: `id TEXT PRIMARY KEY`, `doc_hash TEXT NOT NULL`, `block_id TEXT NOT NULL`, `start_offset INTEGER NOT NULL`, `end_offset INTEGER NOT NULL`, `quote TEXT NOT NULL`, `color TEXT NOT NULL`, `note TEXT`, `created_at INTEGER NOT NULL`, `updated_at INTEGER NOT NULL`
  - `preferences`: `key TEXT PRIMARY KEY`, `value TEXT NOT NULL` (stores `theme`, `font_size_px`, `line_height`, `desktop_reading_mode`)
- **Document Identity:** `doc_hash` is computed as SHA-256 of the raw file bytes so moving or renaming a file preserves its progress and annotations.

#### `commands.rs`
Minimal, explicit Tauri command surface:
- `open_document(path: String) -> Result<DocumentPayload, String>`: reads a local file path (Windows/Linux), parses via `pmd/parser`, loads saved `progress` and `annotations`, updates `documents.last_opened_at`, and returns `DocumentPayload`.
- `open_document_content(content: String, name: String) -> Result<DocumentPayload, String>`: accepts UTF-8 text directly (used for Android `content://` URIs read through Tauri's fs plugin and desktop drag-and-drop), running the exact same parse + progress/annotation lookup pipeline.
- `get_last_document() -> Result<Option<String>, String>`: returns `last_path` of the most recently opened document for optional quick-resume on startup.
- `save_progress(doc_hash: String, block_id: String, scroll_ratio: f64) -> Result<(), String>`
- `save_annotation(input: AnnotationInput) -> Result<Annotation, String>`
- `delete_annotation(id: String) -> Result<(), String>`
- `get_preferences() -> Result<ReaderPreferences, String>`
- `save_preferences(prefs: ReaderPreferences) -> Result<(), String>`

### 3.2 Frontend (`src/`)

Built with Vite + TypeScript + vanilla CSS (no React/Vue/heavy UI kits) to keep bundle size tiny and startup instant.

- **`reader/renderer.ts`**: Renders `DocumentPayload.html`, applies sanitized `.pmd` style overrides (constrained so user theme/font-size controls always remain respected), and re-hydrates saved highlights onto matching `data-block-id` elements.
- **`reader/paginator.ts`**:
  - **Two-Page Spread Mode (Desktop):** Uses CSS Multi-Column layout (`column-count: 2` per viewport spread inside a horizontal overflow container) with exact page-width snapping, subtle central spine shadow, left/right arrow & Space navigation, and click zones on page edges.
  - **Continuous Scroll Mode (Android default, Desktop toggleable):** Vertical scroll with centered responsive book measure.
  - **Progress Sync:** Tracks the top-most visible `data-block-id` plus fractional ratio via `IntersectionObserver` / spread offset. Debounces `save_progress` calls (500ms) and restores the exact block smoothly when toggling between spread and scroll or changing font size.
- **`reader/toc.ts`**: Renders the collapsible chapter index panel styled as a notebook tab drawer. Clicking an entry scrolls or snaps to the target heading's `data-block-id` and highlights the active chapter.
- **`reader/annotations.ts`**:
  - Listens to text selection within the reader canvas and displays a compact paper-styled popover with 3 soft highlight colors (`amber`, `sage`, `rose`) and an inline note input.
  - Provides a collapsible notes panel listing all highlights/notes for the current document with click-to-jump and delete actions.
- **`reader/themes.ts`**: Manages the 5 theme classes on `document.documentElement`, persists preferences to Rust, and invokes Tauri's window fullscreen API when toggling **Fullscreen B&W (E-Ink)** mode.
- **`reader/chrome.ts`**: Minimal auto-hiding top toolbar (Open file, TOC toggle, Notes toggle, Reading mode toggle on desktop, Typography popover, Theme selector, Fullscreen B&W button) and subtle bottom progress bar (percentage / current spread).

---

## 4. Visual Design System ("Cuaderno de Papel")

- **Typography:**
  - Bundled `Literata` variable WOFF2 (`src/assets/fonts/Literata-Variable.woff2`) used across all reading text and headings.
  - `text-align: justify`, `hyphens: auto`, `text-rendering: optimizeLegibility`.
  - Font size adjustable from `15px` to `28px` (default `19px`); line height from `1.45` to `2.0` (default `1.7`).
  - Responsive horizontal margins using `clamp(1.25rem, 6vw, 5rem)` so lines stay comfortably within 58–72 characters.
- **Tactile Paper Buttons & Surface:**
  - Subtle procedural SVG noise overlay (opacity ~3%) for organic paper grain in Sepia and Light themes—zero heavy raster textures.
  - Buttons styled as cut-paper tabs: warm paper fill, `1px` muted ink border, crisp bottom edge shadow (`0 2px 0`), and subtle downward press transition (`translateY(1px)`).
  - In two-page spread mode, a soft vertical center gradient (`rgba(60, 42, 20, 0.08)`) evokes the binding crease of an open notebook.

### Theme Palette Tokens

| Theme | Background | Surface (Buttons/Panels) | Primary Ink | Muted Ink | Accent / Border |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Sepia Notebook** *(default)* | `#F4ECD8` | `#EBE0C6` | `#3B2F23` | `#7A6855` | `#C7B596` |
| **Light** | `#FAF9F5` | `#F0EEE6` | `#1F1E1C` | `#6B6860` | `#D8D4C8` |
| **Dark** | `#1E1D1B` | `#282623` | `#E6E0D4` | `#9C9486` | `#3E3A34` |
| **No Blue Light (Amber)** | `#1A1208` | `#261A0C` | `#E8B878` | `#A67D4B` | `#4A3318` |
| **Fullscreen B&W (E-Ink)** | `#FFFFFF` | `#FFFFFF` | `#000000` | `#333333` | `#000000` (no shadows/grain) |

---

## 5. Cross-Platform Behavior (Windows, Linux, Android)

- **Windows & Linux:**
  - Native file dialog (`@tauri-apps/plugin-dialog`) filtering `.pmd` and `.md` files, plus drag-and-drop onto the window.
  - Defaults to `spread` (two-page 50/50); toolbar button switches instantly to `scroll`.
  - Keyboard shortcuts: `←` / `→` or `Space` (turn spread), `Ctrl+O` (open), `T` (TOC), `N` (notes), `B` or `F11` (Fullscreen B&W E-Ink), `Esc` (exit fullscreen / close drawers).
- **Android:**
  - Uses Tauri v2 mobile build (`cargo tauri android`) with safe-area padding (`env(safe-area-inset-*)`).
  - Defaults to `scroll` mode; top toolbar toggles on tap in the top zone.
  - File selection reads Android content URIs through Tauri's fs/dialog plugin bridge so the Rust parser receives the UTF-8 content cleanly.

---

## 6. Error Handling & Edge Cases

- **Malformed `.pmd` files:** If frontmatter, embedded styles, or comment blocks fail to parse, log a warning and fall back to rendering the raw Markdown body so the user can always read their document.
- **File moved or deleted on resume:** If the last opened path no longer exists, display a clean paper-styled welcome screen with an "Open Book" button instead of an error crash.
- **Highlight anchoring drift:** Highlights anchor by `(block_id, start_offset, end_offset)`. If the file was edited externally and offsets no longer match `quote`, search for `quote` within `block_id` as a fallback; if still unmatched, keep the note visible in the Notes drawer without corrupting the DOM.
- **Large documents:** Debounce progress writes (500ms) and avoid full DOM re-renders on theme/font-size changes (pure CSS custom property updates).

---

## 7. Testing & Verification Strategy

- **Rust Unit Tests (`cargo test`):**
  - `.pmd` parser tests: frontmatter extraction, Base64 asset preservation, TOC extraction, XSS sanitization, `.md` fallback.
  - SQLite storage tests (using in-memory DB): document hashing, progress upsert/restore, annotation CRUD, preferences round-trip.
- **Frontend Unit Tests (`vitest`):**
  - Highlight offset anchoring and quote fallback logic.
  - Spread page count and snap-index calculation on resize/font change.
- **Integration & Visual Verification:**
  - Run `cargo tauri dev` on Windows with bundled sample `.pmd` and `.md` book chapters.
  - Verify all 5 themes (including Fullscreen B&W), two-page spread vs. continuous scroll toggle, TOC navigation, highlight + note persistence across app restarts, and responsive mobile viewport simulation.
