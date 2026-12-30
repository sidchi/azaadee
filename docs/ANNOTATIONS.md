# Bookmarks and highlights

## Using them

- **Bookmark** the page you are on with the toolbar button or `b`.
- **Highlight** selected text with the toolbar button or `h`. A selection that runs over two pages makes one
  highlight on each.
- **Marks** (`m`) lists both, jumps to their pages and removes them.

## Where they are kept

In the library database (`library.sqlite3` in the app's data directory), beside the reading history. **The
PDF is never written to**, so it stays byte for byte what you were sent, and read-only files can be marked.

A document is recognised by the SHA-256 of its contents, not by its path:

- Renaming, moving or copying a file keeps its marks.
- Editing a file, even by filling in a form in another app, makes it a different document, and it opens
  without the old marks. They are not deleted: the original contents show them again.
- Clearing the reading history, or a document dropping off it, leaves marks alone. They are your notes, not
  a trace of what you opened. They do include the highlighted text; remove a highlight to remove that.

A highlight is stored as rectangles in PDF units (1/72 inch, from the top-left corner of the page as
displayed) plus up to 2,000 characters of the text. It is therefore independent of zoom and window size,
and drawing it needs no text extraction.

## Export and import

The home screen exports everything; the Marks panel exports the open document only, which is the one to
use before sharing a file with someone. Import, from either place, **only adds**: nothing is overwritten or
removed, importing the same file twice changes nothing, and marks for documents you have not opened yet
appear when you open them.

```json
{
  "format": "azaadee-annotations",
  "version": 1,
  "documents": [
    {
      "fingerprint": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      "bookmarks": [1, 12],
      "highlights": [
        {
          "page": 3,
          "rects": [{ "x": 72.0, "y": 140.5, "width": 210.25, "height": 12.0 }],
          "quote": "a synthetic passage"
        }
      ]
    }
  ]
}
```

No file name or path is written. An imported file is untrusted input: it is limited to 20 MB, checked as a
whole before anything is stored (unknown fields, a bad fingerprint or an impossible rectangle reject it) and
applied in one transaction. A file with a higher `version` is refused with a request to update the app.
