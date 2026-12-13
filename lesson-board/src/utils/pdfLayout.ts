import {
  AnnotationItem,
  LessonPage,
  PdfLayoutMode,
  Point,
  STAGE_HEIGHT,
  STAGE_WIDTH,
} from '../types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

const PAD = 28;
const GAP = 20;

/** Where one page, or two side-by-side pages, sit on the 1920×1080 stage. */
export function layoutPages(sizes: Size[]): Rect[] {
  const availW = STAGE_WIDTH - PAD * 2;
  const availH = STAGE_HEIGHT - PAD * 2;
  if (sizes.length === 0) return [];
  if (sizes.length === 1) {
    const { w, h } = sizes[0];
    if (w <= 0 || h <= 0) return [{ x: PAD, y: PAD, w: availW, h: availH }];
    const s = Math.min(availW / w, availH / h);
    const dw = w * s;
    const dh = h * s;
    return [{ x: (STAGE_WIDTH - dw) / 2, y: (STAGE_HEIGHT - dh) / 2, w: dw, h: dh }];
  }
  // Two pages: same height, centered as a pair.
  const [a, b] = sizes;
  const ra = a.w / Math.max(1, a.h);
  const rb = b.w / Math.max(1, b.h);
  const H = Math.min(availH, (availW - GAP) / (ra + rb));
  const wa = ra * H;
  const wb = rb * H;
  const total = wa + GAP + wb;
  const x0 = (STAGE_WIDTH - total) / 2;
  const y0 = (STAGE_HEIGHT - H) / 2;
  return [
    { x: x0, y: y0, w: wa, h: H },
    { x: x0 + wa + GAP, y: y0, w: wb, h: H },
  ];
}

/** Map an annotation from one rect's coordinate space into another's. */
export function transformItem(item: AnnotationItem, from: Rect, to: Rect): AnnotationItem {
  const s = to.w / Math.max(1e-6, from.w);
  const mp = (p: Point): Point => ({ x: to.x + (p.x - from.x) * s, y: to.y + (p.y - from.y) * s });
  switch (item.type) {
    case 'pen':
    case 'highlighter':
      return { ...item, points: item.points.map(mp), width: item.width * s };
    case 'line':
    case 'arrow':
    case 'doubleArrow':
    case 'rect':
    case 'ellipse':
    case 'callout': {
      const p1 = mp({ x: item.x1, y: item.y1 });
      const p2 = mp({ x: item.x2, y: item.y2 });
      return { ...item, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, strokeWidth: item.strokeWidth * s };
    }
    case 'text': {
      const p = mp(item);
      return { ...item, x: p.x, y: p.y, width: item.width * s, fontSize: Math.max(10, item.fontSize * s) };
    }
    case 'sticky':
    case 'image': {
      const p = mp(item);
      return { ...item, x: p.x, y: p.y, width: item.width * s, height: item.height * s };
    }
    case 'badge': {
      const p = mp(item);
      return { ...item, x: p.x, y: p.y, radius: Math.max(10, item.radius * s) };
    }
  }
}

function itemCenterX(item: AnnotationItem): number {
  switch (item.type) {
    case 'pen':
    case 'highlighter': {
      if (!item.points.length) return 0;
      let sum = 0;
      for (const p of item.points) sum += p.x;
      return sum / item.points.length;
    }
    case 'line':
    case 'arrow':
    case 'doubleArrow':
    case 'rect':
    case 'ellipse':
    case 'callout':
      return (item.x1 + item.x2) / 2;
    case 'sticky':
    case 'image':
      return item.x + item.width / 2;
    case 'text':
      return item.x + item.width / 2;
    case 'badge':
      return item.x;
  }
}

export type PageSizeLookup = (pdfId: string, pageNumber: number) => Size;

function freshHistory(p: LessonPage): LessonPage {
  return { ...p, history: [p.items], historyIndex: 0 };
}

/** Split any two-page spreads back into single pages, moving annotations to the page they sit on. */
function explode(pages: LessonPage[], sizeOf: PageSizeLookup): LessonPage[] {
  const out: LessonPage[] = [];
  for (const p of pages) {
    if (p.kind !== 'pdf' || !p.pdfId || !p.pdfPageNumber || !p.pdfPageNumber2) {
      out.push(p);
      continue;
    }
    const sa = sizeOf(p.pdfId, p.pdfPageNumber);
    const sb = sizeOf(p.pdfId, p.pdfPageNumber2);
    const [ra, rb] = layoutPages([sa, sb]);
    const [singleA] = layoutPages([sa]);
    const [singleB] = layoutPages([sb]);
    const divider = (ra.x + ra.w + rb.x) / 2;
    const left: AnnotationItem[] = [];
    const right: AnnotationItem[] = [];
    for (const it of p.items) {
      if (itemCenterX(it) <= divider) left.push(transformItem(it, ra, singleA));
      else right.push(transformItem(it, rb, singleB));
    }
    const [notesA, notesB] = splitNotes(p.speakerNotes);
    out.push(
      freshHistory({
        ...p,
        label: `PDF p.${p.pdfPageNumber}`,
        pdfPageNumber2: undefined,
        items: left,
        speakerNotes: notesA,
      }),
      freshHistory({
        ...p,
        id: crypto.randomUUID(),
        label: `PDF p.${p.pdfPageNumber2}`,
        pdfPageNumber: p.pdfPageNumber2,
        pdfPageNumber2: undefined,
        items: right,
        speakerNotes: notesB,
      })
    );
  }
  return out;
}

const NOTES_SEP = '\n\n— next page —\n\n';

function splitNotes(notes: string): [string, string] {
  const idx = notes.indexOf(NOTES_SEP);
  if (idx < 0) return [notes, ''];
  return [notes.slice(0, idx), notes.slice(idx + NOTES_SEP.length)];
}

function joinNotes(a: string, b: string): string {
  if (!b.trim()) return a;
  return `${a}${NOTES_SEP}${b}`;
}

/**
 * Re-group the lesson's PDF pages for the chosen layout.
 * Non-PDF pages (whiteboards, images) stay where they are and break up spreads.
 */
export function regroupPages(
  pages: LessonPage[],
  mode: PdfLayoutMode,
  sizeOf: PageSizeLookup
): LessonPage[] {
  const singles = explode(pages, sizeOf);
  if (mode === 'single') return singles;

  const out: LessonPage[] = [];
  let i = 0;
  while (i < singles.length) {
    const a = singles[i];
    const b = singles[i + 1];
    const aIsPdf = a.kind === 'pdf' && a.pdfId && a.pdfPageNumber;
    const coverAlone = mode === 'spread-cover' && a.pdfPageNumber === 1;
    const canPair =
      aIsPdf &&
      !coverAlone &&
      b &&
      b.kind === 'pdf' &&
      b.pdfId === a.pdfId &&
      b.pdfPageNumber === (a.pdfPageNumber as number) + 1;

    if (!canPair) {
      out.push(a);
      i += 1;
      continue;
    }

    const sa = sizeOf(a.pdfId!, a.pdfPageNumber!);
    const sb = sizeOf(b!.pdfId!, b!.pdfPageNumber!);
    const [singleA] = layoutPages([sa]);
    const [singleB] = layoutPages([sb]);
    const [ra, rb] = layoutPages([sa, sb]);
    const items = [
      ...a.items.map((it) => transformItem(it, singleA, ra)),
      ...b!.items.map((it) => transformItem(it, singleB, rb)),
    ];
    out.push(
      freshHistory({
        ...a,
        label: `PDF p.${a.pdfPageNumber}–${b!.pdfPageNumber}`,
        pdfPageNumber2: b!.pdfPageNumber,
        items,
        speakerNotes: joinNotes(a.speakerNotes, b!.speakerNotes),
      })
    );
    i += 2;
  }
  return out;
}
