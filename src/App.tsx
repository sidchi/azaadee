import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useI18n } from "./i18n/I18n";
import { LanguageSwitcher } from "./i18n/LanguageSwitcher";
import { describeError } from "./messages";
import { fetchAppInfo, type AppInfo } from "./appInfo";
import { Reader } from "./Reader";
import { Recents } from "./Recents";
import { Transfer } from "./Transfer";
import { useAnnotations } from "./useAnnotations";
import { useOpenDocument, type Open } from "./useOpenDocument";
import { useReadingPosition } from "./useReadingPosition";

/** The reader, with the place and the marks it keeps. Keyed by document, so each has its own. */
function Reading(props: { current: Open; onOpen: () => void; onClose: () => void }) {
  const { current } = props;
  const onPageChange = useReadingPosition(current.historyId, current.initialPage);
  const marks = useAnnotations(current.fingerprint);
  return (
    <Reader
      name={current.name}
      document={current.document}
      initialPage={current.initialPage}
      onPageChange={onPageChange}
      marks={marks}
      onOpen={props.onOpen}
      onClose={props.onClose}
    />
  );
}

export function App() {
  const { t } = useI18n();
  const [info, setInfo] = useState<AppInfo | null>(null);

  // Opening files needs the Rust side, so a plain browser only shows the home screen.
  const native = isTauri();
  const { current, loading, error, dragging, open, reopen, close } = useOpenDocument(native);

  useEffect(() => {
    // The version line is a nicety: if it cannot be read, the app is still usable without it.
    fetchAppInfo().then(setInfo, (error: unknown) => {
      console.error("Could not read app info", error);
    });
  }, []);

  const openFile = () => {
    void open();
  };
  // Present in both views, so that screen readers are told about changes.
  const notices = (
    <>
      <p className="status" role="status">
        {loading ? t.opening : dragging ? t.dropToOpen : ""}
      </p>
      {error && (
        <p className="error" role="alert">
          {describeError(t, error.failure, error.name)}
        </p>
      )}
    </>
  );

  if (current) {
    return (
      <div className={dragging ? "app dragging" : "app"}>
        {notices}
        <Reading key={current.id} current={current} onOpen={openFile} onClose={close} />
      </div>
    );
  }

  return (
    <div className={dragging ? "home dragging" : "home"}>
      <main>
        <h1>
          Azaadee <span lang="hi">आज़ादी</span>
        </h1>
        <p className="tagline">{t.tagline}</p>
        <ul className="promises">
          <li>{t.promiseNoAds}</li>
          <li>{t.promiseNoAccount}</li>
          <li>{t.promiseOnDevice}</li>
        </ul>
        {native ? (
          <>
            <button type="button" className="primary" onClick={openFile}>
              {t.openPdf}
            </button>
            <p className="hint">{t.dragHint}</p>
            <Recents
              onOpen={(entry) => {
                void reopen(entry);
              }}
            />
            <Transfer
              document={null}
              exportLabel={t.exportAllMarks}
              importLabel={t.importAllMarks}
            />
          </>
        ) : (
          <p className="hint">{t.desktopOnly}</p>
        )}
        {notices}
        <LanguageSwitcher />
      </main>
      {info && (
        <footer>
          {info.name} {info.version} · {info.os}
        </footer>
      )}
    </div>
  );
}
