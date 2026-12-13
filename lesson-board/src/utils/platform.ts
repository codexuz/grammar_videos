/**
 * Thin platform layer: the same UI runs in a browser tab or inside the Tauri desktop shell.
 * Desktop-only capabilities are loaded lazily so the web build never pulls Tauri code paths.
 */

export const isDesktop =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>);

async function invoke<T>(cmd: string, args?: unknown, options?: { headers: Record<string, string> }) {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args as Record<string, unknown>, options);
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

function browserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Save a blob. Desktop: native "Save as" dialog. Browser: download.
 * Returns the saved path (desktop), the file name (browser), or null if cancelled.
 */
export async function saveBlobAs(
  blob: Blob,
  suggestedName: string,
  filters: FileFilter[] = []
): Promise<string | null> {
  if (!isDesktop) {
    browserDownload(blob, suggestedName);
    return suggestedName;
  }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: suggestedName, filters });
  if (!path) return null;
  const id = await invoke<number>('file_open', { path, append: false });
  try {
    await writeFileChunk(id, new Uint8Array(await blob.arrayBuffer()));
  } finally {
    await invoke('file_close', { id });
  }
  return path;
}

export async function writeFileChunk(id: number, bytes: Uint8Array) {
  await invoke('file_write', bytes, { headers: { 'x-file-id': String(id) } });
}

export async function closeFile(id: number) {
  await invoke('file_close', { id });
}

/** Create a new recording file; returns its handle and absolute path. */
export async function openRecordingFile(dir: string, fileName: string): Promise<{ id: number; path: string }> {
  const [id, path] = await invoke<[number, string]>('rec_open', { dir: dir || null, name: fileName });
  return { id, path };
}

export async function defaultRecordingsDir(): Promise<string> {
  if (!isDesktop) return '';
  return invoke<string>('default_recordings_dir');
}

export async function pickFolder(current?: string): Promise<string | null> {
  if (!isDesktop) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ directory: true, defaultPath: current || undefined });
  return typeof res === 'string' ? res : null;
}

export async function revealPath(path: string) {
  if (isDesktop) await invoke('reveal_path', { path });
}

export async function openPath(path: string) {
  if (isDesktop) await invoke('open_path', { path });
}

export async function toggleFullscreen(): Promise<boolean> {
  if (isDesktop) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    const next = !(await w.isFullscreen());
    await w.setFullscreen(next);
    return next;
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return false;
  }
  await document.documentElement.requestFullscreen();
  return true;
}

/** OS-wide hotkeys (desktop only). Returns the accelerators that failed to register. */
export async function setGlobalHotkeys(
  bindings: { accelerator: string; onPress: () => void }[]
): Promise<string[]> {
  if (!isDesktop) return [];
  const gs = await import('@tauri-apps/plugin-global-shortcut');
  await gs.unregisterAll();
  const failed: string[] = [];
  for (const b of bindings) {
    try {
      await gs.register(b.accelerator, (e) => {
        if (e.state === 'Pressed') b.onPress();
      });
    } catch {
      failed.push(b.accelerator);
    }
  }
  return failed;
}
