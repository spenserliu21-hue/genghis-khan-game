import React, { useCallback, useEffect, useState } from 'react';
import { ChronicleLog } from './components/ChronicleLog';
import { CultureTradeModal } from './components/CultureTradeModal';
import { HelpModal } from './components/HelpModal';
import { HexMapCanvas } from './components/HexMapCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { SaveLoadModal } from './components/SaveLoadModal';
import { TitleScreen } from './components/TitleScreen';
import { TopBar } from './components/TopBar';
import {
  buildImprovement,
  cancelCaravan,
  createInitialGameState,
  dispatchCaravan,
  endTurn,
  investCity,
  moveUnit,
  recruitUnit,
  setCityTaxRate,
  upgradeCityScale,
} from './engine/gameEngine';
import type {
  BuildActionType,
  GameState,
  InvestFocus,
  SpecialtyId,
  TaxRate,
  UnitType,
} from './types/game';
import { hexKey } from './utils/hex';
import { AUTO_SAVE_SLOT, listSaveSlots, saveGameToSlot } from './utils/storage';

export const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    col: number;
    row: number;
    nonce: number;
  } | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showCultureTradeModal, setShowCultureTradeModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const hasSavedGames = listSaveSlots().some((s) => s.meta !== null);

  const focusHex = useCallback((col: number, row: number) => {
    setFocusTarget({ col, row, nonce: Date.now() + Math.random() });
  }, []);

  const handleStartNewGame = (factionId: string) => {
    const initial = createInitialGameState(factionId);
    setGameState(initial);
    const capital = Object.values(initial.cities).find((c) => c.factionId === factionId);
    if (capital) {
      focusHex(capital.col, capital.row);
    }
  };

  const handleLoadState = (loaded: GameState) => {
    setGameState(loaded);
    const cap = Object.values(loaded.cities).find((c) => c.factionId === loaded.playerFactionId);
    if (cap) {
      focusHex(cap.col, cap.row);
    }
    notify(`已讀取 ${loaded.year} 年存檔！`);
  };

  const handleSelectHex = (col: number, row: number) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const key = hexKey(col, row);
      const playerUnitHere = Object.values(prev.units).find(
        (u) => u.factionId === prev.playerFactionId && u.col === col && u.row === row
      );
      return {
        ...prev,
        selectedHexKey: key,
        selectedUnitId: playerUnitHere ? playerUnitHere.id : null,
      };
    });
  };

  const handleMoveUnit = (unitId: string, col: number, row: number) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = moveUnit(prev, unitId, col, row);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleBuildAction = (
    unitId: string,
    action: BuildActionType,
    customCityName?: string
  ) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = buildImprovement(prev, unitId, action, customCityName);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleRecruitUnit = (cityId: string, unitType: UnitType) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = recruitUnit(prev, cityId, unitType);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleInvestCity = (cityId: string, focus: InvestFocus) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = investCity(prev, cityId, focus);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleSetTaxRate = (cityId: string, taxRate: TaxRate) => {
    setGameState((prev) => {
      if (!prev) return prev;
      return setCityTaxRate(prev, cityId, taxRate).state;
    });
  };

  const handleUpgradeCity = (cityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = upgradeCityScale(prev, cityId);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleDispatchCaravan = (
    homeCityId: string,
    targetCityId: string,
    cargoSpecialtyId?: SpecialtyId
  ) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = dispatchCaravan(prev, homeCityId, targetCityId, cargoSpecialtyId);
      if (!res.ok && res.error) notify(res.error);
      else notify('商隊已整裝出發！');
      return res.state;
    });
  };

  const handleCancelCaravan = (caravanId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = cancelCaravan(prev, caravanId);
      if (!res.ok && res.error) notify(res.error);
      return res.state;
    });
  };

  const handleEndTurn = () => {
    setGameState((prev) => {
      if (!prev) return prev;
      const next = endTurn(prev);
      saveGameToSlot(AUTO_SAVE_SLOT, '自動存檔（每季更新）', next);
      return next;
    });
  };

  const handleQuickSave = () => {
    if (!gameState) return;
    const ok = saveGameToSlot(AUTO_SAVE_SLOT, '自動存檔（每季更新）', gameState);
    notify(ok ? '已快速存檔至自動存檔槽！' : '存檔失敗。');
  };

  return (
    <>
      {!gameState ? (
        <TitleScreen
          hasSavedGames={hasSavedGames}
          onStartNewGame={handleStartNewGame}
          onOpenLoadModal={() => setShowSaveModal(true)}
        />
      ) : (
        <div className="game-shell">
          <TopBar
            state={gameState}
            onEndTurn={handleEndTurn}
            onOpenCultureTrade={() => setShowCultureTradeModal(true)}
            onOpenSaveLoad={() => setShowSaveModal(true)}
            onOpenHelp={() => setShowHelpModal(true)}
            onReturnTitle={() => setGameState(null)}
            onQuickSave={handleQuickSave}
          />

          <div className="main-workspace">
            <HexMapCanvas
              state={gameState}
              focusTarget={focusTarget}
              onSelectHex={handleSelectHex}
              onMoveUnit={handleMoveUnit}
            />

            <ChronicleLog logs={gameState.logs} />

            <InspectorPanel
              state={gameState}
              onSelectUnit={(unitId) =>
                setGameState((prev) => (prev ? { ...prev, selectedUnitId: unitId } : prev))
              }
              onFocusHex={(col, row) => {
                handleSelectHex(col, row);
                focusHex(col, row);
              }}
              onBuildAction={handleBuildAction}
              onRecruitUnit={handleRecruitUnit}
              onInvestCity={handleInvestCity}
              onSetTaxRate={handleSetTaxRate}
              onUpgradeCity={handleUpgradeCity}
              onDispatchCaravan={handleDispatchCaravan}
              onCancelCaravan={handleCancelCaravan}
            />

            {toast && <div className="toast-banner">{toast}</div>}
          </div>
        </div>
      )}

      {showSaveModal && (
        <SaveLoadModal
          currentState={gameState}
          onClose={() => setShowSaveModal(false)}
          onLoadState={handleLoadState}
          onNotify={notify}
        />
      )}

      {showCultureTradeModal && gameState && (
        <CultureTradeModal
          state={gameState}
          onClose={() => setShowCultureTradeModal(false)}
          onFocusHex={(col, row) => {
            handleSelectHex(col, row);
            focusHex(col, row);
          }}
          onCancelCaravan={handleCancelCaravan}
        />
      )}

      {showHelpModal && <HelpModal onClose={() => setShowHelpModal(false)} />}
    </>
  );
};

export default App;
