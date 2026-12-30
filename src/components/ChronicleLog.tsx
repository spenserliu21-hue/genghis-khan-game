import React, { useState } from 'react';
import { ChevronDown, ChevronUp, GripHorizontal, RotateCcw, ScrollText } from 'lucide-react';
import { SEASON_LABELS } from '../data/cultures';
import { useDraggablePanel } from '../hooks/useDraggablePanel';
import type { LogEntry } from '../types/game';

interface ChronicleLogProps {
  logs: LogEntry[];
  hasBottomLeftCityCard?: boolean;
}

export const ChronicleLog: React.FC<ChronicleLogProps> = ({
  logs,
  hasBottomLeftCityCard = false,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const {
    containerRef,
    isDragging,
    hasMoved,
    dragHandleProps,
    consumeDidDrag,
    resetOffset,
    containerStyle,
  } = useDraggablePanel({
    storageKey: 'gk_panel_offset_chronicle',
    reclampDeps: [hasBottomLeftCityCard, collapsed],
  });

  const boxClass = [
    'chronicle-box',
    hasBottomLeftCityCard ? 'has-city-card' : '',
    isDragging ? 'is-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={containerRef}
      className={boxClass}
      style={containerStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className="chronicle-header"
        title="按住拖曳移動位置・點擊收合／展開"
        {...dragHandleProps}
        onClick={() => {
          if (consumeDidDrag()) return;
          setCollapsed((v) => !v);
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <GripHorizontal size={13} className="panel-drag-grip" />
          <ScrollText size={14} />
          歐亞編年史（{logs.length}）
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {hasMoved && (
            <button
              type="button"
              className="panel-reset-btn"
              data-no-drag="true"
              title="恢復預設位置"
              onClick={(e) => {
                e.stopPropagation();
                resetOffset();
              }}
            >
              <RotateCcw size={11} />
            </button>
          )}
          {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </div>

      {!collapsed && (
        <div className="chronicle-list">
          {logs.map((entry) => (
            <div key={entry.id} className={`chronicle-item type-${entry.type}`}>
              <span style={{ color: '#bba98b', marginRight: 6 }}>
                [{entry.year}
                {SEASON_LABELS[entry.season]}]
              </span>
              {entry.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
