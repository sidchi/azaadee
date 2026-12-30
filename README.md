# Azaadee

[![CI](https://github.com/sidchi/azaadee/actions/workflows/ci.yml/badge.svg)](https://github.com/sidchi/azaadee/actions/workflows/ci.yml)

A free, ad-free document reader for readers in India that works offline, starting with PDF. Built with Tauri 2, for
desktop first and Android soon after. Your documents stay on your device.

> **Status:** early. It opens a PDF from the file dialog or by drag and drop, shows it as one continuous
> scroll with zoom, thumbnails and an outline, finds text, lets you select and copy it, keeps your bookmarks
> and highlights, and reopens recent documents where you left off. The interface is available in English and Hindi, and search understands
> Hindi spelling variants. See [ROADMAP.md](ROADMAP.md).

## Principles

- **Offline.** Reading never needs a network, and nothing is loaded from one.
- **Private.** No accounts, ads, analytics or telemetry. Documents are not uploaded anywhere.
- **Light.** A small download that runs on modest hardware, which is why it uses the system web view rather than
  shipping a browser engine.

## How it is put together

```
 web view (React + TypeScript, src/)           native side (Rust, src-tauri/)
 ───────────────────────────────────           ──────────────────────────────
 what the reader sees          ── invoke ──►   commands, file access, validation
 no network, no file system    ◄── result ──   only commands listed in capabilities/
```

The web view is treated as untrusted, because it will soon render documents from anywhere:

| Control | Where | Effect |
|---------|-------|--------|
| Content Security Policy | `src-tauri/tauri.conf.json` | Scripts, styles and images only from the app itself; connections only to the app and its native side. No `eval`, no WebAssembly. |
| Capabilities | `src-tauri/capabilities/default.json` | The window may call exactly the commands listed, plus listening for events. A new command is denied until it is added. It cannot call the dialog plugin itself. |
| `unsafe_code = "forbid"` | `src-tauri/Cargo.toml` | No `unsafe` Rust in the app. |

## Opening a file

```
 dialog or drop ─► Rust: regular file? ≤ 200 MB? %PDF- header? ─► name + id ─► web view
                        bytes held until collected  ─── read_document(id) ──►  PDF.js worker ─► canvas
```

- **The page never names a file.** Paths come only from the native dialog or a drop, and both are handled in
  Rust, so a script that got into the web view could not read other files.
- **Validation is a first gate, not a parser.** Rust refuses what is obviously wrong without reading it all.
  Damaged and password-protected files are detected by PDF.js and explained to the reader.
- **Everything PDF.js needs is bundled:** the worker, substitute fonts, character maps and image decoders.
- **No WebAssembly.** The content security policy does not allow it, so JBIG2 and JPEG 2000 images (common
  in scans) are decoded by PDF.js's slower JavaScript decoders.

## Reading

The document is one continuous scroll. Only the pages near the window are drawn, so a 2,000-page file costs
about as much as a 20-page one; the limits, and what is and is not yet measured, are in
[docs/PERFORMANCE.md](docs/PERFORMANCE.md).

| Zoom | |
|------|--|
| **Automatic** (default) | Actual size, shrunk to fit if the window is narrower. |
| **Fit width**, **Fit page**, **Actual size** | From the zoom menu. |
| `+` / `-`, the buttons, or Ctrl + wheel (a trackpad pinch too) | Step between 25 % and 400 %. Your place in the document is kept. |

| Key | Action |
|-----|--------|
| ← / Page Up, → / Page Down | Previous / next page |
| Home / End | First / last page |
| ↑ / ↓ / Space | Scroll (the pages have focus when a document opens) |
| `+` or `=`, `-` | Zoom in, out (Ctrl or Cmd also works) |
| `0` | Actual size |
| `a`, `w`, `p` | Automatic, fit width, fit page |
| `t`, `o` | Show or hide thumbnails, the outline (in the same side panel) |
| `b`, `h`, `m` | Bookmark the page, highlight the selection, show the marks |
| Ctrl/Cmd + `F`, or `/` | Search |
| `Enter` / `Shift`+`Enter` in the search box | Next / previous match |
| `Esc` | Close search |

Type a number in the page box to jump to a page. Keys are ignored while a field or menu has focus.

## Search, selecting text and the outline

```
 type ─► 250 ms pause ─► for each page: PDF.js text ─► fold case and white space ─► matches + rectangles
                          └ read, matched and dropped; nothing is indexed or stored ┘
 selection: PDF.js text layer (invisible spans) over each drawn page, so the web view's own select and copy work
```

- **Search covers the whole document** a page at a time, so the first match appears at once and a long file
  never blocks the reader. Typing again abandons the search in progress. The count shows `+` after 5,000
  matches, where it stops.
- **Matching** ignores case, treats any run of white space (including the line breaks a PDF never stores) as
  one space, finds words that a PDF has split into pieces, and ignores soft hyphens. For Indic scripts it
  also treats the usual spelling variants as one: with or without a nukta (आज़ादी finds आजादी and the
  reverse), chandrabindu and anusvara (माँ, मां), joiners, and Devanagari, Bengali, Tamil and other digits
  as 0-9 (a search for 2026 finds २०२६). See [docs/LANGUAGES.md](docs/LANGUAGES.md).
- **Highlights** are drawn as rectangles over the page, placed from each text run's box. Inside a run, the
  position is proportional to the character count, which is close for most fonts but not exact for
  proportional ones; the selected match also scrolls into view when it is not already visible.
- **Selecting and copying text** works across the pages that are drawn. A page scrolled far out of the window
  loses its text layer (see [docs/PERFORMANCE.md](docs/PERFORMANCE.md)), and with it any selection on it.
- **The outline** lists the document's table of contents, nested, and jumps to the page each entry names.
  Entries that point outside the document (web links) are shown disabled: the reader never follows a link.
- **Scanned documents** have no text to search or select. Recognizing text in them is not planned for v1.

## Languages

The interface is in English or Hindi (हिन्दी). The first launch follows the system language; the language
switcher on the home screen overrides it and the choice is remembered on the device. Messages live in one
typed catalog per language (`src/i18n`), so a missing or mis-shaped translation fails type-checking. Noto
Sans Devanagari is bundled, so Hindi looks the same on every machine and nothing is fetched.
[docs/LANGUAGES.md](docs/LANGUAGES.md) explains how to add a language and what search normalizes.

## Recent documents

The home screen lists the last 100 documents you read and the page you were on in each.

```
 PDF.js opened it ─► remember_document(open id, pages) ─► Rust: upsert by path ─► { entry id, page to resume }
 scrolling pauses ─► save_position(entry id, page)
 click in Recent  ─► open_recent(entry id) ─► Rust: look up path, validate again ─► as for any other file
```

- **Still no paths in the web view.** It sees an entry id, a file name and two page numbers.
- **Only documents that opened are remembered.** A damaged or password-protected file never enters the list.
- **A replaced file starts again.** The saved page is used only if the file's size and page count are unchanged.
- **Clearing means clearing.** The database uses `secure_delete`, so removed file names are overwritten rather
  than left in free pages; a test reads the raw file to check. Your documents themselves are never touched.
- **History is optional.** It is one SQLite file (`library.sqlite3` in the app's data directory). If it cannot be
  opened, or was written by a newer version of the app, the reader works without it.
- **Schema changes are migrations** in `src-tauri/src/library.rs`, tracked with `PRAGMA user_version` and each
  applied in its own transaction.

## Bookmarks and highlights

```
 select text ─► boxes on screen ─► PDF units ─► create_highlight(fingerprint, …) ─► SQLite
                                                  the PDF itself is never written to
 Export… / Import… ─► Rust: native dialog ─► one JSON file, validated as a whole, merged
```

Marks follow a document's contents rather than its path, so they survive a rename or a copy to another
device, and clearing the reading history does not remove them. [docs/ANNOTATIONS.md](docs/ANNOTATIONS.md)
covers the trade-offs and the export format.

## Develop

Requires Node 22.13 or newer, Rust (the version in `rust-toolchain.toml` is installed by rustup) and the
[Tauri system dependencies](https://tauri.app/start/prerequisites/) for your platform.

```bash
npm install
npm run tauri dev      # run the app with hot reload
npm run dev            # just the UI, in a browser
npm run tauri build    # installers for the current platform
```

## Check

```bash
npm run check          # Prettier, ESLint, type check, Vitest
npm run build
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

CI runs the same on every pull request.
