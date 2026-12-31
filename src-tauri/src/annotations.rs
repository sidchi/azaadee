//! Bookmarks and highlights, kept in the library database. The documents themselves are never written to.
//!
//! They are filed under a fingerprint of the file's contents rather than its path, so that they follow a
//! file that is renamed, moved or copied to another device, and so that they outlive the reading history:
//! clearing it, or a document dropping off it, leaves them alone.

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::library::{Library, LibraryError};

/// The highest page number accepted. Far beyond real documents; it only keeps nonsense out.
pub const MAX_PAGE: u32 = 1_000_000;
/// Most rectangles in one highlight: one per line of the passage, with room to spare.
pub const MAX_RECTS: usize = 1000;
/// Most characters of the highlighted text that are kept.
pub const MAX_QUOTE_CHARS: usize = 2000;
/// The largest coordinate accepted, in PDF units. PDF limits a page to 14,400 units on a side.
const MAX_COORDINATE: f64 = 100_000.0;

/// A rectangle on a page, in PDF units from the top-left corner as displayed. Mirrors `Rect` in
/// `src/pdf/textTypes.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A highlight that has not been stored yet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewHighlight {
    pub page: u32,
    pub rects: Vec<Rect>,
    pub quote: String,
}

/// A stored highlight. Mirrors `Highlight` in `src/annotations.ts`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Highlight {
    pub id: i64,
    pub page: u32,
    pub rects: Vec<Rect>,
    pub quote: String,
}

/// Everything marked in one document, in reading order. Mirrors `Annotations` in `src/annotations.ts`.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct Annotations {
    pub bookmarks: Vec<u32>,
    pub highlights: Vec<Highlight>,
}

/// The identity of a document for annotation purposes: the SHA-256 of its bytes, in lowercase hex.
pub fn fingerprint(bytes: &[u8]) -> String {
    use std::fmt::Write;

    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut hex, byte| {
            // Writing to a String cannot fail.
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

pub fn is_fingerprint(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn is_page(page: u32) -> bool {
    (1..=MAX_PAGE).contains(&page)
}

impl NewHighlight {
    /// The highlight in the form it is stored in, or `None` if it cannot be one. Coordinates are rounded
    /// to a hundredth of a unit, so that a highlight read back from an export equals the one written.
    pub fn normalized(mut self) -> Option<Self> {
        if !is_page(self.page) || self.rects.is_empty() || self.rects.len() > MAX_RECTS {
            return None;
        }
        let round = |value: f64| (value * 100.0).round() / 100.0;
        for rect in &mut self.rects {
            *rect = Rect {
                x: round(rect.x),
                y: round(rect.y),
                width: round(rect.width),
                height: round(rect.height),
            };
            let in_range = |value: f64| (0.0..=MAX_COORDINATE).contains(&value);
            if ![rect.x, rect.y, rect.width, rect.height]
                .into_iter()
                .all(in_range)
                || rect.width == 0.0
                || rect.height == 0.0
            {
                return None;
            }
        }
        if let Some((end, _)) = self.quote.char_indices().nth(MAX_QUOTE_CHARS) {
            self.quote.truncate(end);
        }
        Some(self)
    }
}

pub fn list(connection: &Connection, document: &str) -> Result<Annotations, LibraryError> {
    let bookmarks = connection
        .prepare_cached("SELECT page FROM bookmarks WHERE document = ?1 ORDER BY page")?
        .query_map([document], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let highlights = connection
        .prepare_cached(
            "SELECT id, page, rects, quote FROM highlights WHERE document = ?1 ORDER BY page, id",
        )?
        .query_map([document], |row| {
            Ok(Highlight {
                id: row.get(0)?,
                page: row.get(1)?,
                rects: parse_rects(&row.get::<_, String>(2)?)?,
                quote: row.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Annotations {
        bookmarks,
        highlights,
    })
}

fn parse_rects(json: &str) -> rusqlite::Result<Vec<Rect>> {
    serde_json::from_str(json).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(error))
    })
}

fn rects_json(rects: &[Rect]) -> Result<String, LibraryError> {
    serde_json::to_string(rects)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)).into())
}

/// Adds or removes the bookmark on a page. Returns whether anything changed.
pub fn set_bookmark(
    connection: &Connection,
    document: &str,
    page: u32,
    bookmarked: bool,
) -> Result<bool, LibraryError> {
    let sql = if bookmarked {
        "INSERT OR IGNORE INTO bookmarks (document, page) VALUES (?1, ?2)"
    } else {
        "DELETE FROM bookmarks WHERE document = ?1 AND page = ?2"
    };
    Ok(connection.execute(sql, params![document, page])? > 0)
}

/// Stores a normalized highlight. The same passage highlighted twice is kept once. Returns the stored
/// highlight and whether it is new.
pub fn add_highlight(
    connection: &Connection,
    document: &str,
    highlight: NewHighlight,
) -> Result<(Highlight, bool), LibraryError> {
    let rects = rects_json(&highlight.rects)?;
    let added = connection.execute(
        "INSERT OR IGNORE INTO highlights (document, page, rects, quote) VALUES (?1, ?2, ?3, ?4)",
        params![document, highlight.page, rects, highlight.quote],
    )? > 0;
    let existing = connection
        .query_row(
            "SELECT id, quote FROM highlights WHERE document = ?1 AND page = ?2 AND rects = ?3",
            params![document, highlight.page, rects],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (id, quote) = existing.ok_or(rusqlite::Error::QueryReturnedNoRows)?;
    Ok((
        Highlight {
            id,
            page: highlight.page,
            rects: highlight.rects,
            quote,
        },
        added,
    ))
}

pub fn remove_highlight(connection: &Connection, id: i64) -> Result<(), LibraryError> {
    connection.execute("DELETE FROM highlights WHERE id = ?1", [id])?;
    Ok(())
}

// The commands. Like the history's, they are not `async`: each is a few small SQLite statements, and
// running them in the order they arrive means that an add and a remove cannot overtake one another.
// The page sends a fingerprint it was given with the open document. It names no file, so the most a
// compromised page could do with another one is read or change marks, never touch the disk.

fn logged<T>(result: Result<T, LibraryError>) -> Result<T, ()> {
    result.map_err(|error| eprintln!("Bookmarks and highlights: {error}"))
}

fn checked(valid: bool) -> Result<(), ()> {
    if valid {
        Ok(())
    } else {
        eprintln!("Bookmarks and highlights: refused an invalid request");
        Err(())
    }
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned values"
)]
pub fn list_annotations(library: State<'_, Library>, document: String) -> Result<Annotations, ()> {
    checked(is_fingerprint(&document))?;
    logged(library.with_connection(|connection| list(connection, &document)))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned values"
)]
pub fn set_page_bookmark(
    library: State<'_, Library>,
    document: String,
    page: u32,
    bookmarked: bool,
) -> Result<(), ()> {
    checked(is_fingerprint(&document) && is_page(page))?;
    logged(library.with_connection(|connection| {
        set_bookmark(connection, &document, page, bookmarked).map(|_| ())
    }))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned values"
)]
pub fn create_highlight(
    library: State<'_, Library>,
    document: String,
    highlight: NewHighlight,
) -> Result<Highlight, ()> {
    checked(is_fingerprint(&document))?;
    let highlight = highlight
        .normalized()
        .ok_or_else(|| eprintln!("Bookmarks and highlights: refused an invalid highlight"))?;
    logged(library.with_connection(|connection| {
        add_highlight(connection, &document, highlight).map(|(stored, _)| stored)
    }))
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands owned values"
)]
pub fn delete_highlight(library: State<'_, Library>, id: i64) -> Result<(), ()> {
    logged(library.with_connection(|connection| remove_highlight(connection, id)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::in_memory;

    const DOC: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const OTHER: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    fn highlight(page: u32, y: f64) -> NewHighlight {
        NewHighlight {
            page,
            rects: vec![Rect {
                x: 10.0,
                y,
                width: 50.0,
                height: 12.0,
            }],
            quote: "a synthetic passage".into(),
        }
    }

    #[test]
    fn a_fingerprint_depends_only_on_the_contents() {
        assert_eq!(
            fingerprint(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(is_fingerprint(&fingerprint(b"")));
        assert!(!is_fingerprint("ABC"));
        assert!(!is_fingerprint(&DOC.to_uppercase()));
    }

    #[test]
    fn bookmarks_are_listed_in_page_order_once_each() {
        let connection = in_memory();

        assert!(set_bookmark(&connection, DOC, 9, true).expect("adds"));
        assert!(set_bookmark(&connection, DOC, 2, true).expect("adds"));
        assert!(!set_bookmark(&connection, DOC, 9, true).expect("already there"));
        set_bookmark(&connection, OTHER, 5, true).expect("adds");

        assert_eq!(list(&connection, DOC).expect("lists").bookmarks, [2, 9]);

        set_bookmark(&connection, DOC, 2, false).expect("removes");
        assert_eq!(list(&connection, DOC).expect("lists").bookmarks, [9]);
    }

    #[test]
    fn highlights_round_trip_in_page_order() {
        let connection = in_memory();
        let (later, _) = add_highlight(&connection, DOC, highlight(7, 20.0)).expect("adds");
        let (earlier, _) = add_highlight(&connection, DOC, highlight(2, 40.0)).expect("adds");

        let listed = list(&connection, DOC).expect("lists");

        assert_eq!(listed.highlights, [earlier, later]);
        assert_eq!(
            list(&connection, OTHER).expect("lists"),
            Annotations::default()
        );
    }

    #[test]
    fn the_same_passage_is_highlighted_once() {
        let connection = in_memory();
        let (first, added) = add_highlight(&connection, DOC, highlight(1, 20.0)).expect("adds");
        assert!(added);

        let (second, added) = add_highlight(&connection, DOC, highlight(1, 20.0)).expect("ok");

        assert!(!added);
        assert_eq!(second, first);
    }

    #[test]
    fn a_removed_highlight_is_gone() {
        let connection = in_memory();
        let (stored, _) = add_highlight(&connection, DOC, highlight(1, 20.0)).expect("adds");

        remove_highlight(&connection, stored.id).expect("removes");

        assert!(list(&connection, DOC).expect("lists").highlights.is_empty());
    }

    #[test]
    fn coordinates_are_rounded_and_long_quotes_cut_at_a_character() {
        let mut new = highlight(1, 20.004_9);
        new.quote = "आ".repeat(MAX_QUOTE_CHARS + 5);

        let normalized = new.normalized().expect("valid");

        assert!((normalized.rects[0].y - 20.0).abs() < f64::EPSILON);
        assert_eq!(normalized.quote.chars().count(), MAX_QUOTE_CHARS);
    }

    #[test]
    fn refuses_highlights_that_cannot_be_drawn() {
        let with = |change: fn(&mut NewHighlight)| {
            let mut new = highlight(1, 20.0);
            change(&mut new);
            new.normalized()
        };

        assert_eq!(with(|h| h.page = 0), None);
        assert_eq!(with(|h| h.page = MAX_PAGE + 1), None);
        assert_eq!(with(|h| h.rects.clear()), None);
        assert_eq!(with(|h| h.rects = vec![h.rects[0]; MAX_RECTS + 1]), None);
        assert_eq!(with(|h| h.rects[0].x = -1.0), None);
        assert_eq!(with(|h| h.rects[0].y = f64::NAN), None);
        assert_eq!(with(|h| h.rects[0].width = 0.001), None);
        assert_eq!(with(|h| h.rects[0].height = f64::INFINITY), None);
    }

    #[test]
    fn clearing_the_history_keeps_the_marks() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let library = Library::open(Ok::<_, String>(dir.path().join("library.sqlite3")));
        library
            .with_connection(|connection| set_bookmark(connection, DOC, 3, true))
            .expect("adds");

        library.clear().expect("clears");

        let marks = library.with_connection(|connection| list(connection, DOC));
        assert_eq!(marks.expect("lists").bookmarks, [3]);
    }
}
