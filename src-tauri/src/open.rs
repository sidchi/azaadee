//! How documents get from the user to the web view.
//!
//! The web view never names a file. A path comes only from the native file dialog or from a file the
//! user dropped on the window, both handled here, so a compromised page cannot read the disk.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use tauri::{DragDropEvent, Emitter, Manager, Runtime, State, WebviewWindow, Window, WindowEvent};
use tauri_plugin_dialog::DialogExt;

use crate::annotations;
use crate::document::{self, Document, MAX_DOCUMENT_BYTES, OpenError};
use crate::library::{Library, LibraryError, RecentDocument, Remembered};

/// Emitted with a [`DropOutcome`] when a dropped file has been handled.
const DROPPED_EVENT: &str = "document-dropped";
/// Emitted with a boolean while files are being dragged over the window.
const DRAG_EVENT: &str = "document-drag";

/// What the UI is told about an opened document. Mirrors `DocumentInfo` in `src/documents.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentInfo {
    pub id: u64,
    pub name: String,
    pub size_bytes: u64,
    /// Identifies the contents, for bookmarks and highlights.
    pub fingerprint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum DropOutcome {
    Opened { document: DocumentInfo },
    Failed { error: OpenError },
}

#[derive(Default)]
struct Pending {
    last_id: u64,
    document: Option<(u64, Vec<u8>)>,
    origin: Option<(u64, Origin)>,
}

/// Where an opened document came from. Kept after its bytes are collected, so that it can be added to
/// the reading history once the renderer has shown that it really is a PDF.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Origin {
    path: PathBuf,
    name: String,
    size_bytes: u64,
}

/// Holds the latest validated document until the web view collects it. Only one is kept, and collecting
/// it moves it out, so the app does not retain a second copy of a large file. Its path is kept until the
/// next document is opened.
#[derive(Default)]
pub struct DocumentStore(Mutex<Pending>);

impl DocumentStore {
    fn put(&self, document: Document, path: &Path) -> DocumentInfo {
        // Hashed before taking the lock: a large file takes a noticeable moment.
        let fingerprint = annotations::fingerprint(&document.bytes);
        let mut pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        pending.last_id += 1;
        let info = DocumentInfo {
            id: pending.last_id,
            name: document.name,
            size_bytes: document.bytes.len() as u64,
            fingerprint,
        };
        pending.document = Some((info.id, document.bytes));
        let origin = Origin {
            path: path.to_path_buf(),
            name: info.name.clone(),
            size_bytes: info.size_bytes,
        };
        pending.origin = Some((info.id, origin));
        info
    }

    fn origin_of(&self, id: u64) -> Option<Origin> {
        let pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (origin_id, origin) = pending.origin.as_ref()?;
        (*origin_id == id).then(|| origin.clone())
    }

    fn take(&self, id: u64) -> Option<Vec<u8>> {
        let mut pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        pending
            .document
            .take_if(|(pending_id, _)| *pending_id == id)
            .map(|(_, bytes)| bytes)
    }
}

fn open(store: &DocumentStore, path: &Path) -> Result<DocumentInfo, OpenError> {
    document::load(path, MAX_DOCUMENT_BYTES).map(|document| store.put(document, path))
}

fn open_from_history(
    library: &Library,
    store: &DocumentStore,
    id: i64,
) -> Result<DocumentInfo, OpenError> {
    let path = library
        .path_of(id)
        .map_err(|error| {
            eprintln!("Could not look up a recent document: {error}");
            OpenError::Unreadable
        })?
        .ok_or(OpenError::Unreadable)?;
    // Validated like any other file: it may have changed completely since it was last opened.
    open(store, &path)
}

fn remember(
    library: &Library,
    store: &DocumentStore,
    id: u64,
    page_count: u32,
) -> Result<Option<Remembered>, LibraryError> {
    let Some(origin) = store.origin_of(id) else {
        return Ok(None);
    };
    library.remember(&origin.path, &origin.name, origin.size_bytes, page_count)
}

/// Shows the file dialog. `None` means the user cancelled.
#[tauri::command]
pub async fn pick_document<R: Runtime>(
    window: WebviewWindow<R>,
) -> Result<Option<DocumentInfo>, OpenError> {
    // The dialog and the read both block, which must not happen on the UI thread or an async worker.
    tauri::async_runtime::spawn_blocking(move || {
        let Some(choice) = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("PDF documents", &["pdf"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = choice.into_path().map_err(|_| OpenError::Unreadable)?;
        open(&window.state::<DocumentStore>(), &path).map(Some)
    })
    .await
    .map_err(|_| OpenError::Unreadable)?
}

/// Hands over the contents of an opened document as raw bytes, which reach the page as an `ArrayBuffer`
/// without being encoded as JSON.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn read_document(
    store: State<'_, DocumentStore>,
    id: u64,
) -> Result<tauri::ipc::Response, OpenError> {
    store
        .take(id)
        .map(tauri::ipc::Response::new)
        .ok_or(OpenError::Superseded)
}

/// Opens a document from the reading history. The page names a history entry, never a path.
#[tauri::command]
pub async fn open_recent<R: Runtime>(
    window: WebviewWindow<R>,
    id: i64,
) -> Result<DocumentInfo, OpenError> {
    tauri::async_runtime::spawn_blocking(move || {
        open_from_history(
            &window.state::<Library>(),
            &window.state::<DocumentStore>(),
            id,
        )
    })
    .await
    .map_err(|_| OpenError::Unreadable)?
}

// The history commands below are not `async`: each is one small SQLite statement, and running them in
// the order they arrive means that an older page number can never overwrite a newer one.

/// Errors are logged here and reach the page only as a failed call: it has no use for their details.
fn logged<T>(result: Result<T, LibraryError>) -> Result<T, ()> {
    result.map_err(|error| eprintln!("Reading history: {error}"))
}

/// Adds a document that the renderer has opened to the history, and says which page to start on.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn remember_document(
    library: State<'_, Library>,
    store: State<'_, DocumentStore>,
    id: u64,
    page_count: u32,
) -> Result<Option<Remembered>, ()> {
    logged(remember(&library, &store, id, page_count))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn recent_documents(library: State<'_, Library>) -> Result<Vec<RecentDocument>, ()> {
    logged(library.list())
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn save_position(library: State<'_, Library>, id: i64, page: u32) -> Result<(), ()> {
    logged(library.save_page(id, page))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn remove_recent(library: State<'_, Library>, id: i64) -> Result<(), ()> {
    logged(library.remove(id))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned state"
)]
pub fn clear_history(library: State<'_, Library>) -> Result<(), ()> {
    logged(library.clear())
}

/// Turns files dropped on the window into opened documents.
pub fn handle_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    let WindowEvent::DragDrop(event) = event else {
        return;
    };
    match event {
        DragDropEvent::Enter { .. } => notify(window, DRAG_EVENT, true),
        DragDropEvent::Leave => notify(window, DRAG_EVENT, false),
        DragDropEvent::Drop { paths, .. } => {
            notify(window, DRAG_EVENT, false);
            // The reader shows one document at a time, so the first file wins.
            if let Some(path) = paths.first() {
                open_dropped(window.clone(), path.clone());
            }
        }
        _ => {}
    }
}

fn open_dropped<R: Runtime>(window: Window<R>, path: PathBuf) {
    tauri::async_runtime::spawn_blocking(move || {
        let outcome = match open(&window.state::<DocumentStore>(), &path) {
            Ok(document) => DropOutcome::Opened { document },
            Err(error) => DropOutcome::Failed { error },
        };
        notify(&window, DROPPED_EVENT, outcome);
    });
}

fn notify<R: Runtime>(window: &Window<R>, event: &str, payload: impl Serialize + Clone) {
    if let Err(error) = window.emit_to(window.label(), event, payload) {
        eprintln!("Could not send {event} to the window: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document(name: &str) -> Document {
        Document {
            name: name.into(),
            bytes: format!("%PDF {name}").into_bytes(),
        }
    }

    #[test]
    fn a_document_can_be_collected_once() {
        let store = DocumentStore::default();

        let info = store.put(document("a.pdf"), Path::new("/docs/a.pdf"));

        assert_eq!(info.size_bytes, 10);
        assert_eq!(info.fingerprint, annotations::fingerprint(b"%PDF a.pdf"));
        assert_eq!(store.take(info.id), Some(b"%PDF a.pdf".to_vec()));
        assert_eq!(store.take(info.id), None);
    }

    #[test]
    fn a_newer_document_replaces_one_that_was_not_collected() {
        let store = DocumentStore::default();

        let first = store.put(document("a.pdf"), Path::new("/docs/a.pdf"));
        let second = store.put(document("b.pdf"), Path::new("/docs/b.pdf"));

        assert_eq!(store.take(first.id), None);
        assert_eq!(store.take(second.id), Some(b"%PDF b.pdf".to_vec()));
    }

    fn library(dir: &tempfile::TempDir) -> Library {
        Library::open(Ok::<_, String>(dir.path().join("library.sqlite3")))
    }

    fn pdf_on_disk(dir: &tempfile::TempDir, name: &str) -> PathBuf {
        let path = dir.path().join(name);
        std::fs::write(&path, b"%PDF-1.7 synthetic").expect("write test file");
        path
    }

    #[test]
    fn a_document_is_remembered_only_once_the_page_confirms_it_opened() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let (library, store) = (library(&dir), DocumentStore::default());

        let info = open(&store, &pdf_on_disk(&dir, "a.pdf")).expect("opens");
        assert!(library.list().expect("lists").is_empty());

        store.take(info.id);
        remember(&library, &store, info.id, 12).expect("remembers");

        assert_eq!(library.list().expect("lists")[0].name, "a.pdf");
    }

    #[test]
    fn a_superseded_document_is_not_remembered() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let (library, store) = (library(&dir), DocumentStore::default());

        let first = open(&store, &pdf_on_disk(&dir, "a.pdf")).expect("opens");
        open(&store, &pdf_on_disk(&dir, "b.pdf")).expect("opens");

        assert_eq!(remember(&library, &store, first.id, 12).expect("ok"), None);
        assert!(library.list().expect("lists").is_empty());
    }

    #[test]
    fn a_history_entry_opens_the_file_it_names() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let (library, store) = (library(&dir), DocumentStore::default());
        let info = open(&store, &pdf_on_disk(&dir, "a.pdf")).expect("opens");
        let entry = remember(&library, &store, info.id, 12)
            .expect("remembers")
            .expect("has a Unicode path");

        let reopened = open_from_history(&library, &store, entry.id).expect("reopens");

        assert_eq!(reopened.name, "a.pdf");
        assert_eq!(
            store.take(reopened.id),
            Some(b"%PDF-1.7 synthetic".to_vec())
        );
    }

    #[test]
    fn a_history_entry_is_validated_again() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let (library, store) = (library(&dir), DocumentStore::default());
        let path = pdf_on_disk(&dir, "a.pdf");
        let info = open(&store, &path).expect("opens");
        let entry = remember(&library, &store, info.id, 12)
            .expect("remembers")
            .expect("has a Unicode path");

        std::fs::write(&path, b"no longer a PDF").expect("overwrite");
        assert_eq!(
            open_from_history(&library, &store, entry.id),
            Err(OpenError::NotPdf)
        );
        std::fs::remove_file(&path).expect("delete");
        assert_eq!(
            open_from_history(&library, &store, entry.id),
            Err(OpenError::Unreadable)
        );
    }

    #[test]
    fn an_unknown_history_entry_cannot_be_opened() {
        let dir = tempfile::TempDir::new().expect("temp dir");

        assert_eq!(
            open_from_history(&library(&dir), &DocumentStore::default(), 41),
            Err(OpenError::Unreadable)
        );
    }

    #[test]
    fn drop_outcomes_serialize_in_the_shape_the_ui_reads() {
        let opened = DropOutcome::Opened {
            document: DocumentInfo {
                id: 1,
                name: "a.pdf".into(),
                size_bytes: 9,
                fingerprint: "f0".into(),
            },
        };
        let failed = DropOutcome::Failed {
            error: OpenError::NotPdf,
        };

        assert_eq!(
            serde_json::to_value(opened).expect("serializable"),
            serde_json::json!({ "status": "opened", "document": { "id": 1, "name": "a.pdf", "sizeBytes": 9, "fingerprint": "f0" } })
        );
        assert_eq!(
            serde_json::to_value(failed).expect("serializable"),
            serde_json::json!({ "status": "failed", "error": { "kind": "notPdf" } })
        );
    }
}
