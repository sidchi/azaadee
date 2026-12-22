import { useEffect, useState } from "react";
import { useI18n } from "./i18n/I18n";
import { clearHistory, recentDocuments, removeRecent, type RecentDocument } from "./library";

/**
 * The reading history, on the home screen. Shows nothing while it is empty or if it cannot be read: the
 * history is a convenience, and opening files works without it.
 */
export function Recents({ onOpen }: { onOpen: (entry: RecentDocument) => void }) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<readonly RecentDocument[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<"remove" | "clear" | null>(null);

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
      setError("remove");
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
      setError("clear");
    }
    setConfirming(false);
  };

  if (entries.length === 0) {
    return null;
  }

  return (
    <section className="recents" aria-labelledby="recents-heading">
      <h2 id="recents-heading">{t.recent}</h2>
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
              <span className="recent-page">{t.recentPage(entry.page, entry.pageCount)}</span>
            </button>
            <button
              type="button"
              aria-label={t.removeRecent(entry.name)}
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
        <div className="recents-confirm" role="group" aria-label={t.clearHistoryGroup}>
          <p>{t.clearHistoryPrompt}</p>
          <button
            type="button"
            onClick={() => {
              void clear();
            }}
          >
            {t.clearHistoryConfirm}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              setConfirming(false);
            }}
          >
            {t.cancel}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t.clearHistoryStart}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error === "remove" ? t.removeRecentFailed : t.clearHistoryFailed}
        </p>
      )}
    </section>
  );
}
