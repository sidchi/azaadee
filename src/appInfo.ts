import { invoke, isTauri } from "@tauri-apps/api/core";

/** What the Rust side knows about the running app. Mirrors `AppInfo` in `src-tauri/src/lib.rs`. */
export interface AppInfo {
  name: string;
  version: string;
  os: string;
}

/** Asks the Rust side about the app; `null` when the UI runs in a plain browser (`npm run dev`). */
export async function fetchAppInfo(): Promise<AppInfo | null> {
  return isTauri() ? invoke<AppInfo>("app_info") : null;
}
