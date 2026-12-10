//! Reading a file the user chose, and refusing it early if it cannot be a PDF we can handle.

use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

use serde::Serialize;

/// Largest file that will be opened. The whole document is held in memory, by the app and again by the
/// renderer, so the limit protects modest machines.
pub const MAX_DOCUMENT_BYTES: u64 = 200 * 1024 * 1024;

/// The PDF header should be the first bytes of a file, but readers conventionally accept it anywhere in
/// the first kilobyte, and files with leading junk do exist.
const HEADER_WINDOW: u64 = 1024;
const PDF_SIGNATURE: &[u8] = b"%PDF-";

/// Why a file could not be opened. Mirrors `OpenError` in `src/documents.ts`.
///
/// Deliberately carries no paths or operating system messages: the web view has no use for them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum OpenError {
    NotAFile,
    Unreadable,
    TooLarge {
        limit_bytes: u64,
    },
    NotPdf,
    /// The document was replaced by a newer one before its contents were collected.
    Superseded,
}

/// A file that passed validation.
#[derive(Debug, PartialEq, Eq)]
pub struct Document {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// Loads `path` if it is a regular file, no larger than `limit`, that starts like a PDF.
///
/// Passing validation does not mean the file is a well formed PDF; the renderer reports that.
pub fn load(path: &Path, limit: u64) -> Result<Document, OpenError> {
    // Checked before opening, because opening a named pipe blocks until something writes to it.
    let metadata = fs::metadata(path).map_err(|_| OpenError::Unreadable)?;
    if !metadata.is_file() {
        return Err(OpenError::NotAFile);
    }
    let too_large = OpenError::TooLarge { limit_bytes: limit };
    if metadata.len() > limit {
        return Err(too_large);
    }

    let mut file = File::open(path).map_err(|_| OpenError::Unreadable)?;
    let mut bytes = Vec::new();
    // Look at the header first, so that a large file of the wrong type is not read in full.
    (&mut file)
        .take(HEADER_WINDOW)
        .read_to_end(&mut bytes)
        .map_err(|_| OpenError::Unreadable)?;
    if !bytes
        .windows(PDF_SIGNATURE.len())
        .any(|window| window == PDF_SIGNATURE)
    {
        return Err(OpenError::NotPdf);
    }
    // One byte past the limit is enough to notice a file that grew after its size was checked.
    file.take((limit + 1).saturating_sub(bytes.len() as u64))
        .read_to_end(&mut bytes)
        .map_err(|_| OpenError::Unreadable)?;
    if bytes.len() as u64 > limit {
        return Err(too_large);
    }

    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(Document { name, bytes })
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use tempfile::TempDir;

    use super::*;

    fn file(dir: &TempDir, name: &str, contents: &[u8]) -> std::path::PathBuf {
        let path = dir.path().join(name);
        File::create(&path)
            .and_then(|mut file| file.write_all(contents))
            .expect("write test file");
        path
    }

    #[test]
    fn loads_the_name_and_every_byte() {
        let dir = TempDir::new().expect("temp dir");
        let mut contents = b"%PDF-1.7\n".to_vec();
        contents.resize(5000, b'x');
        let path = file(&dir, "रिपोर्ट.pdf", &contents);

        let document = load(&path, MAX_DOCUMENT_BYTES).expect("loads");

        assert_eq!(document.name, "रिपोर्ट.pdf");
        assert_eq!(document.bytes, contents);
    }

    #[test]
    fn judges_by_content_rather_than_extension() {
        let dir = TempDir::new().expect("temp dir");
        let renamed = file(&dir, "scan.bin", b"%PDF-1.4");
        let impostor = file(&dir, "notes.pdf", b"just some text");

        assert!(load(&renamed, 100).is_ok());
        assert_eq!(load(&impostor, 100), Err(OpenError::NotPdf));
    }

    #[test]
    fn accepts_the_signature_only_within_the_first_kilobyte() {
        let dir = TempDir::new().expect("temp dir");
        let mut within = vec![b' '; 1019];
        within.extend_from_slice(PDF_SIGNATURE);
        let mut beyond = vec![b' '; 1020];
        beyond.extend_from_slice(PDF_SIGNATURE);

        assert!(load(&file(&dir, "within.pdf", &within), 4096).is_ok());
        assert_eq!(
            load(&file(&dir, "beyond.pdf", &beyond), 4096),
            Err(OpenError::NotPdf)
        );
    }

    #[test]
    fn accepts_a_file_exactly_at_the_limit_and_rejects_one_byte_more() {
        let dir = TempDir::new().expect("temp dir");
        let path = file(&dir, "a.pdf", b"%PDF-1.7");

        assert!(load(&path, 8).is_ok());
        assert_eq!(load(&path, 7), Err(OpenError::TooLarge { limit_bytes: 7 }));
    }

    #[test]
    fn rejects_an_empty_file() {
        let dir = TempDir::new().expect("temp dir");

        assert_eq!(
            load(&file(&dir, "empty.pdf", b""), 100),
            Err(OpenError::NotPdf)
        );
    }

    #[test]
    fn rejects_directories_and_missing_files() {
        let dir = TempDir::new().expect("temp dir");

        assert_eq!(load(dir.path(), 100), Err(OpenError::NotAFile));
        assert_eq!(
            load(&dir.path().join("missing.pdf"), 100),
            Err(OpenError::Unreadable)
        );
    }

    #[test]
    fn errors_serialize_in_the_shape_the_ui_reads() {
        assert_eq!(
            serde_json::to_value(OpenError::TooLarge { limit_bytes: 5 }).expect("serializable"),
            serde_json::json!({ "kind": "tooLarge", "limitBytes": 5 })
        );
        assert_eq!(
            serde_json::to_value(OpenError::NotPdf).expect("serializable"),
            serde_json::json!({ "kind": "notPdf" })
        );
    }
}
