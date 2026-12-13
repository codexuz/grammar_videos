/**
 * Native behaviour for the desktop (Tauri) build.
 *
 * The UI is rendered by the system WebView, which by default still acts like a browser tab:
 * right-click shows "Back / Reload / Print", F5 reloads (losing unsaved state), Ctrl+P prints,
 * Ctrl+F opens find-in-page, the mouse back button navigates away. None of that belongs in a
 * desktop app, so this module turns it off and adds the native pieces: a real menu bar,
 * native message boxes and file pickers, a themed title bar, and a guarded close.
 *
 * Everything here is a no-op in the browser build.
 */
import { isDesktop } from './utils/platform';

/** Marks key events whose browser default was suppressed by the guard (the app still handles them). */
export const GUARDED = '__lbGuarded';

function isTextField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'color', 'file', 'radio', 'range', 'reset', 'submit'].includes(type);
  }
  return false;
}

/** Browser-only accelerators that would reload, print, search or navigate the WebView. */
function isBrowserAccelerator(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.code;
  if (['F3', 'F5', 'F7', 'BrowserBack', 'BrowserForward', 'BrowserRefresh', 'BrowserSearch'].includes(k)) return true;
  if (!import.meta.env.DEV && k === 'F12') return true;
  if (e.altKey && !ctrl && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home')) return true;
  if (ctrl && ['KeyR', 'KeyP', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyU', 'KeyN', 'KeyT', 'KeyW'].includes(k)) return true;
  if (ctrl && e.shiftKey && !import.meta.env.DEV && ['KeyI', 'KeyJ', 'KeyC'].includes(k)) return true;
  return false;
}

export function installNativeGuards() {
  if (!isDesktop) return;

  // Browser context menu: only text fields keep their (native) Cut / Copy / Paste menu.
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!isTextField(e.target)) e.preventDefault();
    },
    true
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (!isBrowserAccelerator(e)) return;
      // Suppressed everywhere (they only open browser UI). The app's own keymap still sees
      // the event (it checks GUARDED), so these keys can be bound to LessonBoard actions.
      e.preventDefault();
      (e as unknown as Record<string, boolean>)[GUARDED] = true;
    },
    true
  );

  // Mouse back / forward buttons would navigate the WebView away from the app.
  const stopNav = (e: MouseEvent) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  };
  window.addEventListener('mouseup', stopNav, true);
  window.addEventListener('mousedown', stopNav, true);

  // Dragging an image or link out of the window would start an OS drag of a web resource.
  window.addEventListener(
    'dragstart',
    (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'IMG' || t.tagName === 'A')) e.preventDefault();
    },
    true
  );

  document.documentElement.classList.add('is-desktop');
}

/** Show the window once the first frame is painted (no white flash on start). */
export async function revealWindow() {
  if (!isDesktop) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  await w.show();
  await w.setFocus();
}

/** Native title bar and menu bar follow the app's light/dark theme. */
export async function setNativeTheme(theme: 'light' | 'dark') {
  if (!isDesktop) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().setTheme(theme);
}

/** Yes/No question. Desktop: Windows message box. Browser: window.confirm. */
export async function confirmNative(
  message: string,
  opts: { title?: string; okLabel?: string; cancelLabel?: string; kind?: 'info' | 'warning' | 'error' } = {}
): Promise<boolean> {
  if (!isDesktop) return window.confirm(message);
  const { ask } = await import('@tauri-apps/plugin-dialog');
  return ask(message, {
    title: opts.title ?? 'LessonBoard',
    kind: opts.kind ?? 'warning',
    okLabel: opts.okLabel,
    cancelLabel: opts.cancelLabel,
  });
}

export async function messageNative(message: string, title = 'LessonBoard') {
  if (!isDesktop) {
    window.alert(message);
    return;
  }
  const { message: show } = await import('@tauri-apps/plugin-dialog');
  await show(message, { title, kind: 'info' });
}

export type PickKind = 'pdf' | 'image' | 'lesson';

const PICK_FILTERS: Record<PickKind, { name: string; extensions: string[] }[]> = {
  pdf: [{ name: 'PDF documents', extensions: ['pdf'] }],
  image: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] }],
  lesson: [{ name: 'LessonBoard lesson', extensions: ['json'] }],
};

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  json: 'application/json',
};

/**
 * Native Open dialog. Returns File objects (read through the Rust side), or null in the
 * browser build so the caller falls back to an <input type="file">.
 */
export async function pickFiles(kind: PickKind): Promise<File[] | null> {
  if (!isDesktop) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { invoke } = await import('@tauri-apps/api/core');
  const res = await open({
    multiple: kind !== 'lesson',
    filters: PICK_FILTERS[kind],
    title: kind === 'pdf' ? 'Add PDF' : kind === 'image' ? 'Insert image' : 'Open lesson',
  });
  if (!res) return [];
  const paths = Array.isArray(res) ? res : [res];
  const files: File[] = [];
  for (const path of paths) {
    const buf = await invoke<ArrayBuffer>('read_file', { path });
    const name = path.split(/[\\/]/).pop() || 'file';
    const ext = name.split('.').pop()?.toLowerCase() || '';
    files.push(new File([buf], name, { type: MIME[ext] || '' }));
  }
  return files;
}

/* ------------------------------------------------------------------ */
/* Menu bar                                                            */
/* ------------------------------------------------------------------ */

export type MenuEntry =
  | { kind: 'item'; id: string; text: string; accel?: string; enabled?: boolean }
  | { kind: 'check'; id: string; text: string; accel?: string; checked: boolean; enabled?: boolean }
  | { kind: 'sep' };

export interface MenuSpec {
  text: string;
  items: MenuEntry[];
}

let menuGeneration = 0;

/**
 * Build and install the window's native menu bar.
 * Shortcut hints are shown with the Windows "text\tShortcut" convention instead of native
 * accelerators: the keys themselves stay with the app's keymap, so they respect remapping
 * and never fire while the teacher is typing in a text field.
 */
export async function installMenu(spec: MenuSpec[], onSelect: (id: string) => void) {
  if (!isDesktop) return;
  const gen = ++menuGeneration;
  const { Menu, Submenu, MenuItem, CheckMenuItem, PredefinedMenuItem } = await import('@tauri-apps/api/menu');
  const submenus = [];
  for (const sub of spec) {
    const items = [];
    for (const e of sub.items) {
      if (e.kind === 'sep') {
        items.push(await PredefinedMenuItem.new({ item: 'Separator' }));
        continue;
      }
      const text = e.accel ? `${e.text}\t${e.accel}` : e.text;
      const action = () => onSelect(e.id);
      items.push(
        e.kind === 'check'
          ? await CheckMenuItem.new({ id: e.id, text, checked: e.checked, enabled: e.enabled ?? true, action })
          : await MenuItem.new({ id: e.id, text, enabled: e.enabled ?? true, action })
      );
    }
    submenus.push(await Submenu.new({ text: sub.text, items }));
  }
  if (gen !== menuGeneration) return; // a newer menu was requested meanwhile
  const menu = await Menu.new({ items: submenus });
  await menu.setAsWindowMenu();
}

/**
 * Intercept the window close (X button, Alt+F4, File → Exit). `beforeClose` may finish a
 * recording or save; return false to keep the window open.
 */
export async function onWindowClose(beforeClose: () => Promise<boolean>): Promise<() => void> {
  if (!isDesktop) return () => {};
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  return w.onCloseRequested(async (event) => {
    event.preventDefault();
    if (await beforeClose()) await w.destroy();
  });
}

export async function closeWindow() {
  if (!isDesktop) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().close();
}
