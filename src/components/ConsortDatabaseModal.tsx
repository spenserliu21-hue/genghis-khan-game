import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Download,
  Pencil,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { CONSORT_DATABASE_LIMIT } from '../data/consortDatabase';
import { CULTURES } from '../data/cultures';
import { TENDENCY_META } from '../engine/banquetEngine';
import { getUsedConsortDatabaseIds } from '../engine/royalFamily';
import type { ConsortTendency, CultureId, GameState } from '../types/game';
import {
  clearConsortOverride,
  exportConsortOverridesJson,
  getMergedConsortDatabase,
  importConsortOverridesJson,
  resizeImageFileToDataUrl,
  saveConsortOverride,
} from '../utils/consortPhotoStore';

interface ConsortDatabaseModalProps {
  state?: GameState | null;
  onClose: () => void;
  onNotify?: (text: string, kind?: 'info' | 'error') => void;
}

const PAGE_SIZE = 24;

type StatusFilter = 'all' | 'active' | 'unused' | 'initial' | 'event' | 'custom';

export const ConsortDatabaseModal: React.FC<ConsortDatabaseModalProps> = ({
  state = null,
  onClose,
  onNotify,
}) => {
  const [refreshTick, setRefreshTick] = useState(0);
  const [banner, setBanner] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);
  const [query, setQuery] = useState('');
  const [cultureFilter, setCultureFilter] = useState<CultureId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editTendency, setEditTendency] = useState<ConsortTendency>('scholarship');

  const uploadTargetIdRef = useRef<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const showNotice = (text: string, kind: 'info' | 'error' = 'info') => {
    setBanner({ text, kind });
    onNotify?.(text, kind);
  };

  const entries = useMemo(() => getMergedConsortDatabase(), [refreshTick]);
  const usedIds = useMemo(
    () => (state ? getUsedConsortDatabaseIds(state) : new Set<string>()),
    [state]
  );
  const customCount = useMemo(
    () => entries.filter((e) => e.hasCustomPhoto || e.hasCustomMeta).length,
    [entries]
  );

  // 計算每位后妃目前在世界中的歸屬狀態（遊戲外模式顯示資料庫分類）
  const statusById = useMemo(() => {
    const map = new Map<string, string>();
    if (!state) return map;
    for (const faction of Object.values(state.factions)) {
      for (const c of faction.harem ?? []) {
        map.set(c.id, `${faction.name}・後宮`);
      }
    }
    for (const [genId, spouse] of Object.entries(state.generalSpouses ?? {})) {
      const gen = state.generals[genId];
      map.set(spouse.id, gen ? `${gen.name}・夫人` : '已婚眷屬');
    }
    for (const offer of state.pendingConsortOffers ?? []) {
      map.set(offer.consort.id, '待裁決事件');
    }
    return map;
  }, [state]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (cultureFilter !== 'all' && e.culture !== cultureFilter) return false;
      const isUsed = usedIds.has(e.id);
      if (statusFilter === 'active' && !isUsed) return false;
      if (statusFilter === 'unused' && isUsed) return false;
      if (statusFilter === 'initial' && !e.initialFactionId) return false;
      if (statusFilter === 'event' && !e.eventOnly) return false;
      if (statusFilter === 'custom' && !e.hasCustomPhoto && !e.hasCustomMeta) return false;
      if (q) {
        const match =
          e.id.toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q) ||
          e.title.toLowerCase().includes(q) ||
          e.photoFile.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [entries, query, cultureFilter, statusFilter, usedIds]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const usedCount = usedIds.size;
  const remainingCount = Math.max(0, CONSORT_DATABASE_LIMIT - usedCount);

  const handleTriggerPhotoUpload = (id: string) => {
    uploadTargetIdRef.current = id;
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
      photoInputRef.current.click();
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetIdRef.current;
    if (!file || !targetId) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 256);
      saveConsortOverride(targetId, { portraitDataUrl: dataUrl });
      setRefreshTick((t) => t + 1);
      showNotice(`已更新 ${targetId} 的照片！`, 'info');
    } catch {
      showNotice('圖片讀取失敗，請改選 JPG / PNG / WebP 檔案。', 'error');
    }
  };

  const handleOpenEdit = (entry: (typeof entries)[number]) => {
    setEditingId(entry.id);
    setEditName(entry.name);
    setEditTitle(entry.title);
    setEditTendency(entry.tendency);
  };

  const handleSaveEdit = () => {
    if (!editingId) return;
    saveConsortOverride(editingId, {
      name: editName,
      title: editTitle,
      tendency: editTendency,
    });
    setRefreshTick((t) => t + 1);
    showNotice(`已更新 ${editingId} 的資料！`, 'info');
    setEditingId(null);
  };

  const handleResetEntry = (id: string) => {
    clearConsortOverride(id);
    setRefreshTick((t) => t + 1);
    showNotice(`已將 ${id} 還原為預設照片與資料。`, 'info');
  };

  const handleExport = () => {
    const json = exportConsortOverridesJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'consort_database_overrides.json';
    a.click();
    URL.revokeObjectURL(url);
    showNotice('已匯出后妃照片與資料更新檔。', 'info');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importConsortOverridesJson(text);
      if (!res.ok) {
        showNotice(res.error ?? '匯入失敗。', 'error');
        return;
      }
      setRefreshTick((t) => t + 1);
      showNotice(`已成功匯入 ${res.count} 位后妃的自訂更新！`, 'info');
    } catch {
      showNotice('匯入檔案讀取失敗。', 'error');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box modal-lg"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 1080, width: '96vw' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={18} color="#f0c067" />
            <span>
              歐亞后妃資料庫（上限 {CONSORT_DATABASE_LIMIT} 位・可更新照片與資料）
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn btn-sm" onClick={handleExport}>
              <Download size={13} /> 匯出更新
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={13} /> 匯入更新
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handlePhotoFileChange}
        />
        <input
          ref={importInputRef}
          type="file"
          accept="application/json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '78vh' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 8,
              background: 'rgba(240,192,103,0.1)',
              border: '1px solid rgba(240,192,103,0.35)',
              marginBottom: 10,
              fontSize: 12.5,
            }}
          >
            <div>
              {state ? (
                <>
                  已登場：<strong style={{ color: '#f0c067' }}>{usedCount}</strong> /{' '}
                  {CONSORT_DATABASE_LIMIT} 位（尚餘{' '}
                  <strong style={{ color: '#9cd177' }}>{remainingCount}</strong> 位未登場）
                </>
              ) : (
                <>
                  資料庫容量上限：<strong style={{ color: '#f0c067' }}>{CONSORT_DATABASE_LIMIT}</strong>{' '}
                  位（已自訂更新 <strong style={{ color: '#9cd177' }}>{customCount}</strong> 位）
                </>
              )}
            </div>
            <div style={{ color: '#d8c298', fontSize: 11.5 }}>
              實體照片路徑：<code>public/assets/consorts/consort_001.svg ～ consort_300.svg、consort_301.webp ～ consort_320.webp</code>
            </div>
          </div>

          {banner && (
            <div
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                marginBottom: 10,
                fontSize: 12.5,
                color: banner.kind === 'error' ? '#ffb4a8' : '#b7e89b',
                background:
                  banner.kind === 'error'
                    ? 'rgba(245,165,153,0.14)'
                    : 'rgba(156,209,119,0.14)',
                border: `1px solid ${banner.kind === 'error' ? 'rgba(245,165,153,0.45)' : 'rgba(156,209,119,0.45)'}`,
              }}
            >
              {banner.text}
            </div>
          )}

          {/* 篩選列 */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 9,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#bba98b',
                }}
              />
              <input
                type="text"
                className="input-field"
                style={{ width: '100%', paddingLeft: 28 }}
                placeholder="搜尋編號（CONSORT-001）、姓名、稱號..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <select
              className="input-field"
              value={cultureFilter}
              onChange={(e) => {
                setCultureFilter(e.target.value as CultureId | 'all');
                setPage(0);
              }}
            >
              <option value="all">全部 13 文化圈</option>
              {(Object.keys(CULTURES) as CultureId[]).map((c) => (
                <option key={c} value={c}>
                  {CULTURES[c].name}
                </option>
              ))}
            </select>

            <select
              className="input-field"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(0);
              }}
            >
              <option value="all">全部狀態</option>
              {state ? (
                <>
                  <option value="active">已登場</option>
                  <option value="unused">未登場</option>
                </>
              ) : (
                <>
                  <option value="initial">開局預設皇后</option>
                  <option value="event">歷史事件限定</option>
                </>
              )}
              <option value="custom">已自訂照片／資料</option>
            </select>
          </div>

          {/* 卡片網格 */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: 10,
            }}
          >
            {pageItems.map((entry) => {
              const worldStatus = state
                ? (statusById.get(entry.id) ?? '未登場')
                : entry.initialFactionId
                  ? '開局預設'
                  : entry.eventOnly
                    ? '歷史事件限定'
                    : '歐亞名妃池';
              const isUsed = state
                ? statusById.has(entry.id)
                : Boolean(entry.initialFactionId || entry.eventOnly);
              const isCustomized = entry.hasCustomPhoto || entry.hasCustomMeta;
              const meta = TENDENCY_META[entry.tendency];
              return (
                <div
                  key={entry.id}
                  className="panel-card"
                  style={{
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    borderColor: isCustomized
                      ? 'rgba(156,209,119,0.65)'
                      : isUsed
                        ? 'rgba(240,192,103,0.5)'
                        : undefined,
                  }}
                >
                  <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
                    <img
                      src={entry.portraitUrl}
                      alt={entry.name}
                      style={{
                        width: 58,
                        height: 58,
                        borderRadius: 10,
                        objectFit: 'cover',
                        border: '1.5px solid rgba(240,192,103,0.5)',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
                      <div style={{ fontSize: 10.5, color: '#bba98b', fontFamily: 'monospace' }}>
                        {entry.id} {entry.hasCustomPhoto ? '• 自訂照' : ''}
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: '#fff5df' }}>
                        {entry.name}
                      </div>
                      <div style={{ fontSize: 11, color: '#f0d8a8' }}>
                        {entry.title}
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: 11, color: '#d7c8ab', lineHeight: 1.55 }}>
                    <div>
                      文化：{CULTURES[entry.culture]?.shortName} ｜ 傾向：{meta.label}
                    </div>
                    <div style={{ color: isUsed ? '#ffd86b' : '#9ab09e' }}>
                      狀態：{worldStatus}
                    </div>
                    <div style={{ fontSize: 10, color: '#9c8c72', fontFamily: 'monospace' }}>
                      {entry.photoFile}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 5, marginTop: 'auto' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ flex: 1, fontSize: 11, padding: '3px 6px' }}
                      onClick={() => handleTriggerPhotoUpload(entry.id)}
                    >
                      <Camera size={12} /> 更新照片
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ fontSize: 11, padding: '3px 7px' }}
                      title="編輯姓名／稱號／傾向"
                      onClick={() => handleOpenEdit(entry)}
                    >
                      <Pencil size={12} />
                    </button>
                    {isCustomized && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ fontSize: 11, padding: '3px 7px' }}
                        title="還原預設"
                        onClick={() => handleResetEntry(entry.id)}
                      >
                        <RotateCcw size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 分頁 */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 12,
              marginTop: 14,
              fontSize: 12.5,
            }}
          >
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              上一頁
            </button>
            <span>
              第 {safePage + 1} / {totalPages} 頁（共 {filtered.length} 位）
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              下一頁
            </button>
          </div>
        </div>

        {/* 編輯資料小視窗 */}
        {editingId && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1200,
            }}
            onClick={() => setEditingId(null)}
          >
            <div
              className="modal-card"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: 400, width: '90vw' }}
            >
              <div className="modal-header">
                <h3>編輯后妃資料（{editingId}）</h3>
                <button type="button" className="btn btn-sm" onClick={() => setEditingId(null)}>
                  <X size={14} />
                </button>
              </div>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>姓名</span>
                  <input
                    className="input-field"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </label>
                <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>稱號</span>
                  <input
                    className="input-field"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </label>
                <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>宴會文化傾向</span>
                  <select
                    className="input-field"
                    value={editTendency}
                    onChange={(e) => setEditTendency(e.target.value as ConsortTendency)}
                  >
                    {(Object.keys(TENDENCY_META) as ConsortTendency[]).map((t) => (
                      <option key={t} value={t}>
                        {TENDENCY_META[t].label}（{TENDENCY_META[t].hint}）
                      </option>
                    ))}
                  </select>
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  <button type="button" className="btn btn-sm" onClick={() => setEditingId(null)}>
                    取消
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" onClick={handleSaveEdit}>
                    儲存更新
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
