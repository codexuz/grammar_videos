import {
  AnnotationItem,
  BadgeItem,
  Point,
  ShapeItem,
  StickyNoteItem,
  StrokeItem,
  TextItem,
  ImageItem,
} from '../types';

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export function getItemBounds(item: AnnotationItem): Bounds {
  switch (item.type) {
    case 'pen':
    case 'highlighter': {
      if (item.points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of item.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = Math.max(8, item.width / 2);
      return {
        x: minX - pad,
        y: minY - pad,
        w: Math.max(16, maxX - minX + pad * 2),
        h: Math.max(16, maxY - minY + pad * 2),
      };
    }
    case 'line':
    case 'arrow':
    case 'doubleArrow':
    case 'rect':
    case 'ellipse':
    case 'callout': {
      const minX = Math.min(item.x1, item.x2);
      const minY = Math.min(item.y1, item.y2);
      const maxX = Math.max(item.x1, item.x2);
      const maxY = Math.max(item.y1, item.y2);
      const pad = Math.max(8, item.strokeWidth);
      return {
        x: minX - pad,
        y: minY - pad,
        w: Math.max(20, maxX - minX + pad * 2),
        h: Math.max(20, maxY - minY + pad * 2),
      };
    }
    case 'text': {
      const lines = (item.text || 'Text').split('\n');
      const lineHeight = item.fontSize * 1.32;
      const estW = Math.max(
        item.width || 160,
        Math.max(...lines.map((l) => l.length * item.fontSize * 0.56)) + 24
      );
      const estH = Math.max(lineHeight + 14, lines.length * lineHeight + 16);
      return { x: item.x, y: item.y, w: estW, h: estH };
    }
    case 'sticky':
    case 'image':
      return { x: item.x, y: item.y, w: item.width, h: item.height };
    case 'badge':
      return {
        x: item.x - item.radius,
        y: item.y - item.radius,
        w: item.radius * 2,
        h: item.radius * 2,
      };
  }
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestItem(item: AnnotationItem, pt: Point, tolerance = 12): boolean {
  switch (item.type) {
    case 'pen':
    case 'highlighter': {
      const thresh = Math.max(tolerance, item.width * 0.65);
      if (item.points.length === 1) {
        return Math.hypot(pt.x - item.points[0].x, pt.y - item.points[0].y) <= thresh;
      }
      for (let i = 1; i < item.points.length; i++) {
        if (distToSegment(pt, item.points[i - 1], item.points[i]) <= thresh) {
          return true;
        }
      }
      return false;
    }
    case 'line':
    case 'arrow':
    case 'doubleArrow': {
      const thresh = Math.max(tolerance, item.strokeWidth + 6);
      return distToSegment(pt, { x: item.x1, y: item.y1 }, { x: item.x2, y: item.y2 }) <= thresh;
    }
    case 'rect':
    case 'callout': {
      const minX = Math.min(item.x1, item.x2);
      const maxX = Math.max(item.x1, item.x2);
      const minY = Math.min(item.y1, item.y2);
      const maxY = Math.max(item.y1, item.y2);
      if (item.fillOpacity > 0.05) {
        return pt.x >= minX - 6 && pt.x <= maxX + 6 && pt.y >= minY - 6 && pt.y <= maxY + 6;
      }
      const nearH =
        pt.x >= minX - tolerance &&
        pt.x <= maxX + tolerance &&
        (Math.abs(pt.y - minY) <= tolerance || Math.abs(pt.y - maxY) <= tolerance);
      const nearV =
        pt.y >= minY - tolerance &&
        pt.y <= maxY + tolerance &&
        (Math.abs(pt.x - minX) <= tolerance || Math.abs(pt.x - maxX) <= tolerance);
      return nearH || nearV;
    }
    case 'ellipse': {
      const cx = (item.x1 + item.x2) / 2;
      const cy = (item.y1 + item.y2) / 2;
      const rx = Math.max(6, Math.abs(item.x2 - item.x1) / 2);
      const ry = Math.max(6, Math.abs(item.y2 - item.y1) / 2);
      const norm = ((pt.x - cx) ** 2) / (rx ** 2) + ((pt.y - cy) ** 2) / (ry ** 2);
      if (item.fillOpacity > 0.05) {
        return norm <= 1.15;
      }
      return Math.abs(Math.sqrt(norm) - 1) * Math.min(rx, ry) <= tolerance + item.strokeWidth;
    }
    case 'badge': {
      return Math.hypot(pt.x - item.x, pt.y - item.y) <= item.radius + 6;
    }
    case 'text':
    case 'sticky':
    case 'image': {
      const b = getItemBounds(item);
      return pt.x >= b.x - 4 && pt.x <= b.x + b.w + 4 && pt.y >= b.y - 4 && pt.y <= b.y + b.h + 4;
    }
  }
}

export function findTopmostHit(items: AnnotationItem[], pt: Point): AnnotationItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    if (hitTestItem(items[i], pt)) {
      return items[i];
    }
  }
  return null;
}

export function hitTestResizeHandle(bounds: Bounds, pt: Point, handleSize = 14): ResizeHandle | null {
  const handles: { key: ResizeHandle; x: number; y: number }[] = [
    { key: 'nw', x: bounds.x, y: bounds.y },
    { key: 'ne', x: bounds.x + bounds.w, y: bounds.y },
    { key: 'sw', x: bounds.x, y: bounds.y + bounds.h },
    { key: 'se', x: bounds.x + bounds.w, y: bounds.y + bounds.h },
  ];
  for (const h of handles) {
    if (Math.hypot(pt.x - h.x, pt.y - h.y) <= handleSize) {
      return h.key;
    }
  }
  return null;
}

export function moveItem(item: AnnotationItem, dx: number, dy: number): AnnotationItem {
  switch (item.type) {
    case 'pen':
    case 'highlighter':
      return {
        ...item,
        points: item.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      } as StrokeItem;
    case 'line':
    case 'arrow':
    case 'doubleArrow':
    case 'rect':
    case 'ellipse':
    case 'callout':
      return {
        ...item,
        x1: item.x1 + dx,
        y1: item.y1 + dy,
        x2: item.x2 + dx,
        y2: item.y2 + dy,
      } as ShapeItem;
    case 'text':
      return { ...item, x: item.x + dx, y: item.y + dy } as TextItem;
    case 'sticky':
      return { ...item, x: item.x + dx, y: item.y + dy } as StickyNoteItem;
    case 'image':
      return { ...item, x: item.x + dx, y: item.y + dy } as ImageItem;
    case 'badge':
      return { ...item, x: item.x + dx, y: item.y + dy } as BadgeItem;
  }
}

export function resizeItem(
  item: AnnotationItem,
  handle: ResizeHandle,
  dx: number,
  dy: number
): AnnotationItem {
  if (item.type === 'sticky' || item.type === 'image') {
    let { x, y, width, height } = item;
    if (handle === 'se') {
      width = Math.max(90, width + dx);
      height = Math.max(70, height + dy);
    } else if (handle === 'sw') {
      const nextW = Math.max(90, width - dx);
      x += width - nextW;
      width = nextW;
      height = Math.max(70, height + dy);
    } else if (handle === 'ne') {
      width = Math.max(90, width + dx);
      const nextH = Math.max(70, height - dy);
      y += height - nextH;
      height = nextH;
    } else if (handle === 'nw') {
      const nextW = Math.max(90, width - dx);
      const nextH = Math.max(70, height - dy);
      x += width - nextW;
      y += height - nextH;
      width = nextW;
      height = nextH;
    }
    return { ...item, x, y, width, height };
  }

  if (
    item.type === 'rect' ||
    item.type === 'ellipse' ||
    item.type === 'callout' ||
    item.type === 'line' ||
    item.type === 'arrow' ||
    item.type === 'doubleArrow'
  ) {
    let { x1, y1, x2, y2 } = item;
    if (handle === 'se') {
      x2 += dx;
      y2 += dy;
    } else if (handle === 'nw') {
      x1 += dx;
      y1 += dy;
    } else if (handle === 'ne') {
      x2 += dx;
      y1 += dy;
    } else if (handle === 'sw') {
      x1 += dx;
      y2 += dy;
    }
    return { ...item, x1, y1, x2, y2 };
  }

  if (item.type === 'text') {
    const scaleDelta = handle === 'se' || handle === 'ne' ? dx : -dx;
    return {
      ...item,
      width: Math.max(120, (item.width || 240) + scaleDelta),
    };
  }

  if (item.type === 'badge') {
    const delta = (handle === 'se' || handle === 'ne' ? dx : -dx) * 0.5;
    return {
      ...item,
      radius: Math.max(14, Math.min(64, item.radius + delta)),
    };
  }

  return item;
}
