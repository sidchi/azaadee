import { memo, useState } from "react";
import type { Highlight } from "../annotations";
import type { PdfDocument } from "../pdf/pdfDocument";
import type { Match } from "../search/find";
import { PageCanvas } from "./PageCanvas";
import { TextLayer } from "./TextLayer";

interface PageViewProps {
  document: PdfDocument;
  page: number;
  pageCount: number;
  top: number;
  left: number;
  width: number;
  height: number;
  ready: boolean;
  /** Search matches on this page, and the selected one if it is here. */
  matches?: readonly Match[];
  selected?: Match;
  /** The reader's own highlights on this page. */
  highlights?: readonly Highlight[];
  /** CSS pixels per PDF unit, to place the highlights. */
  scale: number;
}

/**
 * One page in the scroll. It is mounted only while it is near the viewport, so a page that failed to draw
 * gets a fresh try when the reader scrolls back to it.
 */
export const PageView = memo(function PageView(props: PageViewProps) {
  const { page, top, left, width, height, matches, selected, scale } = props;
  const [failed, setFailed] = useState(false);

  return (
    <div className="page-slot" data-page={page} style={{ top, left, width, height }}>
      {failed && <p role="alert">Page {page} is damaged and cannot be displayed.</p>}
      <PageCanvas
        document={props.document}
        page={page}
        pageCount={props.pageCount}
        width={width}
        ready={props.ready}
        onError={() => {
          setFailed(true);
        }}
      />
      {props.highlights?.map((highlight) =>
        highlight.rects.map((rect, index) => (
          <div
            key={`${String(highlight.id)}-${String(index)}`}
            className="mark"
            aria-hidden="true"
            style={{
              left: rect.x * scale,
              top: rect.y * scale,
              width: rect.width * scale,
              height: rect.height * scale,
            }}
          />
        )),
      )}
      {matches?.map((match) =>
        match.rects.map((rect, index) => (
          <div
            key={`${String(match.start)}-${String(index)}`}
            className="highlight"
            data-selected={match === selected ? "true" : undefined}
            aria-hidden="true"
            style={{
              left: rect.x * scale,
              top: rect.y * scale,
              width: rect.width * scale,
              height: rect.height * scale,
            }}
          />
        )),
      )}
      <TextLayer document={props.document} page={page} width={width} ready={props.ready} />
    </div>
  );
});
