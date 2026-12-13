import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Size } from './pdfLayout';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdf {
  id: string;
  doc: pdfjsLib.PDFDocumentProxy;
  fileName: string;
  pageCount: number;
  /** Original bytes, kept so the lesson can be saved / autosaved with the PDF inside */
  bytes: Uint8Array;
  /** Page sizes in PDF points (scale 1), index = pageNumber - 1 */
  sizes: Size[];
  pageCanvases: Map<number, HTMLCanvasElement>;
  pending: Map<number, Promise<HTMLCanvasElement>>;
  thumbnails: Map<number, string>;
}

/** Hi-res page canvases are ~10–16 MB each; keep only the most recent few in memory. */
const MAX_CACHED_PAGES = 10;

export async function loadPdfBytes(
  bytes: Uint8Array,
  fileName: string,
  id: string = crypto.randomUUID()
): Promise<LoadedPdf> {
  // pdf.js transfers (detaches) the buffer it is given, so hand it a copy.
  const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  const sizes: Size[] = await Promise.all(
    Array.from({ length: doc.numPages }, async (_, i) => {
      const page = await doc.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      return { w: vp.width, h: vp.height };
    })
  );
  return {
    id,
    doc,
    fileName,
    pageCount: doc.numPages,
    bytes,
    sizes,
    pageCanvases: new Map(),
    pending: new Map(),
    thumbnails: new Map(),
  };
}

export async function loadPdfFile(file: File): Promise<LoadedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return loadPdfBytes(bytes, file.name);
}

export function pageSize(pdf: LoadedPdf | undefined, pageNumber: number): Size {
  return pdf?.sizes[pageNumber - 1] ?? { w: 595, h: 842 };
}

function touch(pdf: LoadedPdf, pageNumber: number, canvas: HTMLCanvasElement) {
  pdf.pageCanvases.delete(pageNumber);
  pdf.pageCanvases.set(pageNumber, canvas);
  while (pdf.pageCanvases.size > MAX_CACHED_PAGES) {
    const oldest = pdf.pageCanvases.keys().next().value as number;
    const c = pdf.pageCanvases.get(oldest);
    pdf.pageCanvases.delete(oldest);
    if (c) {
      // Release GPU / bitmap memory right away
      c.width = 0;
      c.height = 0;
    }
  }
}

export function getCachedPageCanvas(pdf: LoadedPdf, pageNumber: number): HTMLCanvasElement | null {
  const c = pdf.pageCanvases.get(pageNumber);
  if (c) touch(pdf, pageNumber, c);
  return c ?? null;
}

/**
 * Renders a PDF page at studio resolution (long edge ≈ 2400px) so 1080p–4K recordings stay sharp.
 * Concurrent requests for the same page share one render.
 */
export function renderPdfPageToCanvas(
  pdf: LoadedPdf,
  pageNumber: number,
  targetLongEdge = 2400
): Promise<HTMLCanvasElement> {
  const cached = getCachedPageCanvas(pdf, pageNumber);
  if (cached) return Promise.resolve(cached);
  const inflight = pdf.pending.get(pageNumber);
  if (inflight) return inflight;

  const job = (async () => {
    const page = await pdf.doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const longEdge = Math.max(base.width, base.height);
    const scale = Math.min(3.5, Math.max(1.2, targetLongEdge / longEdge));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Failed to create 2D context for PDF page');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    touch(pdf, pageNumber, canvas);
    return canvas;
  })();

  pdf.pending.set(pageNumber, job);
  job.finally(() => pdf.pending.delete(pageNumber)).catch(() => {});
  return job;
}

/** Warm neighbouring pages when the browser is idle so page turns don't stall. */
export function prefetchPages(pdf: LoadedPdf, pageNumbers: number[]) {
  const todo = pageNumbers.filter(
    (n) => n >= 1 && n <= pdf.pageCount && !pdf.pageCanvases.has(n) && !pdf.pending.has(n)
  );
  if (!todo.length) return;
  const idle =
    (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
  let i = 0;
  const step = () => {
    const n = todo[i++];
    if (n === undefined) return;
    renderPdfPageToCanvas(pdf, n)
      .catch(() => {})
      .finally(() => idle(step, { timeout: 800 }));
  };
  idle(step, { timeout: 800 });
}

/** Lightweight data-URL thumbnail for the page strip. */
export async function renderPdfThumbnail(pdf: LoadedPdf, pageNumber: number): Promise<string> {
  const cached = pdf.thumbnails.get(pageNumber);
  if (cached) return cached;
  const page = await pdf.doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = 240 / Math.max(base.width, base.height);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const url = canvas.toDataURL('image/jpeg', 0.78);
  pdf.thumbnails.set(pageNumber, url);
  return url;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(out);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
