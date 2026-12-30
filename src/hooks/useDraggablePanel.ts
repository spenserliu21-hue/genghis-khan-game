import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';

export interface PanelOffset {
  dx: number;
  dy: number;
}

export interface SimpleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const DRAG_THRESHOLD_PX = 4;
const DEFAULT_MARGIN_PX = 8;

/**
 * 計算使面板在套用位移 (dx, dy) 後仍完整留在 boundsRect 內（保留 margin 邊界）的合法位移。
 * baseRect 為「尚未套用 transform 位移」時面板的視口矩形。
 */
export function clampPanelOffset(
  desired: PanelOffset,
  baseRect: SimpleRect,
  boundsRect: SimpleRect,
  margin: number = DEFAULT_MARGIN_PX
): PanelOffset {
  const minLeft = boundsRect.left + margin;
  const minTop = boundsRect.top + margin;
  const maxLeft = boundsRect.left + boundsRect.width - margin - baseRect.width;
  const maxTop = boundsRect.top + boundsRect.height - margin - baseRect.height;

  // 若容器比面板還小，至少保留左上邊界不跑出容器
  const clampedLeft =
    maxLeft < minLeft
      ? minLeft
      : Math.min(Math.max(baseRect.left + desired.dx, minLeft), maxLeft);
  const clampedTop =
    maxTop < minTop
      ? minTop
      : Math.min(Math.max(baseRect.top + desired.dy, minTop), maxTop);

  return {
    dx: Math.round(clampedLeft - baseRect.left),
    dy: Math.round(clampedTop - baseRect.top),
  };
}

function loadSavedOffset(storageKey: string): PanelOffset {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { dx: 0, dy: 0 };
    const parsed = JSON.parse(raw) as Partial<PanelOffset>;
    if (
      typeof parsed?.dx === 'number' &&
      Number.isFinite(parsed.dx) &&
      typeof parsed?.dy === 'number' &&
      Number.isFinite(parsed.dy)
    ) {
      return { dx: Math.round(parsed.dx), dy: Math.round(parsed.dy) };
    }
  } catch {
    // 忽略儲存區錯誤
  }
  return { dx: 0, dy: 0 };
}

function saveOffset(storageKey: string, offset: PanelOffset): void {
  try {
    if (offset.dx === 0 && offset.dy === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(offset));
    }
  } catch {
    // 忽略儲存區錯誤
  }
}

function getBoundsRect(el: HTMLElement): SimpleRect {
  const parent = el.offsetParent as HTMLElement | null;
  if (parent) {
    const r = parent.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  return {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

interface UseDraggablePanelOptions {
  storageKey: string;
  margin?: number;
  reclampDeps?: readonly unknown[];
}

export function useDraggablePanel({
  storageKey,
  margin = DEFAULT_MARGIN_PX,
  reclampDeps = [],
}: UseDraggablePanelOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState<PanelOffset>(() => loadSavedOffset(storageKey));
  const [isDragging, setIsDragging] = useState(false);

  const offsetRef = useRef<PanelOffset>(offset);
  offsetRef.current = offset;

  const didDragRef = useRef(false);

  const reclamp = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const cur = offsetRef.current;
    if (cur.dx === 0 && cur.dy === 0) return;

    const rect = el.getBoundingClientRect();
    const baseRect: SimpleRect = {
      left: rect.left - cur.dx,
      top: rect.top - cur.dy,
      width: rect.width,
      height: rect.height,
    };
    const boundsRect = getBoundsRect(el);
    const next = clampPanelOffset(cur, baseRect, boundsRect, margin);
    if (next.dx !== cur.dx || next.dy !== cur.dy) {
      offsetRef.current = next;
      setOffset(next);
      saveOffset(storageKey, next);
    }
  }, [margin, storageKey]);

  // 掛載後下一幀、視窗縮放、或外部位置條件變動時重新夾緊
  useEffect(() => {
    const raf = window.requestAnimationFrame(reclamp);
    window.addEventListener('resize', reclamp);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', reclamp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reclamp, ...reclampDeps]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, [data-no-drag="true"]')) {
        return;
      }

      const el = containerRef.current;
      if (!el) return;

      e.stopPropagation();
      didDragRef.current = false;

      const startX = e.clientX;
      const startY = e.clientY;
      const origOffset = offsetRef.current;
      const rect = el.getBoundingClientRect();
      const baseRect: SimpleRect = {
        left: rect.left - origOffset.dx,
        top: rect.top - origOffset.dy,
        width: rect.width,
        height: rect.height,
      };
      const boundsRect = getBoundsRect(el);
      let moved = false;

      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaX = moveEvent.clientX - startX;
        const deltaY = moveEvent.clientY - startY;
        if (!moved && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PX) {
          return;
        }
        if (!moved) {
          moved = true;
          didDragRef.current = true;
          setIsDragging(true);
        }
        const desired: PanelOffset = {
          dx: origOffset.dx + deltaX,
          dy: origOffset.dy + deltaY,
        };
        const clamped = clampPanelOffset(desired, baseRect, boundsRect, margin);
        offsetRef.current = clamped;
        setOffset(clamped);
      };

      const finishDrag = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        if (moved) {
          setIsDragging(false);
          saveOffset(storageKey, offsetRef.current);
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
    },
    [margin, storageKey]
  );

  const consumeDidDrag = useCallback(() => {
    const val = didDragRef.current;
    didDragRef.current = false;
    return val;
  }, []);

  const resetOffset = useCallback(() => {
    const zero = { dx: 0, dy: 0 };
    offsetRef.current = zero;
    setOffset(zero);
    saveOffset(storageKey, zero);
  }, [storageKey]);

  const hasMoved = offset.dx !== 0 || offset.dy !== 0;

  const containerStyle: CSSProperties | undefined = hasMoved
    ? { transform: `translate3d(${offset.dx}px, ${offset.dy}px, 0)` }
    : undefined;

  return {
    containerRef,
    offset,
    isDragging,
    hasMoved,
    dragHandleProps: { onPointerDown },
    consumeDidDrag,
    resetOffset,
    containerStyle,
  };
}
