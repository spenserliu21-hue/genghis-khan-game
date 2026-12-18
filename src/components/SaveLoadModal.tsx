import React, { useRef, useState } from 'react';
import { Download, Trash2, Upload, X } from 'lucide-react';
import type { GameState } from '../types/game';
import {
  deleteSaveSlot,
  exportSaveToJson,
  importSaveFromJson,
  listSaveSlots,
  loadGameFromSlot,
  saveGameToSlot,
} from '../utils/storage';

interface SaveLoadModalProps {
  currentState: GameState | null;
  onClose: () => void;
  onLoadState: (state: GameState) => void;
  onNotify: (msg: string) => void;
}

export const SaveLoadModal: React.FC<SaveLoadModalProps> = ({
  currentState,
  onClose,
  onLoadState,
  onNotify,
}) => {
  const [, setRefresh] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const slots = listSaveSlots();

  const handleSave = (slotId: string, label: string) => {
    if (!currentState) return;
    const ok = saveGameToSlot(slotId, label, currentState);
    setRefresh((v) => v + 1);
    onNotify(ok ? `已儲存至「${label}」` : '存檔失敗，瀏覽器儲存空間可能已滿。');
  };

  const handleLoad = (slotId: string) => {
    const loaded = loadGameFromSlot(slotId);
    if (!loaded) {
      onNotify('讀取失敗或存檔已損毀。');
      return;
    }
    onLoadState(loaded);
    onClose();
  };

  const handleDelete = (slotId: string) => {
    deleteSaveSlot(slotId);
    setRefresh((v) => v + 1);
  };

  const handleExport = () => {
    if (!currentState) return;
    const json = exportSaveToJson(currentState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eurasia_${currentState.playerFactionId}_${currentState.year}_${currentState.season}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const imported = importSaveFromJson(text);
    if (!imported) {
      onNotify('匯入失敗：檔案格式不是有效的遊戲存檔 JSON。');
      return;
    }
    onLoadState(imported);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>存檔與讀取</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {slots.map((slot) => (
            <div key={slot.slotId} className="save-slot-row">
              <div>
                <div style={{ fontWeight: 700, color: '#f5e5c3' }}>{slot.defaultLabel}</div>
                {slot.meta ? (
                  <div style={{ fontSize: 12, color: '#bba98b' }}>
                    {slot.meta.factionName} ｜ {slot.meta.year}年{slot.meta.seasonLabel} ｜{' '}
                    {slot.meta.cityCount} 座都市 ｜ {slot.meta.savedAt}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: '#7d6e58' }}>尚無存檔紀錄</div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                {currentState && slot.slotId !== 'auto' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleSave(slot.slotId, slot.defaultLabel)}
                  >
                    覆蓋儲存
                  </button>
                )}
                {slot.meta && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleLoad(slot.slotId)}
                    >
                      讀取
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleDelete(slot.slotId)}
                      title="刪除此存檔"
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: 8,
              borderTop: '1px solid rgba(117, 91, 57, 0.5)',
            }}
          >
            <span style={{ fontSize: 12, color: '#bba98b' }}>
              支援將進度匯出成 JSON 檔，帶到其他電腦匯入遊玩。
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              {currentState && (
                <button type="button" className="btn btn-sm" onClick={handleExport}>
                  <Download size={14} />
                  匯出 JSON
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
                匯入 JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleImportFile}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
