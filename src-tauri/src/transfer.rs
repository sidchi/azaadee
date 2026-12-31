//! Moving bookmarks and highlights in and out of the app as a JSON file, for backup or another device.
//!
//! The format is described in `docs/ANNOTATIONS.md`. An import is all or nothing, only ever adds, and
//! treats the file as untrusted.

use std::collections::BTreeSet;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{Manager, Runtime, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::annotations::{self, NewHighlight};
use crate::library::{Library, LibraryError};

const FORMAT: &str = "azaadee-annotations";
const VERSION: u32 = 1;
/// Largest file that will be imported, and so the largest that is exported.
pub const MAX_TRANSFER_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct TransferFile {
    format: String,
    version: u32,
    documents: Vec<DocumentMarks>,
}

/// One document's marks. It is identified by its fingerprint alone: no file name or path is written.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct DocumentMarks {
    fingerprint: String,
    bookmarks: Vec<u32>,
    highlights: Vec<NewHighlight>,
}

/// Why an export or import failed. Mirrors `TransferError` in `src/annotations.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TransferError {
    Unavailable,
    Unreadable,
    Unwritable,
    TooLarge,
    NotAnnotations,
    NewerVersion,
}

/// How many marks an export wrote, or an import added. Mirrors `TransferCount` in `annotations.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct TransferCount {
    pub bookmarks: usize,
    pub highlights: usize,
}

fn unavailable(error: &LibraryError) -> TransferError {
    eprintln!("Bookmarks and highlights: {error}");
    TransferError::Unavailable
}

/// The marks of one document, or of every document that has any.
fn collect(connection: &Connection, only: Option<&str>) -> Result<TransferFile, LibraryError> {
    let fingerprints: BTreeSet<String> = match only {
        Some(fingerprint) => BTreeSet::from([fingerprint.to_owned()]),
        None => connection
            .prepare("SELECT document FROM bookmarks UNION SELECT document FROM highlights")?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?,
    };
    let mut documents = Vec::new();
    for fingerprint in fingerprints {
        let marks = annotations::list(connection, &fingerprint)?;
        if marks.bookmarks.is_empty() && marks.highlights.is_empty() {
            continue;
        }
        documents.push(DocumentMarks {
            fingerprint,
            bookmarks: marks.bookmarks,
            highlights: marks
                .highlights
                .into_iter()
                .map(|stored| NewHighlight {
                    page: stored.page,
                    rects: stored.rects,
                    quote: stored.quote,
                })
                .collect(),
        });
    }
    Ok(TransferFile {
        format: FORMAT.to_owned(),
        version: VERSION,
        documents,
    })
}

/// Writes through a temporary file, so that a failure never leaves half an export where an older one was.
fn write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut file = tempfile::NamedTempFile::new_in(directory)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn export_to(
    library: &Library,
    only: Option<&str>,
    path: &Path,
) -> Result<TransferCount, TransferError> {
    let contents = library
        .with_connection(|connection| collect(connection, only))
        .map_err(|error| unavailable(&error))?;
    let count = contents
        .documents
        .iter()
        .fold(TransferCount::default(), |count, document| TransferCount {
            bookmarks: count.bookmarks + document.bookmarks.len(),
            highlights: count.highlights + document.highlights.len(),
        });
    let bytes = serde_json::to_vec_pretty(&contents).map_err(|_| TransferError::Unwritable)?;
    // Never write a backup that this app would then refuse to read.
    if bytes.len() as u64 > MAX_TRANSFER_BYTES {
        return Err(TransferError::TooLarge);
    }
    write(path, &bytes).map_err(|error| {
        eprintln!("Could not write the export: {error}");
        TransferError::Unwritable
    })?;
    Ok(count)
}

/// Checks a whole file before any of it is stored.
fn parse(bytes: &[u8]) -> Result<TransferFile, TransferError> {
    // Read the header on its own first, so that a later version is reported as such and not as junk.
    #[derive(Deserialize)]
    struct Header {
        format: String,
        version: u32,
    }
    let header: Header =
        serde_json::from_slice(bytes).map_err(|_| TransferError::NotAnnotations)?;
    if header.format != FORMAT {
        return Err(TransferError::NotAnnotations);
    }
    if header.version > VERSION {
        return Err(TransferError::NewerVersion);
    }
    let mut file: TransferFile =
        serde_json::from_slice(bytes).map_err(|_| TransferError::NotAnnotations)?;
    for document in &mut file.documents {
        if !annotations::is_fingerprint(&document.fingerprint)
            || !document.bookmarks.iter().all(|&p| annotations::is_page(p))
        {
            return Err(TransferError::NotAnnotations);
        }
        document.highlights = std::mem::take(&mut document.highlights)
            .into_iter()
            .map(NewHighlight::normalized)
            .collect::<Option<_>>()
            .ok_or(TransferError::NotAnnotations)?;
    }
    Ok(file)
}

/// Adds everything in `file` that is not already stored, in one transaction.
fn merge(connection: &mut Connection, file: TransferFile) -> Result<TransferCount, LibraryError> {
    let transaction = connection.transaction()?;
    let mut added = TransferCount::default();
    for document in file.documents {
        for page in document.bookmarks {
            added.bookmarks += usize::from(annotations::set_bookmark(
                &transaction,
                &document.fingerprint,
                page,
                true,
            )?);
        }
        for highlight in document.highlights {
            let (_, new) =
                annotations::add_highlight(&transaction, &document.fingerprint, highlight)?;
            added.highlights += usize::from(new);
        }
    }
    transaction.commit()?;
    Ok(added)
}

fn import_from(library: &Library, path: &Path) -> Result<TransferCount, TransferError> {
    // Checked before opening, because opening a named pipe blocks until something writes to it.
    if !std::fs::metadata(path).is_ok_and(|metadata| metadata.is_file()) {
        return Err(TransferError::Unreadable);
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_TRANSFER_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|_| TransferError::Unreadable)?;
    if bytes.len() as u64 > MAX_TRANSFER_BYTES {
        return Err(TransferError::TooLarge);
    }
    let file = parse(&bytes)?;
    library
        .with_connection(|connection| merge(connection, file))
        .map_err(|error| unavailable(&error))
}

/// Asks where to save, and writes the marks of `document`, or of every document if there is none.
/// `None` means the user cancelled.
#[tauri::command]
pub async fn export_annotations<R: Runtime>(
    window: WebviewWindow<R>,
    document: Option<String>,
) -> Result<Option<TransferCount>, TransferError> {
    // The dialog and the write both block, which must not happen on the UI thread or an async worker.
    tauri::async_runtime::spawn_blocking(move || {
        let Some(choice) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_file_name("azaadee-marks.json")
            .add_filter("JSON", &["json"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = choice.into_path().map_err(|_| TransferError::Unwritable)?;
        export_to(&window.state::<Library>(), document.as_deref(), &path).map(Some)
    })
    .await
    .map_err(|_| TransferError::Unwritable)?
}

/// Asks for an exported file and adds what is in it. `None` means the user cancelled.
#[tauri::command]
pub async fn import_annotations<R: Runtime>(
    window: WebviewWindow<R>,
) -> Result<Option<TransferCount>, TransferError> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(choice) = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = choice.into_path().map_err(|_| TransferError::Unreadable)?;
        import_from(&window.state::<Library>(), &path).map(Some)
    })
    .await
    .map_err(|_| TransferError::Unreadable)?
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use tempfile::TempDir;

    use super::*;
    use crate::annotations::{Rect, set_bookmark};

    const DOC: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const OTHER: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    fn library(dir: &TempDir, name: &str) -> Library {
        Library::open(Ok::<_, String>(dir.path().join(name)))
    }

    fn mark(library: &Library) {
        library
            .with_connection(|connection| {
                set_bookmark(connection, DOC, 4, true)?;
                set_bookmark(connection, OTHER, 1, true)?;
                let highlight = NewHighlight {
                    page: 2,
                    rects: vec![Rect {
                        x: 1.25,
                        y: 2.5,
                        width: 30.33,
                        height: 12.0,
                    }],
                    quote: "नमूना पाठ".into(),
                };
                annotations::add_highlight(connection, DOC, highlight)
            })
            .expect("marks");
    }

    fn marks_of(library: &Library, document: &str) -> (Vec<u32>, Vec<String>) {
        let marks = library
            .with_connection(|connection| annotations::list(connection, document))
            .expect("lists");
        let quotes = marks.highlights.into_iter().map(|h| h.quote).collect();
        (marks.bookmarks, quotes)
    }

    fn import_json(library: &Library, contents: &Value) -> Result<TransferCount, TransferError> {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("in.json");
        std::fs::write(&path, contents.to_string()).expect("write");
        import_from(library, &path)
    }

    #[test]
    fn an_export_restores_everything_on_another_device() {
        let dir = TempDir::new().expect("temp dir");
        let (old, new) = (library(&dir, "old.sqlite3"), library(&dir, "new.sqlite3"));
        mark(&old);
        let path = dir.path().join("marks.json");

        let written = export_to(&old, None, &path).expect("exports");
        let added = import_from(&new, &path).expect("imports");

        let expected = TransferCount {
            bookmarks: 2,
            highlights: 1,
        };
        assert_eq!((written, added), (expected, expected));
        assert_eq!(marks_of(&new, DOC), (vec![4], vec!["नमूना पाठ".into()]));
        assert_eq!(marks_of(&new, OTHER), (vec![1], vec![]));
    }

    #[test]
    fn importing_twice_adds_nothing_the_second_time() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        mark(&library);
        let path = dir.path().join("marks.json");
        export_to(&library, None, &path).expect("exports");

        assert_eq!(import_from(&library, &path), Ok(TransferCount::default()));
    }

    #[test]
    fn one_document_can_be_exported_alone() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        mark(&library);
        let path = dir.path().join("marks.json");

        export_to(&library, Some(OTHER), &path).expect("exports");

        let written = std::fs::read_to_string(&path).expect("read");
        assert!(written.contains(OTHER));
        assert!(!written.contains(DOC));
    }

    #[test]
    fn an_export_replaces_an_older_file() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        let path = dir.path().join("marks.json");
        std::fs::write(&path, "old").expect("write");

        export_to(&library, None, &path).expect("exports");

        let written: Value =
            serde_json::from_slice(&std::fs::read(&path).expect("read")).expect("JSON");
        assert_eq!(
            written,
            json!({ "format": FORMAT, "version": 1, "documents": [] })
        );
    }

    #[test]
    fn an_export_that_cannot_be_written_says_so() {
        let dir = TempDir::new().expect("temp dir");
        let path = dir.path().join("missing").join("marks.json");

        assert_eq!(
            export_to(&library(&dir, "a.sqlite3"), None, &path),
            Err(TransferError::Unwritable)
        );
    }

    #[test]
    fn one_bad_entry_means_nothing_is_imported() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        let contents = json!({ "format": FORMAT, "version": 1, "documents": [
            { "fingerprint": DOC, "bookmarks": [1], "highlights": [] },
            { "fingerprint": "../etc/passwd", "bookmarks": [1], "highlights": [] },
        ]});

        assert_eq!(
            import_json(&library, &contents),
            Err(TransferError::NotAnnotations)
        );
        assert_eq!(marks_of(&library, DOC), (vec![], vec![]));
    }

    #[test]
    fn refuses_files_that_are_not_exports() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        let bad_highlight = json!({ "page": 1, "quote": "", "rects": [] });
        for contents in [
            json!([1, 2]),
            json!({ "format": "something-else", "version": 1, "documents": [] }),
            json!({ "format": FORMAT, "version": 1 }),
            json!({ "format": FORMAT, "version": 1, "documents": [], "extra": true }),
            json!({ "format": FORMAT, "version": 1, "documents": [
                { "fingerprint": DOC, "bookmarks": [0], "highlights": [] } ] }),
            json!({ "format": FORMAT, "version": 1, "documents": [
                { "fingerprint": DOC, "bookmarks": [], "highlights": [bad_highlight] } ] }),
        ] {
            assert_eq!(
                import_json(&library, &contents),
                Err(TransferError::NotAnnotations),
                "{contents}"
            );
        }
    }

    #[test]
    fn a_file_from_a_newer_app_is_recognised() {
        let dir = TempDir::new().expect("temp dir");

        let contents = json!({ "format": FORMAT, "version": 2, "something": "new" });

        assert_eq!(
            import_json(&library(&dir, "a.sqlite3"), &contents),
            Err(TransferError::NewerVersion)
        );
    }

    #[test]
    fn refuses_a_file_that_is_too_large_or_not_a_file() {
        let dir = TempDir::new().expect("temp dir");
        let library = library(&dir, "a.sqlite3");
        let path = dir.path().join("huge.json");
        File::create(&path)
            .and_then(|file| file.set_len(MAX_TRANSFER_BYTES + 1))
            .expect("sparse file");

        assert_eq!(import_from(&library, &path), Err(TransferError::TooLarge));
        assert_eq!(
            import_from(&library, dir.path()),
            Err(TransferError::Unreadable)
        );
    }
}
