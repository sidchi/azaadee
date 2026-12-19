/**
 * What the reader knows about the text on a page. Geometry is in PDF units (1/72 inch) measured from the
 * top-left corner of the page as displayed, so it does not depend on zoom.
 */

/** One piece of text as the PDF placed it: usually a word or a line, sometimes a single letter. */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** False for text set at an angle, where a part of the run cannot be told from its width alone. */
  horizontal: boolean;
  /** The PDF ended a line here, so a reader would see a space or a line break after it. */
  endsLine: boolean;
}

export interface PageText {
  runs: readonly TextRun[];
}

/** A rectangle in the same units as `TextRun`. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One line of a document's table of contents. `page` is null when it does not point inside the document. */
export interface OutlineEntry {
  title: string;
  page: number | null;
  children: OutlineEntry[];
}
