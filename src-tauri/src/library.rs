//! The reading history: which documents were opened, and the page the reader was on in each.
//!
//! It is a `SQLite` file in the app's data directory and nothing else. Paths stay on this side of the
//! bridge: the web view sees a row id and a file name, and asks for a document back by id.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

/// Schema changes, oldest first. A database's `user_version` is the number of these it has had.
/// Append to this list; never edit an entry that has shipped.
const MIGRATIONS: &[&str] = &[
    // AUTOINCREMENT, so that the id of a removed entry is never given to another file while a window
    // might still hold it.
    "CREATE TABLE recent_documents (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        path       TEXT    NOT NULL UNIQUE,
        name       TEXT    NOT NULL,
        size_bytes INTEGER NOT NULL,
        page_count INTEGER NOT NULL CHECK (page_count >= 1),
        page       INTEGER NOT NULL CHECK (page BETWEEN 1 AND page_count),
        opened_seq INTEGER NOT NULL
    );
    CREATE INDEX recent_documents_by_opened ON recent_documents (opened_seq DESC);",
    // Keyed by a fingerprint of the contents, with no link to `recent_documents`: history is forgotten
    // on request and by age, and neither should take someone's notes with it.
    "CREATE TABLE bookmarks (
        document TEXT    NOT NULL,
        page     INTEGER NOT NULL CHECK (page >= 1),
        PRIMARY KEY (document, page)
    ) WITHOUT ROWID;
    CREATE TABLE highlights (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        document TEXT    NOT NULL,
        page     INTEGER NOT NULL CHECK (page >= 1),
        rects    TEXT    NOT NULL,
        quote    TEXT    NOT NULL,
        UNIQUE (document, page, rects)
    );",
];

/// How many documents are remembered. Opening one more forgets the one opened longest ago.
const MAX_ENTRIES: u32 = 100;

/// A history entry as the UI sees it. Mirrors `RecentDocument` in `src/library.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentDocument {
    pub id: i64,
    pub name: String,
    pub page: u32,
    pub page_count: u32,
}

/// Where a just-recorded document should open. Mirrors `Remembered` in `src/library.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Remembered {
    pub id: i64,
    pub page: u32,
}

#[derive(Debug, thiserror::Error)]
pub enum LibraryError {
    #[error("the library could not be opened when the app started")]
    Unavailable,
    #[error("the library was written by a newer version of the app (schema {0})")]
    FromTheFuture(u32),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
}

struct Store {
    connection: Connection,
}

impl Store {
    fn new(mut connection: Connection) -> Result<Self, LibraryError> {
        // A deleted row's bytes are otherwise left in the file until the space is reused, and
        // "clear history" should mean that the file names are gone.
        connection.pragma_update(None, "secure_delete", true)?;
        migrate(&mut connection, MIGRATIONS)?;
        Ok(Self { connection })
    }

    fn remember(
        &mut self,
        path: &str,
        name: &str,
        size_bytes: u64,
        page_count: u32,
    ) -> Result<Remembered, LibraryError> {
        let size_bytes = i64::try_from(size_bytes).unwrap_or(i64::MAX);
        let transaction = self.connection.transaction()?;
        // The saved page is kept only if this still looks like the same document. A different size or
        // page count means the file was replaced, and page 212 of the old one means nothing.
        let remembered = transaction.query_row(
            "INSERT INTO recent_documents (path, name, size_bytes, page_count, page, opened_seq)
             VALUES (?1, ?2, ?3, ?4, 1,
                     (SELECT coalesce(max(opened_seq), 0) + 1 FROM recent_documents))
             ON CONFLICT (path) DO UPDATE SET
                 page = CASE
                     WHEN size_bytes = excluded.size_bytes AND page_count = excluded.page_count
                     THEN page ELSE 1 END,
                 name = excluded.name,
                 size_bytes = excluded.size_bytes,
                 page_count = excluded.page_count,
                 opened_seq = excluded.opened_seq
             RETURNING id, page",
            params![path, name, size_bytes, page_count],
            |row| {
                Ok(Remembered {
                    id: row.get(0)?,
                    page: row.get(1)?,
                })
            },
        )?;
        transaction.execute(
            "DELETE FROM recent_documents WHERE id NOT IN
                 (SELECT id FROM recent_documents ORDER BY opened_seq DESC LIMIT ?1)",
            [MAX_ENTRIES],
        )?;
        transaction.commit()?;
        Ok(remembered)
    }

    fn list(&self) -> Result<Vec<RecentDocument>, LibraryError> {
        let mut statement = self.connection.prepare_cached(
            "SELECT id, name, page, page_count FROM recent_documents ORDER BY opened_seq DESC",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(RecentDocument {
                id: row.get(0)?,
                name: row.get(1)?,
                page: row.get(2)?,
                page_count: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn path_of(&self, id: i64) -> Result<Option<PathBuf>, LibraryError> {
        let path = self
            .connection
            .query_row(
                "SELECT path FROM recent_documents WHERE id = ?1",
                [id],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        Ok(path.map(PathBuf::from))
    }

    /// Records the page being read. The page is clamped to the document, and an id that has been
    /// removed in the meantime is not an error.
    fn save_page(&self, id: i64, page: u32) -> Result<(), LibraryError> {
        self.connection.execute(
            "UPDATE recent_documents SET page = max(1, min(?2, page_count)) WHERE id = ?1",
            params![id, page],
        )?;
        Ok(())
    }

    fn remove(&self, id: i64) -> Result<(), LibraryError> {
        self.connection
            .execute("DELETE FROM recent_documents WHERE id = ?1", [id])?;
        Ok(())
    }

    fn clear(&self) -> Result<(), LibraryError> {
        self.connection
            .execute("DELETE FROM recent_documents", [])?;
        Ok(())
    }
}

/// Brings the database up to date. Each migration and its version bump commit together, so a crash
/// part of the way through leaves a database that the next launch can carry on from.
fn migrate(connection: &mut Connection, migrations: &[&str]) -> Result<(), LibraryError> {
    let applied: u32 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if applied as usize > migrations.len() {
        return Err(LibraryError::FromTheFuture(applied));
    }
    for (sql, version) in migrations.iter().zip(1u32..).skip(applied as usize) {
        let transaction = connection.transaction()?;
        transaction.execute_batch(sql)?;
        transaction.pragma_update(None, "user_version", version)?;
        transaction.commit()?;
    }
    Ok(())
}

/// The reading history as managed app state. History is a convenience: if the database cannot be
/// opened, every operation reports [`LibraryError::Unavailable`] and the app still reads documents.
pub struct Library(Option<Mutex<Store>>);

impl Library {
    pub fn open(file: Result<PathBuf, impl std::fmt::Display>) -> Self {
        let store = file
            .map_err(|error| error.to_string())
            .and_then(|file| open_store(&file).map_err(|error| error.to_string()));
        match store {
            Ok(store) => Self(Some(Mutex::new(store))),
            Err(error) => {
                eprintln!("Reading history, bookmarks and highlights are off: {error}");
                Self(None)
            }
        }
    }

    fn with<T>(
        &self,
        operation: impl FnOnce(&mut Store) -> Result<T, LibraryError>,
    ) -> Result<T, LibraryError> {
        let store = self.0.as_ref().ok_or(LibraryError::Unavailable)?;
        operation(&mut store.lock().unwrap_or_else(PoisonError::into_inner))
    }

    /// Runs `operation` on the database, for the other things the library keeps (see `annotations`).
    pub fn with_connection<T>(
        &self,
        operation: impl FnOnce(&mut Connection) -> Result<T, LibraryError>,
    ) -> Result<T, LibraryError> {
        self.with(|store| operation(&mut store.connection))
    }

    /// Adds or refreshes the entry for `path`. `None` if the path cannot be stored faithfully (it is
    /// not Unicode), in which case the document is readable but not remembered.
    pub fn remember(
        &self,
        path: &Path,
        name: &str,
        size_bytes: u64,
        page_count: u32,
    ) -> Result<Option<Remembered>, LibraryError> {
        let Some(path) = path.to_str() else {
            return Ok(None);
        };
        self.with(|store| store.remember(path, name, size_bytes, page_count))
            .map(Some)
    }

    pub fn list(&self) -> Result<Vec<RecentDocument>, LibraryError> {
        self.with(|store| store.list())
    }

    pub fn path_of(&self, id: i64) -> Result<Option<PathBuf>, LibraryError> {
        self.with(|store| store.path_of(id))
    }

    pub fn save_page(&self, id: i64, page: u32) -> Result<(), LibraryError> {
        self.with(|store| store.save_page(id, page))
    }

    pub fn remove(&self, id: i64) -> Result<(), LibraryError> {
        self.with(|store| store.remove(id))
    }

    pub fn clear(&self) -> Result<(), LibraryError> {
        self.with(|store| store.clear())
    }
}

fn open_store(file: &Path) -> Result<Store, LibraryError> {
    if let Some(directory) = file.parent() {
        std::fs::create_dir_all(directory)?;
    }
    Store::new(Connection::open(file)?)
}

/// A migrated database that lives only as long as the test using it.
#[cfg(test)]
pub(crate) fn in_memory() -> Connection {
    let connection = Connection::open_in_memory().expect("in-memory database");
    Store::new(connection).expect("migrates").connection
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    fn store() -> Store {
        Store::new(Connection::open_in_memory().expect("in-memory database")).expect("migrates")
    }

    fn remember(store: &mut Store, path: &str) -> Remembered {
        store.remember(path, path, 1000, 300).expect("remembers")
    }

    fn names(store: &Store) -> Vec<String> {
        let entries = store.list().expect("lists");
        entries.into_iter().map(|entry| entry.name).collect()
    }

    #[test]
    fn a_new_document_starts_at_the_first_page() {
        let mut store = store();

        assert_eq!(remember(&mut store, "a.pdf").page, 1);
    }

    #[test]
    fn opening_the_same_file_again_resumes_it() {
        let mut store = store();
        let first = remember(&mut store, "a.pdf");
        store.save_page(first.id, 212).expect("saves");

        assert_eq!(
            remember(&mut store, "a.pdf"),
            Remembered {
                id: first.id,
                page: 212
            }
        );
    }

    #[test]
    fn a_file_that_changed_size_starts_again() {
        let mut store = store();
        let first = remember(&mut store, "a.pdf");
        store.save_page(first.id, 212).expect("saves");

        let replaced = store.remember("a.pdf", "a.pdf", 1001, 300).expect("ok");

        assert_eq!(replaced.page, 1);
    }

    #[test]
    fn a_file_that_changed_page_count_starts_again() {
        let mut store = store();
        let first = remember(&mut store, "a.pdf");
        store.save_page(first.id, 212).expect("saves");

        let replaced = store.remember("a.pdf", "a.pdf", 1000, 40).expect("ok");

        assert_eq!(replaced.page, 1);
    }

    #[test]
    fn lists_the_most_recently_opened_first() {
        let mut store = store();
        remember(&mut store, "a.pdf");
        remember(&mut store, "b.pdf");
        remember(&mut store, "c.pdf");
        remember(&mut store, "a.pdf");

        assert_eq!(names(&store), ["a.pdf", "c.pdf", "b.pdf"]);
    }

    #[test]
    fn same_name_in_different_folders_is_two_documents() {
        let mut store = store();
        let march = store.remember("/march/bill.pdf", "bill.pdf", 10, 2);
        let april = store.remember("/april/bill.pdf", "bill.pdf", 10, 2);

        assert_ne!(march.expect("ok").id, april.expect("ok").id);
    }

    #[test]
    fn keeps_only_the_newest_entries() {
        let mut store = store();
        for number in 0..=MAX_ENTRIES {
            remember(&mut store, &format!("{number}.pdf"));
        }

        let kept = names(&store);

        assert_eq!(kept.len(), MAX_ENTRIES as usize);
        assert!(!kept.contains(&"0.pdf".to_owned()));
    }

    #[test]
    fn a_saved_page_is_clamped_to_the_document() {
        let mut store = store();
        let id = remember(&mut store, "a.pdf").id;

        store.save_page(id, 9999).expect("saves");
        assert_eq!(store.list().expect("lists")[0].page, 300);
        store.save_page(id, 0).expect("saves");
        assert_eq!(store.list().expect("lists")[0].page, 1);
    }

    #[test]
    fn a_removed_entry_is_gone_and_its_id_is_not_reused() {
        let mut store = store();
        let id = remember(&mut store, "a.pdf").id;

        store.remove(id).expect("removes");

        assert_eq!(store.path_of(id).expect("query"), None);
        store.save_page(id, 5).expect("a late save is harmless");
        assert_ne!(remember(&mut store, "b.pdf").id, id);
    }

    #[test]
    fn clearing_removes_every_entry() {
        let mut store = store();
        remember(&mut store, "a.pdf");
        remember(&mut store, "b.pdf");

        store.clear().expect("clears");

        assert!(names(&store).is_empty());
    }

    #[test]
    fn history_survives_reopening_the_database() {
        let dir = TempDir::new().expect("temp dir");
        let file = dir.path().join("nested").join("library.sqlite3");
        let mut first = open_store(&file).expect("creates");
        let id = remember(&mut first, "a.pdf").id;
        first.save_page(id, 7).expect("saves");
        drop(first);

        let second = open_store(&file).expect("reopens");

        assert_eq!(second.list().expect("lists")[0].page, 7);
    }

    #[test]
    fn cleared_file_names_do_not_linger_in_the_database_file() {
        let dir = TempDir::new().expect("temp dir");
        let file = dir.path().join("library.sqlite3");
        let secret = "salary-slip-synthetic-7f3a.pdf";
        let contains_secret = || {
            let bytes = std::fs::read(&file).expect("read database");
            bytes
                .windows(secret.len())
                .any(|window| window == secret.as_bytes())
        };
        let mut store = open_store(&file).expect("creates");
        remember(&mut store, secret);
        assert!(contains_secret(), "the test must be able to see the name");

        store.clear().expect("clears");
        drop(store);

        assert!(!contains_secret());
    }

    #[test]
    fn migrations_run_once_and_in_order() {
        let mut connection = Connection::open_in_memory().expect("database");
        let first = "CREATE TABLE t (a)";
        let second = "ALTER TABLE t ADD COLUMN b";

        migrate(&mut connection, &[first]).expect("first launch");
        // Would fail with "table t already exists" if the first migration ran again.
        migrate(&mut connection, &[first, second]).expect("after an upgrade");

        connection
            .execute("INSERT INTO t (a, b) VALUES (1, 2)", [])
            .expect("both applied");
    }

    #[test]
    fn a_failing_migration_leaves_nothing_behind() {
        let mut connection = Connection::open_in_memory().expect("database");

        let result = migrate(&mut connection, &["CREATE TABLE t (a); NOT SQL;"]);

        assert!(result.is_err());
        migrate(&mut connection, &["CREATE TABLE t (a)"]).expect("can be retried");
    }

    #[test]
    fn upgrading_from_the_first_release_keeps_the_history() {
        let mut connection = Connection::open_in_memory().expect("database");
        migrate(&mut connection, &MIGRATIONS[..1]).expect("first release");
        connection
            .execute(
                "INSERT INTO recent_documents (path, name, size_bytes, page_count, page, opened_seq)
                 VALUES ('/a.pdf', 'a.pdf', 1, 9, 3, 1)",
                [],
            )
            .expect("history");

        let store = Store::new(connection).expect("upgrades");

        assert_eq!(store.list().expect("lists")[0].page, 3);
    }

    #[test]
    fn a_database_from_a_newer_app_is_left_alone() {
        let mut connection = Connection::open_in_memory().expect("database");
        connection
            .pragma_update(None, "user_version", 99)
            .expect("set version");

        assert!(matches!(
            migrate(&mut connection, MIGRATIONS),
            Err(LibraryError::FromTheFuture(99))
        ));
    }

    #[test]
    fn a_library_that_cannot_be_opened_is_unavailable_rather_than_fatal() {
        let dir = TempDir::new().expect("temp dir");
        let file = dir.path().join("library.sqlite3");
        std::fs::write(
            &file,
            "this is not a database, and is long enough to be noticed",
        )
        .expect("write");

        let library = Library::open(Ok::<_, String>(file));

        assert!(matches!(library.list(), Err(LibraryError::Unavailable)));
    }

    #[test]
    fn entries_serialize_in_the_shape_the_ui_reads() {
        let entry = RecentDocument {
            id: 3,
            name: "a.pdf".into(),
            page: 2,
            page_count: 9,
        };

        assert_eq!(
            serde_json::to_value(entry).expect("serializable"),
            serde_json::json!({ "id": 3, "name": "a.pdf", "page": 2, "pageCount": 9 })
        );
    }
}
