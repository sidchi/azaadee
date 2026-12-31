import { useI18n } from "../i18n/I18n";
import { Transfer } from "../Transfer";
import type { Marks } from "../useAnnotations";

/** The side panel listing the document's bookmarks and highlights. */
export function MarksPanel({
  marks,
  onSelect,
}: {
  marks: Marks;
  onSelect: (page: number) => void;
}) {
  const { t } = useI18n();
  return (
    <aside className="marks" aria-label={t.marksPanel}>
      <h2>{t.bookmarksHeading}</h2>
      {marks.bookmarks.length === 0 ? (
        <p>{t.noBookmarks}</p>
      ) : (
        <ul>
          {marks.bookmarks.map((page) => (
            <li key={page}>
              <button
                type="button"
                className="mark-entry"
                onClick={() => {
                  onSelect(page);
                }}
              >
                {t.markPage(page)}
              </button>
              <button
                type="button"
                aria-label={t.removeBookmark(page)}
                onClick={() => {
                  marks.toggleBookmark(page);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <h2>{t.highlightsHeading}</h2>
      {marks.highlights.length === 0 ? (
        <p>{t.noHighlights}</p>
      ) : (
        <ul>
          {marks.highlights.map((highlight) => (
            <li key={highlight.id}>
              <button
                type="button"
                className="mark-entry"
                onClick={() => {
                  onSelect(highlight.page);
                }}
              >
                <q>{highlight.quote}</q> <span>{t.markPage(highlight.page)}</span>
              </button>
              <button
                type="button"
                aria-label={t.removeHighlight(highlight.quote, highlight.page)}
                onClick={() => {
                  marks.removeHighlight(highlight.id);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <Transfer
        document={marks.fingerprint}
        exportLabel={t.exportMarks}
        importLabel={t.importMarks}
        onImported={marks.reload}
      />
    </aside>
  );
}
