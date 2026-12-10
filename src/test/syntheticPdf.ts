/** Builds small PDFs for tests, so that no real documents are needed in the repository. */

export function syntheticPdf(options: { pages?: number; encrypted?: boolean } = {}): ArrayBuffer {
  const pages = options.pages ?? 1;
  const pageIds = Array.from({ length: pages }, (_, index) => 3 + index);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(" ")}] /Count ${String(pages)} >>`,
    ...pageIds.map(() => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] >>"),
  ];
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
