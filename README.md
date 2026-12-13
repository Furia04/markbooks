# Markbooks

**Lightweight, book-oriented reader for Portable Markdown (`.pmd`) and Markdown (`.md`) — built with Rust and Tauri v2.**  
**Lector liviano estilo libro para Portable Markdown (`.pmd`) y Markdown (`.md`) — construido con Rust y Tauri v2.**

> **Disclaimer / Aviso de independencia**  
> **EN:** Markbooks is an **independent, community-built open-source project** created as a book-reading companion for `.pmd` (Portable Markdown) and `.md` files. There is **no affiliation, endorsement, or relationship** between the author of Markbooks and the creators/developers of the Portable Markdown specification.  
> **ES:** Markbooks es un **proyecto open-source independiente de la comunidad**, creado como lector estilo libro complementario para archivos `.pmd` (Portable Markdown) y `.md`. **No existe afiliación, aval ni relación alguna** entre el autor de Markbooks y los creadores/desarrolladores de la especificación Portable Markdown.

![Markbooks — Sepia Notebook two-page spread](docs/screenshots/sepia-spread.png)

| No Blue Light (Amber Night) | Fullscreen B&W (E-Ink) |
| :---: | :---: |
| ![Markbooks — No Blue Light theme](docs/screenshots/no-blue-light.png) | ![Markbooks — Fullscreen B&W E-Ink theme](docs/screenshots/eink-bw.png) |

---

## English

### Why Markbooks?
PDFs lock text into rigid pages that are awkward to read across different screens. Inspired by the **Portable Markdown (`.pmd`)** movement, Markbooks renders `.pmd` and `.md` files as reflowable digital books with tactile paper-notebook aesthetics, fast Rust parsing, and zero bloat—targeting **Windows, Linux, and Android**.

### Features (v1)
- **Portable Markdown (`.pmd`) & Markdown (`.md`) Parser in Rust:** Parses frontmatter, safe embedded styles, Base64 images, deterministic block IDs (`data-block-id`), and sanitizes HTML (`pulldown-cmark` + `ammonia`), with clean fallback to standard Markdown.
- **Book-First Typography:** Bundled offline **Literata** variable typeface, justified text with automatic hyphenation, responsive margins, and adjustable font size / line height.
- **Adaptive Reading Modes:**
  - **Desktop (Windows & Linux):** Two-page open-book spread (50/50 with subtle spine crease) + one-click toggle to continuous scroll.
  - **Android:** Smooth continuous vertical scroll.
- **5 Reading Themes:**
  1. **Sepia Notebook** *(default)* — warm cream paper, subtle grain, and tactile paper-style buttons.
  2. **Light** — soft off-white editorial paper.
  3. **Dark** — warm charcoal night mode.
  4. **No Blue Light** — deep warm amber palette for nighttime reading.
  5. **Fullscreen B&W (E-Ink)** — distraction-free fullscreen high-contrast black & white.
- **Table of Contents (TOC):** Auto-generated collapsible chapter index from Markdown headings (`h1`–`h4`).
- **Highlights, Annotations & Saved Progress:** Local SQLite persistence (`rusqlite` bundled) keyed by SHA-256 document hash so reading position, highlights (3 soft inks), and notes survive window resizes and font changes.

### Tech Stack
- **Core:** Rust, Tauri v2, `pulldown-cmark`, `ammonia`, `rusqlite` (bundled), `sha2`
- **Frontend:** Vite, TypeScript, Vanilla CSS, `@fontsource-variable/literata`

### Download
Pre-built Windows installers (~3.5 MB) are available on the [Releases page (v0.1.0)](https://github.com/Furia04/markbooks/releases/tag/v0.1.0):
- `Markbooks_0.1.0_x64-setup.exe` (3.50 MiB)
- `Markbooks_0.1.0_x64_en-US.msi` (5.13 MiB)

### Quick Start

```bash
# 1. Install frontend dependencies
npm install

# 2. Run in development mode (Windows / Linux)
npx tauri dev

# 3. Run tests
npm test
cd src-tauri && cargo test
```

Try opening `samples/demo.pmd` or `samples/demo.md` from inside the app.

### Roadmap (Portable Document Companion)
- [ ] **Self-contained Portable HTML Export:** Export any `.pmd`/`.md` (with optional highlights/notes, TOC, and themes) into a single offline `.html` book readable on any phone or browser without installing anything.
- [ ] **`.md` → `.pmd` Packager + SHA-256 Integrity Stamp:** Bundle local images as Base64 and embed a verifiable SHA-256 checksum seal.
- [ ] **Diagrams & Templates:** Optional Mermaid/SVG support and editorial templates (books, CVs, proposals, study notes).
- [ ] **Markbooks Studio:** Companion live-preview editor for authoring `.pmd` and portable HTML documents.

---

## Español

### ¿Por qué Markbooks?
Los PDFs fijan el texto en páginas rígidas incómodas de leer en pantallas chicas. Inspirado en la iniciativa de **Portable Markdown (`.pmd`)**, Markbooks renderiza archivos `.pmd` y `.md` como libros digitales fluidos con estética de cuaderno de papel, parser rápido en Rust y mínimo consumo — pensado para **Windows, Linux y Android**.

### Características (v1)
- **Parser `.pmd` y `.md` en Rust:** Lee frontmatter, estilos embebidos seguros, imágenes en Base64, asigna IDs determinísticos por bloque (`data-block-id`) y sanitiza HTML (`pulldown-cmark` + `ammonia`), con *fallback* limpio a Markdown estándar.
- **Tipografía de libro:** Fuente variable **Literata** embebida offline, texto justificado con guionado automático, márgenes adaptables al ancho de pantalla y control de tamaño/interlineado.
- **Modos de lectura adaptables:**
  - **Escritorio (Windows y Linux):** Doble página tipo libro abierto (mitad y mitad con lomo sutil) + cambio instantáneo a scroll continuo.
  - **Android:** Scroll continuo vertical adaptado a pantalla táctil.
- **5 Temas visuales:**
  1. **Cuaderno Sepia** *(por defecto)* — papel crema cálido, grano sutil y botones táctiles tipo papel.
  2. **Claro** — papel blanco suave de alto contraste.
  3. **Oscuro** — carbón cálido con texto marfil.
  4. **Sin luz azul** — paleta ámbar nocturna libre de tonos azules.
  5. **Pantalla completa Blanco y Negro (E-Ink)** — fullscreen sin distracciones en blanco y negro puro.
- **Índice desplegable (TOC):** Generado automáticamente desde los títulos del Markdown (`h1`–`h4`).
- **Subrayados, Anotaciones y Progreso guardado:** Base de datos SQLite local (`rusqlite` bundled) indexada por hash SHA-256 del documento para retomar siempre donde dejaste y conservar tus notas aunque cambies el tamaño de fuente.

### Descarga
Los instaladores compilados para Windows (~3.5 MB) están disponibles en [Releases (v0.1.0)](https://github.com/Furia04/markbooks/releases/tag/v0.1.0):
- `Markbooks_0.1.0_x64-setup.exe` (3.50 MiB)
- `Markbooks_0.1.0_x64_en-US.msi` (5.13 MiB)

### Cómo probarlo

```bash
# 1. Instalar dependencias del frontend
npm install

# 2. Abrir la app en modo desarrollo (Windows / Linux)
npx tauri dev

# 3. Ejecutar tests
npm test
cd src-tauri && cargo test
```

Podés probar abriendo `samples/demo.pmd` o `samples/demo.md` desde la app.

### Próximos pasos (Ecosistema Portable)
- [ ] **Exportar a Libro HTML Portable autocontenido:** Generar un único `.html` offline con índice, temas y notas para compartir y abrir en cualquier celular sin instalar lectores.
- [ ] **Empaquetador `.md` → `.pmd` con sello SHA-256:** Embeber imágenes locales en Base64 y mostrar sello de integridad del documento.
- [ ] **Gráficos y plantillas:** Soporte de diagramas (Mermaid/SVG) y plantillas para apuntes, CVs y propuestas comerciales.
- [ ] **Markbooks Studio:** Modo editor con vista previa en vivo para crear y exportar documentos portables.

---

## License / Licencia
MIT — see [LICENSE](LICENSE).
