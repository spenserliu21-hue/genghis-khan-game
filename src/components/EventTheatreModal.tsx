import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clapperboard, X } from 'lucide-react';
import {
  buildTheatreEntries,
  THEATRE_CATEGORY_LABELS,
  type TheatreCategory,
  type TheatreEntry,
} from '../utils/eventArt';

interface EventTheatreModalProps {
  /** 關閉瀏覽器（不需遊戲狀態，標題畫面即可開啟）。 */
  onClose: () => void;
}

type Filter = 'all' | TheatreCategory;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '全部 34 則' },
  { id: 'historical', label: THEATRE_CATEGORY_LABELS.historical },
  { id: 'encounter', label: THEATRE_CATEGORY_LABELS.encounter },
];

/**
 * 事件劇場瀏覽器（Phase 3C 劇場）。
 * 標題畫面「事件劇場」按鈕開啟：列出全部 34 則歷史事件與季節奇遇
 * （名稱、所屬類別、配圖、簡述），點縮圖或用上／下則逐則瀏覽。
 * 資料與遊戲內事件視窗共用同一份來源（src/utils/eventArt.ts），
 * 不需要開局、不需要 GameState。
 */
export default function EventTheatreModal({ onClose }: EventTheatreModalProps) {
  const entries = useMemo(() => buildTheatreEntries(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string>(entries[0]?.id ?? '');

  const visible = entries.filter((e) => filter === 'all' || e.category === filter);
  const selected: TheatreEntry | undefined =
    visible.find((e) => e.id === selectedId) ?? visible[0];
  const selectedIndex = selected ? visible.findIndex((e) => e.id === selected.id) : -1;

  const goStep = (step: 1 | -1) => {
    if (visible.length === 0 || selectedIndex < 0) return;
    const next = visible[(selectedIndex + step + visible.length) % visible.length];
    setSelectedId(next.id);
  };

  return (
    <div className="modal-backdrop">
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}
      >
        <div className="modal-header">
          <h2>
            <Clapperboard size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            事件劇場
          </h2>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: '#bba98b' }}>
              歷史事件 22 則 · 季節奇遇 12 類
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onClose}
              aria-label="關閉事件劇場"
            >
              <X size={14} />
            </button>
          </span>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${filter === f.id ? 'btn-primary' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          {selected && (
            <div key={selected.id}>
              <div className="event-art-wrap">
                <img
                  className="event-art-img"
                  src={selected.image}
                  alt={selected.name}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 17 }}>
                  {selected.id}・{selected.name}
                </h3>
                <span style={{ fontSize: 12, color: '#bba98b', whiteSpace: 'nowrap' }}>
                  {selected.categoryLabel}
                  {visible.length > 0 ? ` · ${selectedIndex + 1}／${visible.length}` : ''}
                </span>
              </div>
              <p
                className="event-fade-up"
                style={{ margin: '0 0 12px', lineHeight: 1.7 }}
              >
                {selected.narrative}
              </p>
              <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                <button type="button" className="btn btn-sm" onClick={() => goStep(-1)}>
                  <ChevronLeft size={14} />
                  上則
                </button>
                <button type="button" className="btn btn-sm" onClick={() => goStep(1)}>
                  下則
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="theatre-grid">
            {visible.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`theatre-thumb ${selected?.id === entry.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(entry.id)}
              >
                <img
                  src={entry.image}
                  alt={entry.name}
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <div style={{ padding: '6px 8px', fontSize: 12, lineHeight: 1.5 }}>
                  <div style={{ fontWeight: 700 }}>{entry.name}</div>
                  <div style={{ color: '#bba98b' }}>
                    {entry.id} · {entry.categoryLabel}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
