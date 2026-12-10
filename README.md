# Azaadee

[![CI](https://github.com/sidchi/azaadee/actions/workflows/ci.yml/badge.svg)](https://github.com/sidchi/azaadee/actions/workflows/ci.yml)

A free, ad-free document reader for readers in India that works offline, starting with PDF. Built with Tauri 2, for
desktop first and Android soon after. Your documents stay on your device.

> **Status:** application scaffold. It starts and shows a home screen; opening documents is next. See
> [ROADMAP.md](ROADMAP.md).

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
| Content Security Policy | `src-tauri/tauri.conf.json` | Scripts, styles and images only from the app itself; connections only to the native side. |
| Capabilities | `src-tauri/capabilities/default.json` | The window may call exactly the commands listed. A new command is denied until it is added. |
| `unsafe_code = "forbid"` | `src-tauri/Cargo.toml` | No `unsafe` Rust in the app. |

## Develop

Requires Node 22.12 or newer, Rust (the version in `rust-toolchain.toml` is installed by rustup) and the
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
