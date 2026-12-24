import { useI18n } from "../i18n/I18n";
import type { OutlineEntry } from "../pdf/pdfDocument";

interface OutlineProps {
  entries: readonly OutlineEntry[];
  onSelect: (page: number) => void;
}

/** The document's table of contents. Entries that point outside the document are shown but cannot be used. */
export function Outline({ entries, onSelect }: OutlineProps) {
  const { t } = useI18n();
  return (
    <nav className="outline" aria-label={t.outline}>
      <OutlineList entries={entries} onSelect={onSelect} />
    </nav>
  );
}

function OutlineList({ entries, onSelect }: OutlineProps) {
  const { t } = useI18n();
  return (
    <ul>
      {entries.map((entry, index) => (
        <li key={index}>
          <button
            type="button"
            disabled={entry.page === null}
            title={entry.page === null ? entry.title : t.outlineEntry(entry.title, entry.page)}
            onClick={() => {
              if (entry.page !== null) {
                onSelect(entry.page);
              }
            }}
          >
            {entry.title}
          </button>
          {entry.children.length > 0 && (
            <OutlineList entries={entry.children} onSelect={onSelect} />
          )}
        </li>
      ))}
    </ul>
  );
}
