# Azaadee

[![CI](https://github.com/sidchi/azaadee/actions/workflows/ci.yml/badge.svg)](https://github.com/sidchi/azaadee/actions/workflows/ci.yml)

A free, ad-free document reader for readers in India that works offline, starting with PDF. Built with Tauri 2, for
desktop first and Android soon after. Your documents stay on your device.

> **Status:** early. It opens a PDF from the file dialog or by drag and drop and shows it a page at a time;
> continuous scrolling and zoom are next. See [ROADMAP.md](ROADMAP.md).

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
- Arrow keys and Page Up/Down turn pages; type a number to jump.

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
