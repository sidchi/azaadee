# Roadmap — azaadee
A free, ad-free document reader for the Indian market that works offline, starting with PDF (Tauri 2, desktop first, Android soon after). Documents never leave the device; no accounts, ads or telemetry. Test documents are synthetic. Each item is one PR. The daily pipeline takes the first unchecked item.
- [x] 1. Scaffold: Tauri 2 + React + TypeScript + Vite, locked-down CSP and permissions, ESLint/Prettier, Vitest, cargo fmt/clippy/test, GitHub Actions CI, README
- [x] 2. Open a PDF: native file dialog and drag-and-drop, validation in Rust (file signature, size limit), rendering with a bundled PDF.js worker, page navigation, clear errors for corrupt and password-protected files
- [ ] 3. Reading experience: virtualized continuous scroll, zoom and fit modes, thumbnails, keyboard shortcuts, a documented performance budget for large files
- [ ] 4. Library: recent documents and resume at last page, stored locally in SQLite with migrations, remove and clear history
- [ ] 5. Search and text: in-document search with highlighted matches, text selection and copy, outline navigation
- [ ] 6. Indian languages: UI in English and Hindi with an extensible message catalog, bundled Noto fonts, search that handles Indic Unicode normalization
- [ ] 7. Bookmarks and highlights: stored beside the library without modifying the original file, export and import
- [ ] 8. Android: Tauri mobile build, "Open with" file intents, touch gestures, APK size budget checked in CI
- [ ] 9. Accessibility and low-end devices: dark and sepia modes, read-aloud with system text-to-speech, memory limits for large documents
- [ ] 10. Release: installers and APK built by GitHub Actions, privacy statement, screenshots, v1.0
