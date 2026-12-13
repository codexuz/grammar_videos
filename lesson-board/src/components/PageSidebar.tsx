import React, { useEffect, useRef, useState } from 'react';
import { Copy, FilePlus2, GripVertical, Plus, Trash2 } from 'lucide-react';
import { BoardBackground, LessonPage } from '../types';

export type DropPlacement = 'before' | 'after' | 'onto';

interface PageSidebarProps {
  pages: LessonPage[];
  activePageIndex: number;
  width: number;
  thumbFor: (pdfId: string, pageNumber: number) => string | undefined;
  requestThumb: (pdfId: string, pageNumber: number) => void;
  onSelectPage: (index: number) => void;
  onInsertBlankAfter: (index: number) => void;
  onDuplicatePage: (index: number) => void;
  onDeletePage: (index: number) => void;
  /** `to` is the insertion index in the current list (0..length) */
  onMovePage: (from: number, to: number) => void;
  onDropFiles: (files: File[], index: number, placement: DropPlacement) => void;
}

const BG_PREVIEW: Record<BoardBackground, string> = {
  white: '#ffffff',
  cream: '#faf6ee',
  dark: '#0f172a',
  chalk: '#133126',
  'dot-grid': '#f8fafc',
  'square-grid': '#f8fafc',
  lined: '#fffdf8',
};

const PAGE_MIME = 'application/x-lessonboard-page';

const PdfThumb: React.FC<{
  pdfId: string;
  page: number;
  src?: string;
  request: (pdfId: string, n: number) => void;
}> = ({ pdfId, page, src, request }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (src || !ref.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          request(pdfId, page);
          io.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [pdfId, page, src, request]);
  return (
    <div ref={ref} className="thumb-sheet">
      {src ? <img src={src} alt="" draggable={false} /> : <span className="thumb-skeleton" />}
    </div>
  );
};

export const PageSidebar: React.FC<PageSidebarProps> = ({
  pages,
  activePageIndex,
  width,
  thumbFor,
  requestThumb,
  onSelectPage,
  onInsertBlankAfter,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onDropFiles,
}) => {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<{ index: number; placement: DropPlacement } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Keep the active page visible when it changes from the keyboard
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activePageIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activePageIndex]);

  const placementFor = (e: React.DragEvent, el: HTMLElement, allowOnto: boolean): DropPlacement => {
    const r = el.getBoundingClientRect();
    const t = (e.clientY - r.top) / r.height;
    if (allowOnto && t > 0.28 && t < 0.72) return 'onto';
    return t < 0.5 ? 'before' : 'after';
  };

  const isPageDrag = (e: React.DragEvent) => e.dataTransfer.types.includes(PAGE_MIME);
  const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  const finishDrag = () => {
    setDragFrom(null);
    setDropHint(null);
  };

  return (
    <aside className="pages-sidebar" style={{ width }} aria-label="Pages">
      <div className="sidebar-header">
        <span>
          Pages <span className="count">{pages.length}</span>
        </span>
        <button
          className="mini-icon-btn"
          onClick={() => onInsertBlankAfter(activePageIndex)}
          title="Add a blank board after this page"
          aria-label="Add blank board"
        >
          <Plus size={15} />
        </button>
      </div>

      <div
        ref={listRef}
        className="pages-list"
        onDragOver={(e) => {
          if (!isFileDrag(e) && !isPageDrag(e)) return;
          // Dropping on empty space below the last card appends
          if (e.target === e.currentTarget) {
            e.preventDefault();
            setDropHint({ index: pages.length - 1, placement: 'after' });
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropHint(null);
        }}
        onDrop={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          e.stopPropagation();
          if (isPageDrag(e) && dragFrom !== null) onMovePage(dragFrom, pages.length);
          else if (e.dataTransfer.files.length) onDropFiles([...e.dataTransfer.files], pages.length - 1, 'after');
          finishDrag();
        }}
      >
        {pages.map((page, idx) => {
          const isDark = page.background === 'dark' || page.background === 'chalk';
          const hint = dropHint?.index === idx ? dropHint.placement : null;
          const isSpread = !!page.pdfPageNumber2;
          return (
            <div
              key={page.id}
              data-index={idx}
              className={[
                'page-thumb-card',
                idx === activePageIndex ? 'active' : '',
                dragFrom === idx ? 'dragging' : '',
                hint ? `drop-${hint}` : '',
              ].join(' ')}
              role="button"
              tabIndex={0}
              aria-current={idx === activePageIndex ? 'page' : undefined}
              aria-label={`Page ${idx + 1}: ${page.label}`}
              draggable
              onClick={() => onSelectPage(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelectPage(idx);
              }}
              onDragStart={(e) => {
                e.dataTransfer.setData(PAGE_MIME, String(idx));
                e.dataTransfer.effectAllowed = 'move';
                setDragFrom(idx);
              }}
              onDragEnd={finishDrag}
              onDragOver={(e) => {
                const page = isPageDrag(e);
                if (!page && !isFileDrag(e)) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = page ? 'move' : 'copy';
                const placement = placementFor(e, e.currentTarget, !page);
                if (hint !== placement) setDropHint({ index: idx, placement });
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const placement = placementFor(e, e.currentTarget, !isPageDrag(e));
                if (isPageDrag(e) && dragFrom !== null) {
                  onMovePage(dragFrom, placement === 'before' ? idx : idx + 1);
                } else if (e.dataTransfer.files.length) {
                  onDropFiles([...e.dataTransfer.files], idx, placement);
                }
                finishDrag();
              }}
            >
              <div
                className={`page-thumb-preview ${isSpread ? 'spread' : ''}`}
                style={{ background: BG_PREVIEW[page.background] || '#ffffff' }}
              >
                {page.kind === 'pdf' && page.pdfId && page.pdfPageNumber ? (
                  <>
                    <PdfThumb
                      pdfId={page.pdfId}
                      page={page.pdfPageNumber}
                      src={thumbFor(page.pdfId, page.pdfPageNumber)}
                      request={requestThumb}
                    />
                    {isSpread && (
                      <PdfThumb
                        pdfId={page.pdfId}
                        page={page.pdfPageNumber2!}
                        src={thumbFor(page.pdfId, page.pdfPageNumber2!)}
                        request={requestThumb}
                      />
                    )}
                  </>
                ) : page.imageSrc ? (
                  <img src={page.imageSrc} alt="" draggable={false} />
                ) : (
                  <span className={`thumb-caption ${isDark ? 'on-dark' : ''}`}>
                    {page.kind === 'pdf' ? 'PDF missing' : 'Whiteboard'}
                  </span>
                )}

                {page.items.length > 0 && (
                  <span className="thumb-count" title={`${page.items.length} annotations`}>
                    {page.items.length}
                  </span>
                )}
                <span className="thumb-grip" aria-hidden>
                  <GripVertical size={12} />
                </span>
                {hint === 'onto' && (
                  <span className="thumb-drop-onto">
                    <FilePlus2 size={18} />
                    Add here
                  </span>
                )}
              </div>

              <div className="page-thumb-footer">
                <span className="thumb-label" title={page.label}>
                  <span className="thumb-num">{idx + 1}</span>
                  {page.label}
                </span>
                <div className="page-thumb-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="mini-icon-btn" onClick={() => onInsertBlankAfter(idx)} title="Insert blank board after" aria-label="Insert blank board after">
                    <Plus size={12} />
                  </button>
                  <button className="mini-icon-btn" onClick={() => onDuplicatePage(idx)} title="Duplicate page" aria-label="Duplicate page">
                    <Copy size={12} />
                  </button>
                  {pages.length > 1 && (
                    <button className="mini-icon-btn danger" onClick={() => onDeletePage(idx)} title="Delete page" aria-label="Delete page">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div className="pages-list-tip">Drag pages to reorder · drop PDFs or images here</div>
      </div>
    </aside>
  );
};
