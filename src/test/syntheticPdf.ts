/** Builds small PDFs for tests, so that no real documents are needed in the repository. */

export interface SyntheticOutlineEntry {
  title: string;
  /** The page it points to, numbered from 1. Omit for an entry that points nowhere. */
  page?: number;
  /** Point at the page through a named destination instead of directly. */
  named?: boolean;
  children?: SyntheticOutlineEntry[];
}

export interface SyntheticOptions {
  pages?: number;
  encrypted?: boolean;
  /** Lines of text for each page, in the standard Helvetica font. Use plain ASCII. */
  text?: string[][];
  outline?: SyntheticOutlineEntry[];
}

const escapeText = (line: string) => line.replace(/[\\()]/g, (char) => `\\${char}`);

export function syntheticPdf(options: SyntheticOptions = {}): ArrayBuffer {
  const pages = options.pages ?? 1;
  const objects: string[] = [];
  const pageIds = Array.from({ length: pages }, (_, index) => 3 + index);
  let nextId = 3 + pages;
  const alloc = () => nextId++;
  const set = (id: number, body: string) => {
    objects[id - 1] = body;
  };

  const fontId = options.text ? alloc() : 0;
  if (options.text) {
    set(fontId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  }
  pageIds.forEach((id, index) => {
    let extra = "";
    const lines = options.text?.[index];
    if (lines) {
      const stream = lines
        .map(
          (line, row) => `BT /F1 12 Tf 20 ${String(260 - 20 * row)} Td (${escapeText(line)}) Tj ET`,
        )
        .join("\n");
      const contentId = alloc();
      set(contentId, `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`);
      extra = ` /Resources << /Font << /F1 ${String(fontId)} 0 R >> >> /Contents ${String(contentId)} 0 R`;
    }
    set(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300]${extra} >>`);
  });

  let catalogExtra = "";
  const named: string[] = [];
  const outline = options.outline;
  if (outline) {
    const rootId = alloc();
    // Each level's entries are linked as siblings under their parent.
    const build = (entries: SyntheticOutlineEntry[], parent: number): number[] => {
      const ids = entries.map(() => alloc());
      entries.forEach((entry, index) => {
        const fields = [`/Title (${escapeText(entry.title)})`, `/Parent ${String(parent)} 0 R`];
        const previous = ids[index - 1];
        const following = ids[index + 1];
        if (previous) fields.push(`/Prev ${String(previous)} 0 R`);
        if (following) fields.push(`/Next ${String(following)} 0 R`);
        if (entry.page) {
          const target = `${String(pageIds[entry.page - 1])} 0 R`;
          if (entry.named) {
            const name = `N${String(named.length)}`;
            named.push(`/${name} [${target} /Fit]`);
            fields.push(`/Dest /${name}`);
          } else {
            fields.push(`/Dest [${target} /Fit]`);
          }
        }
        const children = build(entry.children ?? [], ids[index] ?? 0);
        if (children.length) {
          fields.push(
            `/First ${String(children[0])} 0 R`,
            `/Last ${String(children.at(-1))} 0 R`,
            `/Count ${String(children.length)}`,
          );
        }
        set(ids[index] ?? 0, `<< ${fields.join(" ")} >>`);
      });
      return ids;
    };
    const top = build(outline, rootId);
    set(
      rootId,
      `<< /Type /Outlines /First ${String(top[0])} 0 R /Last ${String(top.at(-1))} 0 R /Count ${String(top.length)} >>`,
    );
    catalogExtra += ` /Outlines ${String(rootId)} 0 R`;
    if (named.length) {
      catalogExtra += ` /Dests << ${named.join(" ")} >>`;
    }
  }

  set(1, `<< /Type /Catalog /Pages 2 0 R${catalogExtra} >>`);
  set(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(" ")}] /Count ${String(pages)} >>`,
  );

  let trailer = "/Root 1 0 R";
  if (options.encrypted) {
    // A password handler whose check values match no password, which is how a reader without the
    // password sees any encrypted file.
    const check = "0".repeat(64);
    objects.push(`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${check}> /U <${check}> >>`);
    const id = "1".repeat(32);
    trailer += ` /Encrypt ${String(objects.length)} 0 R /ID [<${id}> <${id}>]`;
  }

  let body = "%PDF-1.7\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  const size = objects.length + 1;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
  body += `xref\n0 ${String(size)}\n0000000000 65535 f \n${entries.join("")}`;
  body += `trailer\n<< /Size ${String(size)} ${trailer} >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new TextEncoder().encode(body).buffer;
}
