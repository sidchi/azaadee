import type { OutlineEntry } from "../pdf/pdfDocument";

interface OutlineProps {
  entries: readonly OutlineEntry[];
  onSelect: (page: number) => void;
}

/** The document's table of contents. Entries that point outside the document are shown but cannot be used. */
export function Outline({ entries, onSelect }: OutlineProps) {
  return (
    <nav className="outline" aria-label="Outline">
      <OutlineList entries={entries} onSelect={onSelect} />
    </nav>
  );
}

function OutlineList({ entries, onSelect }: OutlineProps) {
  return (
    <ul>
      {entries.map((entry, index) => (
        <li key={index}>
          <button
            type="button"
            disabled={entry.page === null}
            title={
              entry.page === null ? entry.title : `${entry.title} (page ${String(entry.page)})`
            }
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
