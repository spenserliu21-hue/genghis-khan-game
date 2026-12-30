import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FACTION_COLOR_PRESETS } from '../engine/gameEngine';

interface FactionColorButtonProps {
  factionId: string;
  factionName: string;
  color: string;
  size?: number;
  title?: string;
  onChangeColor: (factionId: string, color: string, accentColor?: string) => void;
}

const POPOVER_W = 212;
const POPOVER_H = 156;

/**
 * 可點擊的勢力色圓點，開啟以 Portal + fixed 定位的色盤浮層，
 * 不會被 `.top-bar` 或表格的 `overflow` 裁切。
 */
export const FactionColorButton: React.FC<FactionColorButtonProps> = ({
  factionId,
  factionName,
  color,
  size = 12,
  title,
  onChangeColor,
}) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 16, top: 56 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    let left = rect.left;
    let top = rect.bottom + 8;
    if (left + POPOVER_W > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - POPOVER_W - 10);
    }
    if (top + POPOVER_H > window.innerHeight - 10) {
      top = Math.max(10, rect.top - POPOVER_H - 8);
    }
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const normalized = color.toLowerCase();

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="faction-color-trigger"
        style={{ backgroundColor: color, width: size, height: size }}
        title={title ?? `點擊更改「${factionName}」勢力顏色`}
        aria-label={`更改「${factionName}」勢力顏色`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="faction-color-popover"
            style={{ left: pos.left, top: pos.top }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="faction-color-title">更改「{factionName}」勢力色</div>
            <div className="faction-color-grid">
              {FACTION_COLOR_PRESETS.map((p) => {
                const active = p.color.toLowerCase() === normalized;
                return (
                  <button
                    key={p.color}
                    type="button"
                    className={`faction-color-swatch${active ? ' is-active' : ''}`}
                    style={{ backgroundColor: p.color }}
                    title={`${p.label}（${p.color}）`}
                    onClick={() => {
                      onChangeColor(factionId, p.color, p.accent);
                      setOpen(false);
                    }}
                  />
                );
              })}
            </div>
            <label className="faction-color-custom-row">
              <span>自訂色碼</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="faction-color-hex">{color.toUpperCase()}</span>
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#d4a13d'}
                  onChange={(e) => onChangeColor(factionId, e.target.value)}
                />
              </div>
            </label>
          </div>,
          document.body
        )}
    </>
  );
};
