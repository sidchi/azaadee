import { useState } from "react";
import {
  exportAnnotations,
  importAnnotations,
  TRANSFER_ERRORS,
  type TransferCount,
  type TransferError,
} from "./annotations";
import { useI18n } from "./i18n/I18n";

type Outcome =
  | { kind: "exported" | "imported"; count: TransferCount }
  | { kind: "failed"; error: TransferError };

function failure(error: unknown): Outcome {
  console.error("Could not transfer bookmarks and highlights", error);
  const known = TRANSFER_ERRORS.find((candidate) => candidate === error);
  return { kind: "failed", error: known ?? "unavailable" };
}

/** The buttons that write marks to a file and read them back, and what came of it. */
export function Transfer(props: {
  /** The document to export, or `null` for all of them. An import always adds everything in the file. */
  document: string | null;
  exportLabel: string;
  importLabel: string;
  onImported?: () => void;
}) {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const run = async (
    kind: "exported" | "imported",
    action: () => Promise<TransferCount | null>,
  ) => {
    setOutcome(null);
    try {
      const count = await action();
      if (count) {
        setOutcome({ kind, count });
        if (kind === "imported") {
          props.onImported?.();
        }
      }
    } catch (error) {
      setOutcome(failure(error));
    }
  };

  return (
    <div className="transfer">
      <button
        type="button"
        onClick={() => {
          void run("exported", () => exportAnnotations(props.document));
        }}
      >
        {props.exportLabel}
      </button>
      <button
        type="button"
        onClick={() => {
          void run("imported", importAnnotations);
        }}
      >
        {props.importLabel}
      </button>
      {outcome?.kind === "failed" ? (
        <p className="error" role="alert">
          {t.transferError[outcome.error]}
        </p>
      ) : (
        outcome && (
          <p role="status">{t[outcome.kind](outcome.count.bookmarks, outcome.count.highlights)}</p>
        )
      )}
    </div>
  );
}
