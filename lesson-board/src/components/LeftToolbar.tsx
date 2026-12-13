import React from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Circle,
  Eraser,
  Focus,
  Hand,
  Hash,
  Highlighter,
  ImagePlus,
  MessageSquare,
  Minus,
  MousePointer2,
  PanelTopClose,
  PenTool,
  Sparkles,
  Square,
  StickyNote,
  Type,
} from 'lucide-react';
import { ToolType } from '../types';
import { ActionId, Keymap, primaryLabel, titleWithShortcut } from '../keymap';

interface LeftToolbarProps {
  activeTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  curtainEnabled: boolean;
  onToggleCurtain: () => void;
  onInsertImageClick: () => void;
  keymap: Keymap;
}

interface ToolDef {
  id: ToolType;
  action: ActionId;
  label: string;
  icon: React.ReactNode;
}

const GROUPS: ToolDef[][] = [
  [
    { id: 'select', action: 'tool.select', label: 'Select, move & resize', icon: <MousePointer2 size={18} /> },
    { id: 'pan', action: 'tool.pan', label: 'Pan board (or hold Space)', icon: <Hand size={18} /> },
    { id: 'pen', action: 'tool.pen', label: 'Pen', icon: <PenTool size={18} /> },
    { id: 'highlighter', action: 'tool.highlighter', label: 'Highlighter', icon: <Highlighter size={18} /> },
    { id: 'eraser', action: 'tool.eraser', label: 'Eraser', icon: <Eraser size={18} /> },
  ],
  [
    { id: 'line', action: 'tool.line', label: 'Line (Shift: 45°)', icon: <Minus size={18} /> },
    { id: 'arrow', action: 'tool.arrow', label: 'Arrow', icon: <ArrowRight size={18} /> },
    { id: 'doubleArrow', action: 'tool.doubleArrow', label: 'Double arrow', icon: <ArrowLeftRight size={18} /> },
    { id: 'rect', action: 'tool.rect', label: 'Rectangle', icon: <Square size={17} /> },
    { id: 'ellipse', action: 'tool.ellipse', label: 'Ellipse', icon: <Circle size={17} /> },
    { id: 'callout', action: 'tool.callout', label: 'Speech callout', icon: <MessageSquare size={17} /> },
  ],
  [
    { id: 'text', action: 'tool.text', label: 'Text box', icon: <Type size={18} /> },
    { id: 'sticky', action: 'tool.sticky', label: 'Sticky note', icon: <StickyNote size={18} /> },
    { id: 'badge', action: 'tool.badge', label: 'Step number (1, 2, 3…)', icon: <Hash size={17} /> },
  ],
];

const PRESENTER: ToolDef[] = [
  { id: 'laser', action: 'tool.laser', label: 'Laser pointer', icon: <Sparkles size={18} /> },
  { id: 'spotlight', action: 'tool.spotlight', label: 'Spotlight', icon: <Focus size={18} /> },
];

export const LeftToolbar: React.FC<LeftToolbarProps> = ({
  activeTool,
  onSelectTool,
  curtainEnabled,
  onToggleCurtain,
  onInsertImageClick,
  keymap,
}) => {
  const renderBtn = (t: ToolDef) => (
    <button
      key={t.id}
      className={`rail-btn ${activeTool === t.id ? 'active' : ''}`}
      onClick={() => onSelectTool(t.id)}
      title={titleWithShortcut(keymap, t.action, t.label)}
      aria-label={t.label}
      aria-pressed={activeTool === t.id}
    >
      {t.icon}
      <span className="hotkey">{primaryLabel(keymap, t.action)}</span>
    </button>
  );

  return (
    <nav className="left-rail" aria-label="Drawing tools">
      {GROUPS.map((g, i) => (
        <React.Fragment key={i}>
          {i > 0 && <div className="rail-sep" />}
          {g.map(renderBtn)}
        </React.Fragment>
      ))}
      <button
        className="rail-btn"
        onClick={onInsertImageClick}
        title={titleWithShortcut(keymap, 'insert.image', 'Insert image (or paste with Ctrl+V, or drag a file in)')}
        aria-label="Insert image"
      >
        <ImagePlus size={18} />
        <span className="hotkey">{primaryLabel(keymap, 'insert.image')}</span>
      </button>
      <div className="rail-sep" />
      {PRESENTER.map(renderBtn)}
      <button
        className={`rail-btn ${curtainEnabled ? 'active' : ''}`}
        onClick={onToggleCurtain}
        title={titleWithShortcut(keymap, 'tool.curtain', 'Reveal curtain: drag its bar to uncover answers')}
        aria-label="Reveal curtain"
        aria-pressed={curtainEnabled}
      >
        <PanelTopClose size={18} />
        <span className="hotkey">{primaryLabel(keymap, 'tool.curtain')}</span>
      </button>
    </nav>
  );
};
