import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { fetchAppInfo, type AppInfo } from "./appInfo";
import { Reader } from "./Reader";
import { useOpenDocument } from "./useOpenDocument";

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  // Opening files needs the Rust side, so a plain browser only shows the home screen.
  const native = isTauri();
  const { current, loading, error, dragging, open, close } = useOpenDocument(native);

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
        {loading ? "Opening…" : dragging ? "Drop the PDF to open it" : ""}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );

  if (current) {
    return (
      <div className={dragging ? "app dragging" : "app"}>
        {notices}
        <Reader
          key={current.id}
          name={current.name}
          document={current.document}
          onOpen={openFile}
          onClose={close}
        />
      </div>
    );
  }

  return (
    <div className={dragging ? "home dragging" : "home"}>
      <main>
        <h1>
          Azaadee <span lang="hi">आज़ादी</span>
        </h1>
        <p className="tagline">A free document reader that works offline.</p>
        <ul className="promises">
          <li>No ads</li>
          <li>No account</li>
          <li>Your documents stay on your device</li>
        </ul>
        {native ? (
          <>
            <button type="button" className="primary" onClick={openFile}>
              Open a PDF
            </button>
            <p className="hint">or drag one onto this window</p>
          </>
        ) : (
          <p className="hint">Run the desktop app to open files.</p>
        )}
        {notices}
      </main>
      {info && (
        <footer>
          {info.name} {info.version} · {info.os}
        </footer>
      )}
    </div>
  );
}
