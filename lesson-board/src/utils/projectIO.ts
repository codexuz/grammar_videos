import { LessonPage, LowerThirdConfig, PdfLayoutMode } from '../types';
import { base64ToBytes, bytesToBase64, LoadedPdf } from './pdfEngine';
import { saveBlobAs } from './platform';

export interface SerializedLessonProject {
  version: 1 | 2;
  lessonTitle: string;
  lowerThird: LowerThirdConfig;
  pdfLayout?: PdfLayoutMode;
  pages: Array<{
    id: string;
    kind: 'blank' | 'pdf' | 'image';
    label: string;
    pdfId?: string;
    pdfPageNumber?: number;
    pdfPageNumber2?: number;
    imageSrc?: string;
    background: LessonPage['background'];
    items: LessonPage['items'];
    speakerNotes: string;
  }>;
  /** v2: PDFs travel inside the lesson file so it opens anywhere */
  pdfs?: { id: string; fileName: string; data: string }[];
}

export function safeFileName(name: string, fallback = 'lesson'): string {
  // Keep letters in any script (Uzbek Cyrillic / Latin), drop characters Windows rejects.
  const cleaned = (name || fallback).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();
  return cleaned.slice(0, 80) || fallback;
}

export async function exportProjectJson(
  lessonTitle: string,
  lowerThird: LowerThirdConfig,
  pdfLayout: PdfLayoutMode,
  pages: LessonPage[],
  pdfs: LoadedPdf[]
): Promise<string | null> {
  const used = new Set(pages.map((p) => p.pdfId).filter(Boolean));
  const payload: SerializedLessonProject = {
    version: 2,
    lessonTitle,
    lowerThird,
    pdfLayout,
    pages: pages.map((p) => ({
      id: p.id,
      kind: p.kind,
      label: p.label,
      pdfId: p.pdfId,
      pdfPageNumber: p.pdfPageNumber,
      pdfPageNumber2: p.pdfPageNumber2,
      imageSrc: p.imageSrc,
      background: p.background,
      items: p.items,
      speakerNotes: p.speakerNotes,
    })),
    pdfs: pdfs
      .filter((d) => used.has(d.id))
      .map((d) => ({ id: d.id, fileName: d.fileName, data: bytesToBase64(d.bytes) })),
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  return saveBlobAs(blob, `${safeFileName(lessonTitle)}.lesson.json`, [
    { name: 'LessonBoard lesson', extensions: ['json'] },
  ]);
}

export async function importProjectJson(file: File): Promise<{
  project: SerializedLessonProject;
  pdfBytes: { id: string; fileName: string; bytes: Uint8Array }[];
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as SerializedLessonProject;
  if (!parsed || !Array.isArray(parsed.pages)) {
    throw new Error('Invalid lesson project file');
  }
  const pdfBytes = (parsed.pdfs || []).map((p) => ({
    id: p.id,
    fileName: p.fileName,
    bytes: base64ToBytes(p.data),
  }));
  return { project: parsed, pdfBytes };
}
