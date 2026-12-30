import { describe, expect, it } from 'vitest';
import { clampPanelOffset } from './useDraggablePanel';

describe('clampPanelOffset', () => {
  const bounds = { left: 0, top: 0, width: 1280, height: 720 };
  const panel = { left: 14, top: 580, width: 320, height: 126 };

  it('allows normal drag inside bounds without modification', () => {
    expect(clampPanelOffset({ dx: 120, dy: -200 }, panel, bounds, 8)).toEqual({
      dx: 120,
      dy: -200,
    });
  });

  it('clamps left and top overflow to margin', () => {
    expect(clampPanelOffset({ dx: -100, dy: -900 }, panel, bounds, 8)).toEqual({
      dx: -6,
      dy: -572,
    });
  });

  it('clamps right and bottom overflow to margin', () => {
    expect(clampPanelOffset({ dx: 2000, dy: 300 }, panel, bounds, 8)).toEqual({
      dx: 938,
      dy: 6,
    });
  });

  it('handles offset container coordinates', () => {
    const offsetBounds = { left: 40, top: 56, width: 1200, height: 640 };
    const offsetPanel = { left: 54, top: 556, width: 320, height: 126 };
    // minLeft = 48 -> dx >= -6, minTop = 64 -> dy >= -492
    // maxLeft = 40 + 1200 - 8 - 320 = 912 -> dx <= 858
    // maxTop = 56 + 640 - 8 - 126 = 562 -> dy <= 6
    expect(clampPanelOffset({ dx: -50, dy: -600 }, offsetPanel, offsetBounds, 8)).toEqual({
      dx: -6,
      dy: -492,
    });
    expect(clampPanelOffset({ dx: 1000, dy: 100 }, offsetPanel, offsetBounds, 8)).toEqual({
      dx: 858,
      dy: 6,
    });
  });

  it('pins to top-left margin when container is smaller than panel', () => {
    const tinyBounds = { left: 0, top: 0, width: 200, height: 100 };
    expect(clampPanelOffset({ dx: 50, dy: 50 }, panel, tinyBounds, 8)).toEqual({
      dx: -6,
      dy: -572,
    });
  });

  it('rounds fractional coordinates to integer pixels', () => {
    expect(clampPanelOffset({ dx: 12.6, dy: -33.4 }, panel, bounds, 8)).toEqual({
      dx: 13,
      dy: -33,
    });
  });
});
