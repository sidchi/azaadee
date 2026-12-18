import { useEffect, useState } from "react";
import { clearHistory, recentDocuments, removeRecent, type RecentDocument } from "./library";

/**
 * The reading history, on the home screen. Shows nothing while it is empty or if it cannot be read: the
 * history is a convenience, and opening files works without it.
 */
export function Recents({ onOpen }: { onOpen: (entry: RecentDocument) => void }) {
  const [entries, setEntries] = useState<readonly RecentDocument[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    recentDocuments().then(
      (loaded) => {
        if (current) {
          setEntries(loaded);
        }
      },
      (failure: unknown) => {
        console.error("Could not read the reading history", failure);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const remove = async (id: number) => {
    setError(null);
    try {
      await removeRecent(id);
      setEntries((shown) => shown.filter((entry) => entry.id !== id));
    } catch (failure) {
      console.error("Could not remove a history entry", failure);
      setError("That document could not be removed from the list. Try again.");
    }
  };

  // Only say the history is gone once it is: this is the one place where optimism would mislead.
  const clear = async () => {
    setError(null);
    try {
      await clearHistory();
      setEntries([]);
    } catch (failure) {
      console.error("Could not clear the reading history", failure);
      setError("The history could not be cleared. Try again.");
    }
    setConfirming(false);
  };

  if (entries.length === 0) {
    return null;
  }

  return (
    <section className="recents" aria-labelledby="recents-heading">
      <h2 id="recents-heading">Recent</h2>
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="recent"
              onClick={() => {
                onOpen(entry);
              }}
            >
              <span className="recent-name">{entry.name}</span>
              <span className="recent-page">
                Page {entry.page} of {entry.pageCount}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Remove ${entry.name} from recent documents`}
              onClick={() => {
                void remove(entry.id);
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {confirming ? (
        <div className="recents-confirm" role="group" aria-label="Clear history">
          <p>Forget all recent documents and your place in them? Your files are not deleted.</p>
          <button
            type="button"
            onClick={() => {
              void clear();
            }}
          >
            Clear history
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              setConfirming(false);
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Clear history…
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
