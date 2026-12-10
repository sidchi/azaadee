//! How documents get from the user to the web view.
//!
//! The web view never names a file. A path comes only from the native file dialog or from a file the
//! user dropped on the window, both handled here, so a compromised page cannot read the disk.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use tauri::{DragDropEvent, Emitter, Manager, Runtime, State, WebviewWindow, Window, WindowEvent};
use tauri_plugin_dialog::DialogExt;

use crate::document::{self, Document, MAX_DOCUMENT_BYTES, OpenError};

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
}

/// Holds the latest validated document until the web view collects it. Only one is kept, and collecting
/// it moves it out, so the app does not retain a second copy of a large file.
#[derive(Default)]
pub struct DocumentStore(Mutex<Pending>);

impl DocumentStore {
    fn put(&self, document: Document) -> DocumentInfo {
        let mut pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        pending.last_id += 1;
        let info = DocumentInfo {
            id: pending.last_id,
            name: document.name,
            size_bytes: document.bytes.len() as u64,
        };
        pending.document = Some((info.id, document.bytes));
        info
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
    document::load(path, MAX_DOCUMENT_BYTES).map(|document| store.put(document))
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

        let info = store.put(document("a.pdf"));

        assert_eq!(info.size_bytes, 10);
        assert_eq!(store.take(info.id), Some(b"%PDF a.pdf".to_vec()));
        assert_eq!(store.take(info.id), None);
    }

    #[test]
    fn a_newer_document_replaces_one_that_was_not_collected() {
        let store = DocumentStore::default();

        let first = store.put(document("a.pdf"));
        let second = store.put(document("b.pdf"));

        assert_eq!(store.take(first.id), None);
        assert_eq!(store.take(second.id), Some(b"%PDF b.pdf".to_vec()));
    }

    #[test]
    fn drop_outcomes_serialize_in_the_shape_the_ui_reads() {
        let opened = DropOutcome::Opened {
            document: DocumentInfo {
                id: 1,
                name: "a.pdf".into(),
                size_bytes: 9,
            },
        };
        let failed = DropOutcome::Failed {
            error: OpenError::NotPdf,
        };

        assert_eq!(
            serde_json::to_value(opened).expect("serializable"),
            serde_json::json!({ "status": "opened", "document": { "id": 1, "name": "a.pdf", "sizeBytes": 9 } })
        );
        assert_eq!(
            serde_json::to_value(failed).expect("serializable"),
            serde_json::json!({ "status": "failed", "error": { "kind": "notPdf" } })
        );
    }
}
