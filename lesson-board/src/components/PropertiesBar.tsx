import React from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Copy,
  Maximize2,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AnnotationItem,
  BoardBackground,
  COLOR_SWATCHES,
  STICKY_THEMES,
  StickyTheme,
  ToolStyle,
  ToolType,
} from '../types';
import { Keymap, titleWithShortcut } from '../keymap';

interface PropertiesBarProps {
  activeTool: ToolType;
  style: ToolStyle;
  onChangeStyle: (patch: Partial<ToolStyle>) => void;
  background: BoardBackground;
  onChangeBackground: (bg: BoardBackground) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  selectedItem: AnnotationItem | null;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onBringFront: () => void;
  onSendBack: () => void;
  onResetBadgeCounter: () => void;
  nextBadgeNum: number;
  keymap: Keymap;
}

const SHAPE_SET = new Set<ToolType>(['line', 'arrow', 'doubleArrow', 'rect', 'ellipse', 'callout']);

/** Dropdowns keep focus after a pick and would swallow tool keys; hand focus back. */
const blurAfter = (e: React.ChangeEvent<HTMLElement>) => (e.target as HTMLElement).blur();

function selectionKind(item: AnnotationItem | null): ToolType | null {
  if (!item) return null;
  if (item.type === 'image') return null;
  return item.type as ToolType;
}

export const PropertiesBar: React.FC<PropertiesBarProps> = ({
  activeTool,
  style,
  onChangeStyle,
  background,
  onChangeBackground,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  selectedItem,
  onDuplicateSelected,
  onDeleteSelected,
  onBringFront,
  onSendBack,
  onResetBadgeCounter,
  nextBadgeNum,
  keymap,
}) => {
  // With the select tool, show the controls that fit the selected object.
  const tool: ToolType = activeTool === 'select' ? selectionKind(selectedItem) ?? 'select' : activeTool;
  const isShape = SHAPE_SET.has(tool);
  const showColor = !['eraser', 'pan', 'spotlight', 'sticky', 'select'].includes(tool);
  const colorKey = tool === 'laser' ? 'laserColor' : 'color';
  const currentColor = style[colorKey];

  return (
    <div className="props-bar" role="toolbar" aria-label="Tool options">
      {showColor && (
        <div className="prop-group">
          <span className="prop-label">{tool === 'laser' ? 'Laser' : 'Colour'}</span>
          <div className="swatch-row">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                className={`color-swatch ${currentColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => onChangeStyle({ [colorKey]: c } as Partial<ToolStyle>)}
                aria-label={`Colour ${c}`}
                title={c}
              />
            ))}
            <label className="color-well" title="Custom colour">
              <input
                type="color"
                value={currentColor}
                onChange={(e) => onChangeStyle({ [colorKey]: e.target.value } as Partial<ToolStyle>)}
                aria-label="Custom colour"
              />
            </label>
          </div>
        </div>
      )}

      {(tool === 'pen' || isShape) && (
        <div className="prop-group">
          <span className="prop-label">Size</span>
          <input
            type="range"
            min={2}
            max={20}
            value={style.strokeWidth}
            onChange={(e) => onChangeStyle({ strokeWidth: Number(e.target.value) })}
            className="range-compact"
            aria-label="Stroke size"
          />
          <span className="prop-value">{style.strokeWidth}</span>
        </div>
      )}

      {tool === 'highlighter' && (
        <div className="prop-group">
          <span className="prop-label">Marker</span>
          <input
            type="range"
            min={14}
            max={60}
            value={style.highlighterWidth}
            onChange={(e) => onChangeStyle({ highlighterWidth: Number(e.target.value) })}
            className="range-compact"
            aria-label="Marker size"
          />
          <span className="prop-value">{style.highlighterWidth}</span>
        </div>
      )}

      {isShape && (
        <div className="prop-group">
          <label className="check-chip">
            <input type="checkbox" checked={style.dashed} onChange={(e) => onChangeStyle({ dashed: e.target.checked })} />
            <span>Dashed</span>
          </label>
          {(tool === 'rect' || tool === 'ellipse' || tool === 'callout') && (
            <>
              <span className="prop-label">Fill</span>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={style.fillOpacity}
                onChange={(e) => onChangeStyle({ fillOpacity: Number(e.target.value) })}
                className="range-compact"
                aria-label="Fill opacity"
              />
              <span className="prop-value">{Math.round(style.fillOpacity * 100)}%</span>
              <label className="color-well" title="Fill colour">
                <input
                  type="color"
                  value={style.fillColor}
                  onChange={(e) => onChangeStyle({ fillColor: e.target.value })}
                  aria-label="Fill colour"
                />
              </label>
            </>
          )}
        </div>
      )}

      {tool === 'text' && (
        <div className="prop-group">
          <select
            className="select-compact"
            value={style.fontFamily}
            onChange={(e) => {
              onChangeStyle({ fontFamily: e.target.value as ToolStyle['fontFamily'] });
              blurAfter(e);
            }}
            aria-label="Font"
          >
            <option value="Inter">Sans</option>
            <option value="Caveat">Handwriting</option>
            <option value="JetBrains Mono">Mono</option>
          </select>
          <input
            type="range"
            min={18}
            max={96}
            value={style.fontSize}
            onChange={(e) => onChangeStyle({ fontSize: Number(e.target.value) })}
            className="range-compact"
            aria-label="Font size"
          />
          <span className="prop-value">{style.fontSize}px</span>
          <button
            className={`icon-btn ${style.bold ? 'active' : ''}`}
            onClick={() => onChangeStyle({ bold: !style.bold })}
            aria-pressed={style.bold}
            title="Bold"
          >
            <Bold size={14} />
          </button>
          <label className="check-chip">
            <input
              type="checkbox"
              checked={style.textBgEnabled}
              onChange={(e) => onChangeStyle({ textBgEnabled: e.target.checked })}
            />
            <span>Label</span>
          </label>
          {style.textBgEnabled && (
            <label className="color-well" title="Label colour">
              <input
                type="color"
                value={style.textBgColor}
                onChange={(e) => onChangeStyle({ textBgColor: e.target.value })}
                aria-label="Label colour"
              />
            </label>
          )}
        </div>
      )}

      {tool === 'sticky' && (
        <div className="prop-group">
          <span className="prop-label">Note</span>
          <div className="swatch-row">
            {(Object.keys(STICKY_THEMES) as StickyTheme[]).map((k) => (
              <button
                key={k}
                className={`color-swatch ${style.stickyTheme === k ? 'active' : ''}`}
                style={{ background: STICKY_THEMES[k].header }}
                onClick={() => onChangeStyle({ stickyTheme: k })}
                aria-label={STICKY_THEMES[k].label}
                title={STICKY_THEMES[k].label}
              />
            ))}
          </div>
          {activeTool === 'sticky' && <span className="prop-hint">Click to place · double-click to edit</span>}
        </div>
      )}

      {activeTool === 'badge' && (
        <div className="prop-group">
          <span className="prop-hint">
            Next number <b>{nextBadgeNum}</b>
          </span>
          <button className="icon-btn" onClick={onResetBadgeCounter}>
            Restart at 1
          </button>
        </div>
      )}

      {selectedItem && (
        <div className="prop-group">
          <button className="icon-btn" onClick={onDuplicateSelected} title={titleWithShortcut(keymap, 'edit.duplicate')}>
            <Copy size={14} />
            <span>Duplicate</span>
          </button>
          <button className="icon-btn" onClick={onBringFront} title={titleWithShortcut(keymap, 'edit.bringFront')} aria-label="Bring to front">
            <ArrowUpToLine size={14} />
          </button>
          <button className="icon-btn" onClick={onSendBack} title={titleWithShortcut(keymap, 'edit.sendBack')} aria-label="Send to back">
            <ArrowDownToLine size={14} />
          </button>
          <button
            className="icon-btn danger-soft"
            onClick={onDeleteSelected}
            title={titleWithShortcut(keymap, 'edit.delete')}
            aria-label="Delete selection"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}

      <div className="props-spacer" />

      <div className="prop-group">
        <span className="prop-label">Board</span>
        <select
          className="select-compact"
          value={background}
          onChange={(e) => {
            onChangeBackground(e.target.value as BoardBackground);
            blurAfter(e);
          }}
          aria-label="Board background"
        >
          <option value="white">White</option>
          <option value="cream">Warm paper</option>
          <option value="dot-grid">Dot grid</option>
          <option value="square-grid">Square grid</option>
          <option value="lined">Notebook lines</option>
          <option value="dark">Slate</option>
          <option value="chalk">Chalkboard</option>
        </select>
      </div>

      <div className="prop-group zoom-group">
        <button className="icon-btn" onClick={onZoomOut} title={titleWithShortcut(keymap, 'view.zoomOut')} aria-label="Zoom out">
          <ZoomOut size={15} />
        </button>
        <button className="icon-btn zoom-readout" onClick={onZoomReset} title={titleWithShortcut(keymap, 'view.zoomReset')}>
          {Math.round(zoom * 100)}%
        </button>
        <button className="icon-btn" onClick={onZoomIn} title={titleWithShortcut(keymap, 'view.zoomIn')} aria-label="Zoom in">
          <ZoomIn size={15} />
        </button>
        <button className="icon-btn" onClick={onZoomReset} title="Fit board" aria-label="Fit board">
          <Maximize2 size={14} />
        </button>
      </div>
    </div>
  );
};
