/**
 * Crash-safe autosave in IndexedDB: the lesson (pages, annotations, notes) and the PDF bytes,
 * so closing the app, a reload or a crash never loses a prepared lesson.
 */
import type { LowerThirdConfig, LessonPage, PdfLayoutMode } from '../types';

const DB_NAME = 'lessonboard';
const STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
function db() {
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
}

async function put(key: string, value: unknown) {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function get<T>(key: string): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function del(key: string) {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export interface AutosaveSnapshot {
  lessonTitle: string;
  lowerThird: LowerThirdConfig;
  pdfLayout: PdfLayoutMode;
  activePageIndex: number;
  pages: Array<Omit<LessonPage, 'history' | 'historyIndex'>>;
  pdfs: { id: string; fileName: string }[];
  savedAt: number;
}

export async function saveSnapshot(
  snap: AutosaveSnapshot,
  pdfBytes: { id: string; bytes: Uint8Array }[]
) {
  const existing = (await get<string[]>('pdf-ids')) ?? [];
  for (const p of pdfBytes) {
    if (!existing.includes(p.id)) await put(`pdf:${p.id}`, p.bytes);
  }
  const keep = new Set(pdfBytes.map((p) => p.id));
  for (const id of existing) {
    if (!keep.has(id)) await del(`pdf:${id}`);
  }
  await put('pdf-ids', [...keep]);
  await put('lesson', snap);
}

export async function loadSnapshot(): Promise<{
  snap: AutosaveSnapshot;
  pdfBytes: Record<string, Uint8Array>;
} | null> {
  try {
    const snap = await get<AutosaveSnapshot>('lesson');
    if (!snap || !Array.isArray(snap.pages)) return null;
    const pdfBytes: Record<string, Uint8Array> = {};
    for (const p of snap.pdfs || []) {
      const bytes = await get<Uint8Array>(`pdf:${p.id}`);
      if (bytes) pdfBytes[p.id] = bytes;
    }
    return { snap, pdfBytes };
  } catch {
    return null;
  }
}
