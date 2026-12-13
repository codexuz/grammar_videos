/**
 * Remappable keyboard shortcuts.
 *
 * Bindings are stored as "combos" built from the PHYSICAL key (KeyboardEvent.code),
 * so shortcuts keep working when the teacher types in a Cyrillic / Uzbek / Russian
 * keyboard layout. Format: modifiers in fixed order, then the code:
 *   "KeyP", "Shift+KeyE", "Ctrl+KeyZ", "Ctrl+Shift+KeyZ", "F9", "BracketLeft"
 * "Ctrl" also matches the Cmd key on macOS.
 */

export type ActionId =
  | 'tool.select'
  | 'tool.pan'
  | 'tool.pen'
  | 'tool.highlighter'
  | 'tool.eraser'
  | 'tool.line'
  | 'tool.arrow'
  | 'tool.doubleArrow'
  | 'tool.rect'
  | 'tool.ellipse'
  | 'tool.callout'
  | 'tool.text'
  | 'tool.sticky'
  | 'tool.badge'
  | 'tool.laser'
  | 'tool.spotlight'
  | 'tool.curtain'
  | 'insert.image'
  | 'rec.toggle'
  | 'rec.pause'
  | 'mic.toggle'
  | 'cam.toggle'
  | 'page.prev'
  | 'page.next'
  | 'page.first'
  | 'page.last'
  | 'page.newBlank'
  | 'page.moveUp'
  | 'page.moveDown'
  | 'page.clear'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.duplicate'
  | 'edit.delete'
  | 'edit.bringFront'
  | 'edit.sendBack'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.zoomReset'
  | 'view.spread'
  | 'view.focus'
  | 'view.fullscreen'
  | 'view.pagesPanel'
  | 'view.drawer'
  | 'view.theme'
  | 'file.save'
  | 'file.open'
  | 'file.openPdf'
  | 'file.exportPng'
  | 'app.shortcuts'
  | 'app.settings';

export type ActionGroup = 'Tools' | 'Recording' | 'Pages' | 'Editing' | 'View' | 'File';

export interface ActionDef {
  id: ActionId;
  label: string;
  group: ActionGroup;
  defaults: string[];
  /** Fires even while typing in a text field (only safe for modifier / F-key combos) */
  allowWhileTyping?: boolean;
  /** Allowed to repeat while the key is held */
  repeat?: boolean;
  /** Can be registered as an OS-wide hotkey in the desktop app */
  globalCapable?: boolean;
}

export const ACTIONS: ActionDef[] = [
  // Tools
  { id: 'tool.select', label: 'Select / move', group: 'Tools', defaults: ['KeyV'] },
  { id: 'tool.pan', label: 'Pan board', group: 'Tools', defaults: ['KeyG'] },
  { id: 'tool.pen', label: 'Pen', group: 'Tools', defaults: ['KeyP'] },
  { id: 'tool.highlighter', label: 'Highlighter', group: 'Tools', defaults: ['KeyH'] },
  { id: 'tool.eraser', label: 'Eraser', group: 'Tools', defaults: ['KeyE'] },
  { id: 'tool.line', label: 'Line', group: 'Tools', defaults: ['KeyL'] },
  { id: 'tool.arrow', label: 'Arrow', group: 'Tools', defaults: ['KeyA'] },
  { id: 'tool.doubleArrow', label: 'Double arrow', group: 'Tools', defaults: ['KeyD'] },
  { id: 'tool.rect', label: 'Rectangle', group: 'Tools', defaults: ['KeyR'] },
  { id: 'tool.ellipse', label: 'Ellipse', group: 'Tools', defaults: ['KeyO'] },
  { id: 'tool.callout', label: 'Speech callout', group: 'Tools', defaults: ['KeyC'] },
  { id: 'tool.text', label: 'Text box', group: 'Tools', defaults: ['KeyT'] },
  { id: 'tool.sticky', label: 'Sticky note', group: 'Tools', defaults: ['KeyN'] },
  { id: 'tool.badge', label: 'Step number', group: 'Tools', defaults: ['KeyK'] },
  { id: 'tool.laser', label: 'Laser pointer', group: 'Tools', defaults: ['KeyZ'] },
  { id: 'tool.spotlight', label: 'Spotlight', group: 'Tools', defaults: ['KeyS'] },
  { id: 'tool.curtain', label: 'Reveal curtain on/off', group: 'Tools', defaults: ['KeyX'] },
  { id: 'insert.image', label: 'Insert image…', group: 'Tools', defaults: ['KeyI'] },

  // Recording
  { id: 'rec.toggle', label: 'Start / stop recording', group: 'Recording', defaults: ['F9'], allowWhileTyping: true, globalCapable: true },
  { id: 'rec.pause', label: 'Pause / resume recording', group: 'Recording', defaults: ['F10'], allowWhileTyping: true, globalCapable: true },
  { id: 'mic.toggle', label: 'Mute / unmute microphone', group: 'Recording', defaults: ['KeyM'], globalCapable: true },
  { id: 'cam.toggle', label: 'Webcam overlay on/off', group: 'Recording', defaults: ['Shift+KeyC'] },

  // Pages
  { id: 'page.prev', label: 'Previous page', group: 'Pages', defaults: ['BracketLeft', 'PageUp'], repeat: true },
  { id: 'page.next', label: 'Next page', group: 'Pages', defaults: ['BracketRight', 'PageDown'], repeat: true },
  { id: 'page.first', label: 'First page', group: 'Pages', defaults: ['Home'] },
  { id: 'page.last', label: 'Last page', group: 'Pages', defaults: ['End'] },
  { id: 'page.newBlank', label: 'New blank board after current', group: 'Pages', defaults: ['Ctrl+KeyB'] },
  { id: 'page.moveUp', label: 'Move page up', group: 'Pages', defaults: ['Alt+ArrowUp'] },
  { id: 'page.moveDown', label: 'Move page down', group: 'Pages', defaults: ['Alt+ArrowDown'] },
  { id: 'page.clear', label: 'Clear page annotations', group: 'Pages', defaults: [] },

  // Editing
  { id: 'edit.undo', label: 'Undo', group: 'Editing', defaults: ['Ctrl+KeyZ'], repeat: true },
  { id: 'edit.redo', label: 'Redo', group: 'Editing', defaults: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'], repeat: true },
  { id: 'edit.duplicate', label: 'Duplicate selection', group: 'Editing', defaults: ['Ctrl+KeyD'] },
  { id: 'edit.delete', label: 'Delete selection', group: 'Editing', defaults: ['Delete', 'Backspace'] },
  { id: 'edit.bringFront', label: 'Bring to front', group: 'Editing', defaults: ['Ctrl+BracketRight'] },
  { id: 'edit.sendBack', label: 'Send to back', group: 'Editing', defaults: ['Ctrl+BracketLeft'] },

  // View
  { id: 'view.zoomIn', label: 'Zoom in', group: 'View', defaults: ['Equal', 'Shift+Equal', 'NumpadAdd', 'Ctrl+Equal'], repeat: true },
  { id: 'view.zoomOut', label: 'Zoom out', group: 'View', defaults: ['Minus', 'NumpadSubtract', 'Ctrl+Minus'], repeat: true },
  { id: 'view.zoomReset', label: 'Reset zoom & pan', group: 'View', defaults: ['Digit0', 'Ctrl+Digit0'] },
  { id: 'view.spread', label: 'Single / two-page PDF view', group: 'View', defaults: ['Digit2'] },
  { id: 'view.focus', label: 'Focus mode (hide panels)', group: 'View', defaults: ['KeyF'] },
  { id: 'view.fullscreen', label: 'Full screen', group: 'View', defaults: ['F11'], allowWhileTyping: true },
  { id: 'view.pagesPanel', label: 'Show / hide pages panel', group: 'View', defaults: ['Ctrl+Digit1'] },
  { id: 'view.drawer', label: 'Show / hide studio panel', group: 'View', defaults: ['Ctrl+Digit3'] },
  { id: 'view.theme', label: 'Switch light / dark theme', group: 'View', defaults: ['Ctrl+Shift+KeyL'] },

  // File
  { id: 'file.save', label: 'Save lesson file', group: 'File', defaults: ['Ctrl+KeyS'], allowWhileTyping: true },
  { id: 'file.open', label: 'Open lesson file', group: 'File', defaults: ['Ctrl+KeyO'], allowWhileTyping: true },
  { id: 'file.openPdf', label: 'Add PDF…', group: 'File', defaults: ['Ctrl+Shift+KeyO'], allowWhileTyping: true },
  { id: 'file.exportPng', label: 'Export slide as PNG', group: 'File', defaults: ['Ctrl+Shift+KeyE'] },
  { id: 'app.shortcuts', label: 'Keyboard shortcuts', group: 'File', defaults: ['Shift+Slash', 'Ctrl+Slash'], allowWhileTyping: false },
  { id: 'app.settings', label: 'Recording settings', group: 'File', defaults: ['Ctrl+Comma'], allowWhileTyping: true },
];

export const ACTION_BY_ID: Record<ActionId, ActionDef> = Object.fromEntries(
  ACTIONS.map((a) => [a.id, a])
) as Record<ActionId, ActionDef>;

export const ACTION_GROUPS: ActionGroup[] = ['Tools', 'Recording', 'Pages', 'Editing', 'View', 'File'];

/** Fixed, non-remappable gestures shown in the shortcuts sheet */
export const FIXED_SHORTCUTS: { label: string; keys: string }[] = [
  { label: 'Hold to pan the board', keys: 'Space' },
  { label: 'Nudge selection (×10 with Shift)', keys: 'Arrow keys' },
  { label: 'Previous / next page when nothing is selected', keys: '← / →' },
  { label: 'Cancel, deselect, close', keys: 'Esc' },
  { label: 'Zoom the board', keys: 'Ctrl + Wheel' },
  { label: 'Paste screenshot onto board', keys: 'Ctrl+V' },
  { label: 'Straight / 45° shapes', keys: 'Hold Shift' },
];

export type Keymap = Record<ActionId, string[]>;

export function defaultKeymap(): Keymap {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.defaults]])) as Keymap;
}

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'Fn',
]);

export function isModifierOnly(e: KeyboardEvent): boolean {
  return MODIFIER_CODES.has(e.code) || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key);
}

/** Normalize a KeyboardEvent to a combo string, or null for bare modifiers. */
export function eventToCombo(e: KeyboardEvent): string | null {
  if (isModifierOnly(e)) return null;
  let code = e.code;
  // Some virtual keyboards / IMEs leave code empty: fall back to key.
  if (!code) {
    if (/^[a-z]$/i.test(e.key)) code = `Key${e.key.toUpperCase()}`;
    else if (/^[0-9]$/.test(e.key)) code = `Digit${e.key}`;
    else code = e.key;
  }
  if (!code) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(code);
  return parts.join('+');
}

const CODE_LABELS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '−',
  Slash: '/',
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Space: 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del',
  Backspace: 'Backspace',
  Escape: 'Esc',
  Enter: 'Enter',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num −',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadEnter: 'Num Enter',
};

export function codeLabel(code: string): string {
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function formatCombo(combo: string): string {
  return combo
    .split('+')
    .map((p) => {
      if (p === 'Ctrl') return IS_MAC ? '⌘' : 'Ctrl';
      if (p === 'Alt') return IS_MAC ? '⌥' : 'Alt';
      if (p === 'Shift') return IS_MAC ? '⇧' : 'Shift';
      return codeLabel(p);
    })
    .join(IS_MAC ? '' : '+');
}

/** Short label for the tool rail corner (first binding only) */
export function primaryLabel(keymap: Keymap, id: ActionId): string {
  const c = keymap[id]?.[0];
  return c ? formatCombo(c) : '';
}

export function titleWithShortcut(keymap: Keymap, id: ActionId, label?: string): string {
  const base = label ?? ACTION_BY_ID[id].label;
  const c = keymap[id]?.[0];
  return c ? `${base} (${formatCombo(c)})` : base;
}

/** Combo → action lookup table */
export function buildLookup(keymap: Keymap): Map<string, ActionId> {
  const m = new Map<string, ActionId>();
  for (const a of ACTIONS) {
    for (const c of keymap[a.id] || []) {
      if (!m.has(c)) m.set(c, a.id);
    }
  }
  return m;
}

export function findConflict(keymap: Keymap, combo: string, except: ActionId): ActionId | null {
  for (const a of ACTIONS) {
    if (a.id === except) continue;
    if ((keymap[a.id] || []).includes(combo)) return a.id;
  }
  return null;
}

/** Combos the app keeps for itself, or the OS / browser reliably swallows. */
export function reservedReason(combo: string): string | null {
  const fixed: Record<string, string> = {
    Space: 'Space is used for hold-to-pan',
    Escape: 'Esc is used to cancel',
    Tab: 'Tab moves keyboard focus',
    'Ctrl+KeyV': 'Ctrl+V pastes images',
    'Ctrl+KeyC': 'Ctrl+C copies text',
    'Ctrl+KeyX': 'Ctrl+X cuts text',
    'Ctrl+KeyA': 'Ctrl+A selects text',
    'Alt+F4': 'Alt+F4 closes the window',
    'Ctrl+KeyW': 'Ctrl+W closes the window or tab',
    ArrowUp: 'Arrow keys nudge the selection',
    ArrowDown: 'Arrow keys nudge the selection',
    ArrowLeft: 'Arrow keys nudge the selection / change page',
    ArrowRight: 'Arrow keys nudge the selection / change page',
  };
  return fixed[combo] ?? null;
}

const STORAGE_KEY = 'lessonboard.keymap.v1';

export function loadKeymap(): Keymap {
  const base = defaultKeymap();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Keymap>;
    for (const a of ACTIONS) {
      const v = saved[a.id];
      if (Array.isArray(v)) base[a.id] = v.filter((c) => typeof c === 'string');
    }
  } catch {
    // corrupt storage: fall back to defaults
  }
  return base;
}

export function saveKeymap(keymap: Keymap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keymap));
  } catch {
    // storage full / disabled
  }
}

/**
 * True when keyboard focus is in a control that consumes plain keys
 * (text entry, dropdown type-ahead, contenteditable).
 */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'file'].includes(type);
  }
  return false;
}

/** Convert a combo to a Tauri global-shortcut accelerator string */
export function comboToAccelerator(combo: string): string | null {
  const parts = combo.split('+');
  const code = parts.pop()!;
  let key: string | null = null;
  if (code.startsWith('Key')) key = code.slice(3);
  else if (code.startsWith('Digit')) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else {
    const map: Record<string, string> = {
      BracketLeft: '[',
      BracketRight: ']',
      Equal: '=',
      Minus: '-',
      Slash: '/',
      Comma: ',',
      Period: '.',
      PageUp: 'PageUp',
      PageDown: 'PageDown',
      Home: 'Home',
      End: 'End',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
    };
    key = map[code] ?? null;
  }
  if (!key) return null;
  const mods = parts.map((p) => (p === 'Ctrl' ? 'CommandOrControl' : p));
  return [...mods, key].join('+');
}
