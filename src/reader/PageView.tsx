import { memo, useState } from "react";
import type { PdfDocument } from "../pdf/pdfDocument";
import { PageCanvas } from "./PageCanvas";

interface PageViewProps {
  document: PdfDocument;
  page: number;
  pageCount: number;
  top: number;
  left: number;
  width: number;
  height: number;
  ready: boolean;
}

/**
 * One page in the scroll. It is mounted only while it is near the viewport, so a page that failed to draw
 * gets a fresh try when the reader scrolls back to it.
 */
export const PageView = memo(function PageView(props: PageViewProps) {
  const { page, top, left, width, height } = props;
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
    </div>
  );
});
