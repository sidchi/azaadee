import { useEffect, useState } from "react";
import { fetchAppInfo, type AppInfo } from "./appInfo";

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    // The version line is a nicety: if it cannot be read, the app is still usable without it.
    fetchAppInfo().then(setInfo, (error: unknown) => {
      console.error("Could not read app info", error);
    });
  }, []);

  return (
    <div className="home">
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
        <p className="status">Opening PDF files is coming next.</p>
      </main>
      {info && (
        <footer>
          {info.name} {info.version} · {info.os}
        </footer>
      )}
    </div>
  );
}
