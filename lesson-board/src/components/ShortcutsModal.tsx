import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Plus, RotateCcw, Search, X } from 'lucide-react';
import { Modal } from './Modal';
import {
  ACTION_BY_ID,
  ACTION_GROUPS,
  ACTIONS,
  ActionId,
  defaultKeymap,
  eventToCombo,
  findConflict,
  FIXED_SHORTCUTS,
  formatCombo,
  Keymap,
  reservedReason,
} from '../keymap';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  keymap: Keymap;
  onChange: (next: Keymap) => void;
  isDesktop: boolean;
  globalHotkeys: boolean;
  onToggleGlobalHotkeys: () => void;
  globalHotkeyErrors: string[];
}

type Capture =
  | null
  | { action: ActionId; stage: 'listening' }
  | { action: ActionId; stage: 'conflict'; combo: string; other: ActionId }
  | { action: ActionId; stage: 'reserved'; combo: string; reason: string };

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  onClose,
  keymap,
  onChange,
  isDesktop,
  globalHotkeys,
  onToggleGlobalHotkeys,
  globalHotkeyErrors,
}) => {
  const [query, setQuery] = useState('');
  const [capture, setCapture] = useState<Capture>(null);
  const defaults = useMemo(() => defaultKeymap(), []);

  useEffect(() => {
    if (!open) {
      setCapture(null);
      setQuery('');
    }
  }, [open]);

  // While listening, swallow every key so nothing else in the app reacts.
  useEffect(() => {
    if (!capture || capture.stage !== 'listening') return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setCapture(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return; // waiting for a non-modifier key
      const reason = reservedReason(combo);
      if (reason) {
        setCapture({ action: capture.action, stage: 'reserved', combo, reason });
        return;
      }
      if ((keymap[capture.action] || []).includes(combo)) {
        setCapture(null);
        return;
      }
      const other = findConflict(keymap, combo, capture.action);
      if (other) {
        setCapture({ action: capture.action, stage: 'conflict', combo, other });
        return;
      }
      onChange({ ...keymap, [capture.action]: [...(keymap[capture.action] || []), combo] });
      setCapture(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capture, keymap, onChange]);

  const assignReplacing = (action: ActionId, combo: string, other: ActionId) => {
    onChange({
      ...keymap,
      [other]: (keymap[other] || []).filter((c) => c !== combo),
      [action]: [...(keymap[action] || []), combo],
    });
    setCapture(null);
  };

  const removeCombo = (action: ActionId, combo: string) => {
    onChange({ ...keymap, [action]: (keymap[action] || []).filter((c) => c !== combo) });
  };

  const q = query.trim().toLowerCase();
  const visible = ACTIONS.filter(
    (a) =>
      !q ||
      a.label.toLowerCase().includes(q) ||
      a.group.toLowerCase().includes(q) ||
      (keymap[a.id] || []).some((c) => formatCombo(c).toLowerCase().includes(q))
  );

  const changedCount = ACTIONS.filter((a) => !sameList(keymap[a.id] || [], defaults[a.id])).length;

  return (
    <Modal
      open={open}
      onClose={() => (capture ? setCapture(null) : onClose())}
      title="Keyboard shortcuts"
      icon={<Keyboard size={18} className="accent-icon" />}
      width={760}
      footer={
        <>
          <span className="muted-note">
            Shortcuts follow the physical key, so they work in Latin, Cyrillic and other keyboard layouts.
          </span>
          <button
            className="icon-btn"
            disabled={changedCount === 0}
            onClick={() => onChange(defaultKeymap())}
            title="Restore every shortcut to its default"
          >
            <RotateCcw size={14} />
            <span>Reset all{changedCount ? ` (${changedCount})` : ''}</span>
          </button>
        </>
      }
    >
      <div className="sc-toolbar">
        <label className="search-field">
          <Search size={14} />
          <input
            className="search-input"
            placeholder="Search actions or keys"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </label>
        {isDesktop && (
          <label className="inline-toggle" title="F9 / F10 / M keep working while you present in another app">
            <button
              type="button"
              role="switch"
              aria-checked={globalHotkeys}
              className={`switch ${globalHotkeys ? 'on' : ''}`}
              onClick={onToggleGlobalHotkeys}
            />
            <span>Recording keys work in other apps</span>
          </label>
        )}
      </div>
      {isDesktop && globalHotkeys && globalHotkeyErrors.length > 0 && (
        <div className="notice warn">
          Another program already uses {globalHotkeyErrors.join(', ')}. Pick different keys for those actions.
        </div>
      )}

      {ACTION_GROUPS.map((group) => {
        const rows = visible.filter((a) => a.group === group);
        if (!rows.length) return null;
        return (
          <section key={group} className="sc-group">
            <h3 className="sc-group-title">{group}</h3>
            {rows.map((a) => {
              const combos = keymap[a.id] || [];
              const isCapturing = capture?.action === a.id;
              const modified = !sameList(combos, defaults[a.id]);
              return (
                <div key={a.id} className={`sc-row ${isCapturing ? 'capturing' : ''}`}>
                  <div className="sc-label">
                    <span>{a.label}</span>
                    {a.globalCapable && isDesktop && globalHotkeys && <span className="badge-pill">global</span>}
                  </div>
                  <div className="sc-keys">
                    {combos.map((c) => (
                      <span key={c} className="kbd-chip">
                        <span className="kbd">{formatCombo(c)}</span>
                        <button
                          className="chip-x"
                          onClick={() => removeCombo(a.id, c)}
                          aria-label={`Remove ${formatCombo(c)} from ${a.label}`}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                    {!combos.length && !isCapturing && <span className="sc-none">Not set</span>}
                    {isCapturing && capture?.stage === 'listening' && (
                      <span className="kbd listening">Press keys… Esc cancels</span>
                    )}
                    {!isCapturing && (
                      <button className="mini-icon-btn" onClick={() => setCapture({ action: a.id, stage: 'listening' })} title="Add shortcut">
                        <Plus size={13} />
                      </button>
                    )}
                    <button
                      className="mini-icon-btn"
                      style={{ visibility: modified ? 'visible' : 'hidden' }}
                      onClick={() => onChange({ ...keymap, [a.id]: [...defaults[a.id]] })}
                      title="Reset to default"
                    >
                      <RotateCcw size={12} />
                    </button>
                  </div>
                  {isCapturing && capture?.stage === 'conflict' && (
                    <div className="sc-conflict">
                      <span>
                        <span className="kbd">{formatCombo(capture.combo)}</span> is already used by{' '}
                        <b>{ACTION_BY_ID[capture.other].label}</b>.
                      </span>
                      <span className="sc-conflict-actions">
                        <button className="icon-btn primary" onClick={() => assignReplacing(a.id, capture.combo, capture.other)}>
                          Move it here
                        </button>
                        <button className="icon-btn" onClick={() => setCapture({ action: a.id, stage: 'listening' })}>
                          Try another key
                        </button>
                        <button className="icon-btn" onClick={() => setCapture(null)}>
                          Cancel
                        </button>
                      </span>
                    </div>
                  )}
                  {isCapturing && capture?.stage === 'reserved' && (
                    <div className="sc-conflict">
                      <span>
                        <span className="kbd">{formatCombo(capture.combo)}</span> can't be used: {capture.reason}.
                      </span>
                      <span className="sc-conflict-actions">
                        <button className="icon-btn primary" onClick={() => setCapture({ action: a.id, stage: 'listening' })}>
                          Try another key
                        </button>
                        <button className="icon-btn" onClick={() => setCapture(null)}>
                          Cancel
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}

      {!q && (
        <section className="sc-group">
          <h3 className="sc-group-title">Always available</h3>
          {FIXED_SHORTCUTS.map((f) => (
            <div key={f.label} className="sc-row">
              <div className="sc-label">{f.label}</div>
              <div className="sc-keys">
                <span className="kbd">{f.keys}</span>
              </div>
            </div>
          ))}
        </section>
      )}
      {q && visible.length === 0 && <div className="empty-note">No action matches “{query}”.</div>}
    </Modal>
  );
};
