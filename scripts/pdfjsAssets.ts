import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

const pdfjs = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));

/**
 * The files PDF.js loads on demand: fonts for documents that do not embed their own, character maps for
 * CJK text, and the JavaScript decoders for JBIG2 and JPEG 2000 images (common in scans). The
 * WebAssembly builds are left out because the content security policy does not allow them.
 */
function assets(): Map<string, string> {
  const wanted = {
    cmaps: () => true,
    standard_fonts: () => true,
    wasm: (name: string) => /^(LICENSE_.*(JBIG2|OPENJPEG)|.*_nowasm_fallback\.js)$/.test(name),
  };
  return new Map(
    Object.entries(wanted).flatMap(([folder, include]) =>
      readdirSync(join(pdfjs, folder))
        .filter(include)
        .map((name) => [`pdfjs/${folder}/${name}`, join(pdfjs, folder, name)] as const),
    ),
  );
}

/** Ships those files with the app under `pdfjs/`, both from the dev server and in the build. */
export function pdfjsAssets(): Plugin {
  const files = assets();
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? "").split("?")[0]?.slice(1) ?? "";
        const file = files.get(path);
        if (!file) {
          next();
          return;
        }
        if (file.endsWith(".js")) {
          response.setHeader("Content-Type", "text/javascript");
        }
        response.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, file] of files) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(file) });
      }
    },
  };
}
