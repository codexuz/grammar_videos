import {
  AnnotationItem,
  BoardBackground,
  CameraTransform,
  ClickRipple,
  CurtainState,
  LaserTrailPoint,
  LowerThirdConfig,
  Point,
  RecordingSettings,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  STICKY_THEMES,
  ShapeItem,
  StickyNoteItem,
  StrokeItem,
  TextItem,
  BadgeItem,
  ImageItem,
} from '../types';
import { getItemBounds } from './hitTest';
import type { Rect } from './pdfLayout';

export interface StageMedia {
  /** null while the page is still rendering: a white sheet is drawn in its place */
  source: CanvasImageSource | null;
  rect: Rect;
}

export interface RenderFrameOptions {
  ctx: CanvasRenderingContext2D;
  targetWidth: number;
  targetHeight: number;
  background: BoardBackground;
  media: StageMedia[];
  items: AnnotationItem[];
  draftItem: AnnotationItem | null;
  selectedId: string | null;
  editingId: string | null;
  camera: CameraTransform;
  imageCache: Map<string, HTMLImageElement>;
  laserTrail: LaserTrailPoint[];
  laserColor: string;
  spotlightActive: boolean;
  pointerStagePos: Point | null;
  clickRipples: ClickRipple[];
  curtain: CurtainState;
  lowerThird: LowerThirdConfig;
  webcamVideo: HTMLVideoElement | null;
  recordingSettings: RecordingSettings;
  isExportFrame: boolean;
  now: number;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function paintBoardBackground(ctx: CanvasRenderingContext2D, bg: BoardBackground) {
  const fills: Record<BoardBackground, string> = {
    white: '#ffffff',
    cream: '#faf6ee',
    dark: '#0f172a',
    chalk: '#133126',
    'dot-grid': '#fcfdff',
    'square-grid': '#fcfdff',
    lined: '#fffdf8',
  };

  ctx.fillStyle = fills[bg] || '#ffffff';
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  if (bg === 'dot-grid') {
    ctx.fillStyle = 'rgba(100, 116, 139, 0.28)';
    const step = 36;
    for (let x = step; x < STAGE_WIDTH; x += step) {
      for (let y = step; y < STAGE_HEIGHT; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bg === 'square-grid') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    const step = 40;
    ctx.beginPath();
    for (let x = step; x < STAGE_WIDTH; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, STAGE_HEIGHT);
    }
    for (let y = step; y < STAGE_HEIGHT; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(STAGE_WIDTH, y);
    }
    ctx.stroke();
  } else if (bg === 'lined') {
    // Notebook margin + ruled lines
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.18)';
    ctx.lineWidth = 1.5;
    const step = 52;
    ctx.beginPath();
    for (let y = 90; y < STAGE_HEIGHT; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(STAGE_WIDTH, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(140, 0);
    ctx.lineTo(140, STAGE_HEIGHT);
    ctx.stroke();
  }
}

/**
 * Patterned backgrounds are expensive (the dot grid alone is ~1,600 arcs), so each
 * background is painted once per output size and then blitted every frame.
 */
const bgCache = new Map<string, HTMLCanvasElement>();

function drawBoardBackground(
  ctx: CanvasRenderingContext2D,
  bg: BoardBackground,
  pxW: number,
  pxH: number
) {
  const key = `${bg}:${pxW}x${pxH}`;
  let cached = bgCache.get(key);
  if (!cached) {
    if (bgCache.size > 16) bgCache.clear();
    cached = document.createElement('canvas');
    cached.width = pxW;
    cached.height = pxH;
    const c = cached.getContext('2d');
    if (c) {
      c.scale(pxW / STAGE_WIDTH, pxH / STAGE_HEIGHT);
      paintBoardBackground(c, bg);
    }
    bgCache.set(key, cached);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cached, 0, 0);
  ctx.restore();
}

function drawStageMedia(ctx: CanvasRenderingContext2D, m: StageMedia) {
  const { x: dx, y: dy, w: drawW, h: drawH } = m.rect;
  if (drawW <= 0 || drawH <= 0) return;
  const source = m.source;
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(dx, dy, drawW, drawH);
  ctx.restore();

  if (!source) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function drawStroke(ctx: CanvasRenderingContext2D, item: StrokeItem) {
  if (item.points.length === 0) return;
  ctx.save();
  ctx.lineCap = item.type === 'highlighter' ? 'square' : 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = item.color;
  ctx.lineWidth = item.width;
  ctx.globalAlpha = item.opacity;
  if (item.type === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
  }

  ctx.beginPath();
  if (item.points.length === 1) {
    ctx.arc(item.points[0].x, item.points[0].y, item.width / 2, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
  } else {
    ctx.moveTo(item.points[0].x, item.points[0].y);
    for (let i = 1; i < item.points.length - 1; i++) {
      const midX = (item.points[i].x + item.points[i + 1].x) / 2;
      const midY = (item.points[i].y + item.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(item.points[i].x, item.points[i].y, midX, midY);
    }
    const last = item.points[item.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  strokeWidth: number,
  color: string
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  const headLen = Math.max(16, strokeWidth * 3.6);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(
    toX - headLen * Math.cos(angle - Math.PI / 6.5),
    toY - headLen * Math.sin(angle - Math.PI / 6.5)
  );
  ctx.lineTo(
    toX - headLen * 0.72 * Math.cos(angle),
    toY - headLen * 0.72 * Math.sin(angle)
  );
  ctx.lineTo(
    toX - headLen * Math.cos(angle + Math.PI / 6.5),
    toY - headLen * Math.sin(angle + Math.PI / 6.5)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawShape(ctx: CanvasRenderingContext2D, item: ShapeItem) {
  ctx.save();
  ctx.strokeStyle = item.strokeColor;
  ctx.lineWidth = item.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (item.dashed) {
    ctx.setLineDash([item.strokeWidth * 2.5, item.strokeWidth * 2]);
  }

  const x = Math.min(item.x1, item.x2);
  const y = Math.min(item.y1, item.y2);
  const w = Math.abs(item.x2 - item.x1);
  const h = Math.abs(item.y2 - item.y1);

  if (item.type === 'line' || item.type === 'arrow' || item.type === 'doubleArrow') {
    const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
    const shrink = Math.max(8, item.strokeWidth * 1.8);
    const sx = item.type === 'doubleArrow' ? item.x1 + Math.cos(angle) * shrink : item.x1;
    const sy = item.type === 'doubleArrow' ? item.y1 + Math.sin(angle) * shrink : item.y1;
    const ex = item.type !== 'line' ? item.x2 - Math.cos(angle) * shrink : item.x2;
    const ey = item.type !== 'line' ? item.y2 - Math.sin(angle) * shrink : item.y2;

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.setLineDash([]);
    if (item.type === 'arrow' || item.type === 'doubleArrow') {
      drawArrowHead(ctx, item.x1, item.y1, item.x2, item.y2, item.strokeWidth, item.strokeColor);
    }
    if (item.type === 'doubleArrow') {
      drawArrowHead(ctx, item.x2, item.y2, item.x1, item.y1, item.strokeWidth, item.strokeColor);
    }
  } else if (item.type === 'rect') {
    drawRoundedRectPath(ctx, x, y, w, h, 10);
    if (item.fillOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = item.fillOpacity;
      ctx.fillStyle = item.fillColor;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (item.type === 'ellipse') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    if (item.fillOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = item.fillOpacity;
      ctx.fillStyle = item.fillColor;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (item.type === 'callout') {
    // Speech bubble callout with tail at bottom-left
    const r = Math.min(18, w / 4, h / 4);
    const tailH = Math.min(28, Math.max(14, h * 0.22));
    const bodyH = Math.max(20, h - tailH);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + bodyH - r);
    ctx.quadraticCurveTo(x + w, y + bodyH, x + w - r, y + bodyH);
    ctx.lineTo(x + Math.min(w * 0.38, r + 48), y + bodyH);
    ctx.lineTo(x + Math.min(w * 0.2, r + 14), y + bodyH + tailH);
    ctx.lineTo(x + Math.min(w * 0.24, r + 24), y + bodyH);
    ctx.lineTo(x + r, y + bodyH);
    ctx.quadraticCurveTo(x, y + bodyH, x, y + bodyH - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    if (item.fillOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = item.fillOpacity;
      ctx.fillStyle = item.fillColor;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  }

  ctx.restore();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = words[0] ?? '';
    for (let i = 1; i < words.length; i++) {
      const test = current + ' ' + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawTextItem(ctx: CanvasRenderingContext2D, item: TextItem) {
  ctx.save();
  const weight = item.bold ? '700' : '500';
  ctx.font = `${weight} ${item.fontSize}px "${item.fontFamily}", sans-serif`;
  ctx.textBaseline = 'top';
  const lineHeight = item.fontSize * 1.32;
  const maxWidth = Math.max(140, item.width || 380);
  const lines = wrapLines(ctx, item.text || 'Text', maxWidth);

  let measuredMax = 0;
  for (const l of lines) {
    measuredMax = Math.max(measuredMax, ctx.measureText(l).width);
  }
  const boxW = Math.max(measuredMax + 24, 80);
  const boxH = lines.length * lineHeight + 16;

  if (item.bgEnabled) {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = item.bgColor;
    drawRoundedRectPath(ctx, item.x, item.y, boxW, boxH, 10);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = item.color;
  lines.forEach((line, idx) => {
    ctx.fillText(line, item.x + 12, item.y + 8 + idx * lineHeight);
  });
  ctx.restore();
}

function drawStickyNote(ctx: CanvasRenderingContext2D, item: StickyNoteItem) {
  const palette = STICKY_THEMES[item.theme] || STICKY_THEMES.yellow;
  const headerH = 38;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;

  // Card body
  drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 14);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.restore();

  // Clip to card
  ctx.save();
  drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 14);
  ctx.clip();

  // Header stripe
  ctx.fillStyle = palette.header;
  ctx.fillRect(item.x, item.y, item.width, headerH);

  // Header title
  ctx.fillStyle = palette.text;
  ctx.font = '700 18px "Inter", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(item.title || 'Note', item.x + 14, item.y + headerH / 2);

  // Body text
  ctx.font = '500 22px "Inter", sans-serif';
  ctx.textBaseline = 'top';
  const lines = wrapLines(ctx, item.text || '', item.width - 28);
  const lineHeight = 30;
  lines.forEach((line, i) => {
    const ty = item.y + headerH + 12 + i * lineHeight;
    if (ty + lineHeight <= item.y + item.height + 6) {
      ctx.fillText(line, item.x + 14, ty);
    }
  });
  ctx.restore();

  // Subtle border
  ctx.save();
  drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 14);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawBadge(ctx: CanvasRenderingContext2D, item: BadgeItem) {
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  ctx.beginPath();
  ctx.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
  ctx.fillStyle = item.color;
  ctx.fill();

  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(item.radius * 1.15)}px "Inter", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(item.number), item.x, item.y + 1);
  ctx.restore();
}

function drawImageItem(
  ctx: CanvasRenderingContext2D,
  item: ImageItem,
  imageCache: Map<string, HTMLImageElement>
) {
  const img = imageCache.get(item.src);
  if (!img || !img.complete) return;
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.2)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 10);
  ctx.clip();
  ctx.drawImage(img, item.x, item.y, item.width, item.height);
  ctx.restore();
}

function drawSelectionBox(ctx: CanvasRenderingContext2D, item: AnnotationItem) {
  const b = getItemBounds(item);
  ctx.save();
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.setLineDash([]);

  const handles = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x, b.y + b.h],
    [b.x + b.w, b.y + b.h],
  ];
  for (const [hx, hy] of handles) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawRevealCurtain(ctx: CanvasRenderingContext2D, curtain: CurtainState) {
  if (!curtain.enabled) return;
  const splitY = Math.max(0, Math.min(STAGE_HEIGHT, curtain.positionY * STAGE_HEIGHT));
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;

  if (curtain.fromTop) {
    ctx.fillRect(0, 0, STAGE_WIDTH, splitY);
    // Accent grip bar
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(0, splitY - 5, STAGE_WIDTH, 5);
    // Center pill handle
    drawRoundedRectPath(ctx, STAGE_WIDTH / 2 - 90, splitY - 24, 180, 20, 10);
    ctx.fillStyle = '#334155';
    ctx.fill();
  } else {
    ctx.fillRect(0, splitY, STAGE_WIDTH, STAGE_HEIGHT - splitY);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(0, splitY, STAGE_WIDTH, 5);
    drawRoundedRectPath(ctx, STAGE_WIDTH / 2 - 90, splitY + 8, 180, 20, 10);
    ctx.fillStyle = '#334155';
    ctx.fill();
  }
  ctx.restore();
}

function drawSpotlight(ctx: CanvasRenderingContext2D, pos: Point | null) {
  if (!pos) return;
  ctx.save();
  const radius = 210;
  const grad = ctx.createRadialGradient(pos.x, pos.y, radius * 0.62, pos.x, pos.y, radius * 1.15);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.75, 'rgba(2, 6, 23, 0.25)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0.76)');

  // Use even-odd fill or full-stage radial fill
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  // Subtle highlight ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, radius * 0.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawLaserTrail(
  ctx: CanvasRenderingContext2D,
  trail: LaserTrailPoint[],
  color: string,
  now: number
) {
  const maxAge = 750;
  const active = trail.filter((p) => now - p.t < maxAge);
  if (active.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 1; i < active.length; i++) {
    const p0 = active[i - 1];
    const p1 = active[i];
    const life = 1 - (now - p1.t) / maxAge;
    ctx.strokeStyle = color;
    ctx.globalAlpha = life * 0.85;
    ctx.lineWidth = Math.max(2, life * 12);
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }

  const head = active[active.length - 1];
  const headLife = 1 - (now - head.t) / maxAge;
  ctx.globalAlpha = headLife;
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(head.x, head.y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawClickRipples(ctx: CanvasRenderingContext2D, ripples: ClickRipple[], now: number) {
  const duration = 500;
  for (const r of ripples) {
    const progress = (now - r.t) / duration;
    if (progress < 0 || progress > 1) continue;
    ctx.save();
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = (1 - progress) * 0.75;
    ctx.lineWidth = 4 * (1 - progress * 0.5);
    ctx.beginPath();
    ctx.arc(r.x, r.y, 10 + progress * 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawLowerThird(ctx: CanvasRenderingContext2D, cfg: LowerThirdConfig) {
  if (!cfg.visible || (!cfg.title.trim() && !cfg.subtitle.trim())) return;

  ctx.save();
  ctx.font = '800 32px "Inter", sans-serif';
  const titleW = ctx.measureText(cfg.title).width;
  ctx.font = '600 20px "Inter", sans-serif';
  const subW = ctx.measureText(cfg.subtitle).width;

  const boxW = Math.min(STAGE_WIDTH - 120, Math.max(300, Math.max(titleW, subW) + 74));
  const boxH = cfg.subtitle.trim() ? 94 : 66;

  let x = 52;
  let y = STAGE_HEIGHT - boxH - 44;
  if (cfg.position === 'bottom-center') {
    x = (STAGE_WIDTH - boxW) / 2;
  } else if (cfg.position === 'top-left') {
    y = 40;
  }

  ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;

  drawRoundedRectPath(ctx, x, y, boxW, boxH, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left accent pill
  drawRoundedRectPath(ctx, x + 14, y + 14, 7, boxH - 28, 4);
  ctx.fillStyle = cfg.accentColor || '#3b82f6';
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 30px "Inter", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(cfg.title, x + 36, y + (cfg.subtitle.trim() ? 16 : 18));

  if (cfg.subtitle.trim()) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 20px "Inter", sans-serif';
    ctx.fillText(cfg.subtitle, x + 36, y + 54);
  }
  ctx.restore();
}

function drawWebcamOverlay(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  settings: RecordingSettings
) {
  if (!settings.webcamEnabled || !video || video.readyState < 2) return;

  const size = settings.webcamSize;
  const cx = settings.webcamPos.x * STAGE_WIDTH;
  const cy = settings.webcamPos.y * STAGE_HEIGHT;
  const isCircle = settings.webcamShape === 'circle';
  const w = isCircle ? size : size * 1.33;
  const h = size;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;

  if (isCircle) {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRectPath(ctx, x, y, w, h, settings.webcamShape === 'rounded' ? 24 : 6);
  }
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.restore();

  // Clip video inside shape (object-fit: cover)
  ctx.save();
  if (isCircle) {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRectPath(ctx, x, y, w, h, settings.webcamShape === 'rounded' ? 24 : 6);
  }
  ctx.clip();

  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const scale = Math.max(w / vw, h / vh);
  const dw = vw * scale;
  const dh = vh * scale;

  ctx.translate(cx, cy);
  if (settings.webcamMirror) {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  // Crisp studio border ring
  ctx.save();
  if (isCircle) {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRectPath(ctx, x, y, w, h, settings.webcamShape === 'rounded' ? 24 : 6);
  }
  ctx.strokeStyle = settings.webcamBorderColor || '#3b82f6';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

export function renderStudioFrame(opts: RenderFrameOptions) {
  const {
    ctx,
    targetWidth,
    targetHeight,
    background,
    media,
    items,
    draftItem,
    selectedId,
    editingId,
    camera,
    imageCache,
    laserTrail,
    laserColor,
    spotlightActive,
    pointerStagePos,
    clickRipples,
    curtain,
    lowerThird,
    webcamVideo,
    recordingSettings,
    isExportFrame,
    now,
  } = opts;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, targetWidth, targetHeight);

  // Scale logical 1920x1080 stage to target canvas pixels
  const sx = targetWidth / STAGE_WIDTH;
  const sy = targetHeight / STAGE_HEIGHT;
  ctx.scale(sx, sy);

  // 1. Background (cached bitmap)
  drawBoardBackground(ctx, background, targetWidth, targetHeight);

  // 2. Apply Camera Zoom & Pan (centered around stage center)
  ctx.save();
  ctx.translate(STAGE_WIDTH / 2 + camera.panX, STAGE_HEIGHT / 2 + camera.panY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-STAGE_WIDTH / 2, -STAGE_HEIGHT / 2);

  // 2a. PDF page(s) or background image
  for (const m of media) drawStageMedia(ctx, m);

  // 2b. Annotations
  const allItems = draftItem ? [...items, draftItem] : items;
  for (const item of allItems) {
    if (!isExportFrame && item.id === editingId) {
      // Hide canvas text while inline textarea is open over it
      if (item.type === 'text') continue;
    }
    switch (item.type) {
      case 'pen':
      case 'highlighter':
        drawStroke(ctx, item);
        break;
      case 'line':
      case 'arrow':
      case 'doubleArrow':
      case 'rect':
      case 'ellipse':
      case 'callout':
        drawShape(ctx, item);
        break;
      case 'text':
        drawTextItem(ctx, item);
        break;
      case 'sticky':
        drawStickyNote(ctx, item);
        break;
      case 'badge':
        drawBadge(ctx, item);
        break;
      case 'image':
        drawImageItem(ctx, item, imageCache);
        break;
    }
  }

  // 2c. Selection highlight (only on live editor viewport, NEVER in recorded video!)
  if (!isExportFrame && selectedId) {
    const selected = items.find((i) => i.id === selectedId);
    if (selected) {
      drawSelectionBox(ctx, selected);
    }
  }

  ctx.restore(); // exit zoom/pan space

  // 3. Stage-space Presenter Overlays (Curtain, Spotlight, Laser, Ripples)
  drawRevealCurtain(ctx, curtain);

  if (spotlightActive) {
    drawSpotlight(ctx, pointerStagePos);
  }

  if (laserTrail.length > 0) {
    drawLaserTrail(ctx, laserTrail, laserColor, now);
  }

  if (recordingSettings.showClickRipples && clickRipples.length > 0) {
    drawClickRipples(ctx, clickRipples, now);
  }

  // 4. Presenter Cursor dot in recorded Studio video (so viewers see where teacher points)
  if (isExportFrame && recordingSettings.showCursorInStudio && pointerStagePos && !spotlightActive) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(pointerStagePos.x, pointerStagePos.y, 9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
    ctx.restore();
  }

  // 5. YouTube Lower-Third Banner
  drawLowerThird(ctx, lowerThird);

  // 6. Webcam PiP
  drawWebcamOverlay(ctx, webcamVideo, recordingSettings);

  ctx.restore();
}
