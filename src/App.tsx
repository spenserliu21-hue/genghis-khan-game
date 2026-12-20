import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scroll } from 'lucide-react';
import { CheatConsoleModal } from './components/CheatConsoleModal';
import { ChronicleLog } from './components/ChronicleLog';
import { CultureTradeModal } from './components/CultureTradeModal';
import { GeneralRosterModal } from './components/GeneralRosterModal';
import { HelpModal } from './components/HelpModal';
import { InspectorPanel, type DrawerMode } from './components/InspectorPanel';
import { IntelligenceModal } from './components/IntelligenceModal';
import { SaveLoadModal } from './components/SaveLoadModal';
import { TalentDiscoveryModal } from './components/TalentDiscoveryModal';
import { ThreeMapCanvas } from './components/ThreeMapCanvas';
import { TitleScreen } from './components/TitleScreen';
import { TopBar } from './components/TopBar';
import { BUILD_ACTIONS } from './data/cultures';
import { SPECIALTIES } from './data/trade';
import {
  applyCheatAction,
  appointAdvisor,
  appointGovernor,
  assignRoadBuildPlan,
  bestowTreasureToGeneral,
  buildImprovement,
  cancelCaravan,
  cancelRoadBuildPlan,
  createInitialGameState,
  discoverNewGeneral,
  dismissGeneral,
  dispatchCaravan,
  endTurn,
  expandRoadWaypoints,
  investCity,
  levyCityEmergency,
  moveUnit,
  recruitUnit,
  recruitWanderingGeneral,
  reliefCity,
  rewardGeneralGold,
  setCityTaxRate,
  transferGeneral,
  unequipTreasure,
  upgradeCityScale,
  type CheatAction,
} from './engine/gameEngine';
import type {
  BuildActionType,
  GameState,
  General,
  GeneralGender,
  InvestFocus,
  MapFloatingEffect,
  MapStyleId,
  NewGameOptions,
  SpecialtyId,
  TalentFocus,
  TaxRate,
  UnitType,
} from './types/game';
import { hexKey } from './utils/hex';
import { playSfx } from './utils/sound';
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
  const [showGeneralRosterModal, setShowGeneralRosterModal] = useState(false);
  const [showIntelligenceModal, setShowIntelligenceModal] = useState(false);
  const [talentModalCityId, setTalentModalCityId] = useState<string | null>(null);
  const [showCheatModal, setShowCheatModal] = useState(false);
  const [drawerMode, setDrawerMode] = useState<DrawerMode | null>(null);
  const [roadPlanDraft, setRoadPlanDraft] = useState<{
    unitId: string;
    waypoints: Array<{ col: number; row: number }>;
    generalId: string;
  } | null>(null);
  const secretClickRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [effects, setEffects] = useState<MapFloatingEffect[]>([]);
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setToast({ text, kind });
  }, []);

  const pushMapEffect = useCallback((col: number, row: number, text: string, color = '#ffe58f') => {
    const id = `eff_${Date.now()}_${Math.random()}`;
    setEffects((prev) => [...prev.slice(-24), { id, col, row, text, color, createdAt: Date.now() }]);
  }, []);

  useEffect(() => {
    if (gameState !== null) {
      window.scrollTo(0, 0);
    }
  }, [gameState !== null]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Secret hotkey: Ctrl+Shift+G (or Cmd+Shift+G) toggles the hidden playtest cheat console
  useEffect(() => {
    if (!gameState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowCheatModal((prev) => !prev);
        playSfx('milestone', soundEnabled);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, soundEnabled]);

  const handleSecretSeasonClick = useCallback(() => {
    const now = Date.now();
    const cur = secretClickRef.current;
    if (now - cur.lastAt > 2500) {
      secretClickRef.current = { count: 1, lastAt: now };
      return;
    }
    const nextCount = cur.count + 1;
    if (nextCount >= 5) {
      secretClickRef.current = { count: 0, lastAt: 0 };
      setShowCheatModal((prev) => !prev);
      playSfx('milestone', soundEnabled);
    } else {
      secretClickRef.current = { count: nextCount, lastAt: now };
    }
  }, [soundEnabled]);

  const handleApplyCheat = useCallback(
    (action: CheatAction) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const res = applyCheatAction(prev, action);
        if (!res.ok && res.error) {
          notify(res.error, 'error');
        } else {
          playSfx('milestone', soundEnabled);
          notify('已執行測試密技！', 'info');
        }
        return res.state;
      });
    },
    [notify, soundEnabled]
  );

  // Periodically prune expired map floating popups
  useEffect(() => {
    if (effects.length === 0) return;
    const t = setInterval(() => {
      const now = Date.now();
      setEffects((prev) => prev.filter((e) => now - e.createdAt < 2200));
    }, 500);
    return () => clearInterval(t);
  }, [effects.length]);

  const hasSavedGames = listSaveSlots().some((s) => s.meta !== null);

  const focusHex = useCallback((col: number, row: number) => {
    setFocusTarget({ col, row, nonce: Date.now() + Math.random() });
  }, []);

  const handleStartNewGame = (
    factionId: string,
    mapStyle: MapStyleId,
    options?: NewGameOptions
  ) => {
    playSfx('milestone', soundEnabled);
    const initial = createInitialGameState(factionId, mapStyle, options);
    setGameState(initial);
    setDrawerMode(null);
    const capital = Object.values(initial.cities).find(
      (c) => c.factionId === initial.playerFactionId
    );
    if (capital) {
      focusHex(capital.col, capital.row);
    }
  };

  const handleRecruitWandering = (generalId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = recruitWanderingGeneral(prev, generalId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('milestone', soundEnabled);
        notify(`成功登庸「${prev.generals[generalId]?.name ?? '名將'}」！`, 'info');
      }
      return res.state;
    });
  };

  const handleRewardGold = (generalId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = rewardGeneralGold(prev, generalId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('coin', soundEnabled);
        notify(`已賞賜「${prev.generals[generalId]?.name ?? '武將'}」金 100（忠誠 +10）。`, 'info');
      }
      return res.state;
    });
  };

  const handleBestowTreasure = (generalId: string, treasureId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = bestowTreasureToGeneral(prev, generalId, treasureId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('milestone', soundEnabled);
        notify(`已賜予「${prev.generals[generalId]?.name}」【${prev.treasures[treasureId]?.name}】！`, 'info');
      }
      return res.state;
    });
  };

  const handleUnequipTreasure = (treasureId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = unequipTreasure(prev, treasureId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('click', soundEnabled);
        notify(`已收回寶物【${prev.treasures[treasureId]?.name}】。`, 'info');
      }
      return res.state;
    });
  };

  const handleTransferGeneral = (generalId: string, targetCityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = transferGeneral(prev, generalId, targetCityId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('click', soundEnabled);
        notify(`已將「${prev.generals[generalId]?.name}」調任至「${prev.cities[targetCityId]?.name}」。`, 'info');
      }
      return res.state;
    });
  };

  const handleAppointGovernor = (cityId: string, generalId: string | null) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = appointGovernor(prev, cityId, generalId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('milestone', soundEnabled);
        notify(
          generalId
            ? `已任命「${prev.generals[generalId]?.name}」為「${prev.cities[cityId]?.name}」太守！`
            : `已解除「${prev.cities[cityId]?.name}」太守任命。`,
          'info'
        );
      }
      return res.state;
    });
  };

  const handleAppointAdvisor = (generalId: string | null) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = appointAdvisor(prev, generalId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('milestone', soundEnabled);
        notify(generalId ? `已任命「${prev.generals[generalId]?.name}」為軍師！` : '已解除軍師任命。', 'info');
      }
      return res.state;
    });
  };

  const handleDismissGeneral = (generalId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = dismissGeneral(prev, generalId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('demolish', soundEnabled);
        notify(`「${prev.generals[generalId]?.name}」已辭官下野。`, 'info');
      }
      return res.state;
    });
  };

  const handleReliefCity = (cityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = reliefCity(prev, cityId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('coin', soundEnabled);
        const city = prev.cities[cityId];
        if (city) pushMapEffect(city.col, city.row, '安撫賑濟 +10忠', '#9be8bd');
      }
      return res.state;
    });
  };

  const handleLevyCityEmergency = (cityId: string, resource: 'gold' | 'food') => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = levyCityEmergency(prev, cityId, resource);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('coin', soundEnabled);
        const city = prev.cities[cityId];
        if (city) pushMapEffect(city.col, city.row, resource === 'gold' ? '特別稅 +280金' : '徵糧 +400糧', '#ffe282');
      }
      return res.state;
    });
  };

  const handleDiscoverGeneral = (params: {
    cityId: string;
    focus: TalentFocus;
    gender: GeneralGender;
    name: string;
    portraitUrl: string;
  }): General | null => {
    if (!gameState) return null;
    const res = discoverNewGeneral(gameState, params);
    if (!res.ok && res.error) {
      notify(res.error, 'error');
      return null;
    }
    playSfx('milestone', soundEnabled);
    setGameState(res.state);
    if (res.general) {
      const city = gameState.cities[params.cityId];
      if (city) pushMapEffect(city.col, city.row, `舉賢：${res.general.name}`, '#ffe282');
      notify(`舉賢成功！「${res.general.name}」正式入朝效力。`, 'info');
    }
    return res.general ?? null;
  };

  const handleChangeMapStyle = useCallback((mapStyle: MapStyleId) => {
    playSfx('click', soundEnabled);
    setGameState((prev) => (prev ? { ...prev, mapStyle } : prev));
  }, [soundEnabled]);

  const handleLoadState = (loaded: GameState) => {
    playSfx('click', soundEnabled);
    setRoadPlanDraft(null);
    setGameState(loaded);
    const cap = Object.values(loaded.cities).find((c) => c.factionId === loaded.playerFactionId);
    if (cap) {
      focusHex(cap.col, cap.row);
    }
    notify(`已讀取 ${loaded.year} 年存檔！`, 'info');
  };

  const handleSelectHex = (col: number, row: number) => {
    setRoadPlanDraft((cur) => (cur ? null : cur));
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
    setDrawerMode('inspect');
  };

  const handleClearSelection = useCallback(() => {
    setRoadPlanDraft((cur) => {
      if (cur) return null;
      setDrawerMode(null);
      setGameState((prev) =>
        prev && (prev.selectedHexKey !== null || prev.selectedUnitId !== null)
          ? { ...prev, selectedHexKey: null, selectedUnitId: null }
          : prev
      );
      return null;
    });
  }, []);

  const roadPlanPreview = useMemo(() => {
    if (!gameState || !roadPlanDraft) return null;
    const worker = gameState.units[roadPlanDraft.unitId];
    if (!worker || worker.type !== 'worker') return null;
    const fullWaypoints = [{ col: worker.col, row: worker.row }, ...roadPlanDraft.waypoints];
    return expandRoadWaypoints(
      gameState,
      worker.factionId,
      fullWaypoints,
      roadPlanDraft.generalId || undefined
    );
  }, [gameState, roadPlanDraft]);

  const handleStartRoadPlan = useCallback((unitId: string) => {
    playSfx('click', soundEnabled);
    setRoadPlanDraft({ unitId, waypoints: [], generalId: '' });
    setGameState((prev) => (prev ? { ...prev, selectedUnitId: unitId } : prev));
  }, [soundEnabled]);

  const handleAddRoadWaypoint = useCallback((col: number, row: number) => {
    if (!gameState || !roadPlanDraft) return;
    const worker = gameState.units[roadPlanDraft.unitId];
    if (!worker) return;
    const last =
      roadPlanDraft.waypoints.length > 0
        ? roadPlanDraft.waypoints[roadPlanDraft.waypoints.length - 1]
        : { col: worker.col, row: worker.row };
    if (last.col === col && last.row === row) return;

    const tile = gameState.tiles[hexKey(col, row)];
    if (!tile || tile.terrain === 'ocean' || tile.terrain === 'mountain') {
      notify('街道無法鋪設於海洋或高山上。', 'error');
      return;
    }
    if (tile.ownerFactionId && tile.ownerFactionId !== worker.factionId) {
      notify('無法將街道規劃進入他國領土。', 'error');
      return;
    }
    const check = expandRoadWaypoints(
      gameState,
      worker.factionId,
      [{ col: worker.col, row: worker.row }, ...roadPlanDraft.waypoints, { col, row }],
      roadPlanDraft.generalId || undefined
    );
    if (!check.valid) {
      notify(check.error ?? '無法連線至此地格。', 'error');
      return;
    }
    playSfx('click', soundEnabled);
    setRoadPlanDraft((cur) =>
      cur ? { ...cur, waypoints: [...cur.waypoints, { col, row }] } : cur
    );
  }, [gameState, roadPlanDraft, notify, soundEnabled]);

  const handleConfirmRoadPlan = useCallback(() => {
    if (!roadPlanDraft) return;
    setGameState((prev) => {
      if (!prev) return prev;
      const res = assignRoadBuildPlan(
        prev,
        roadPlanDraft.unitId,
        roadPlanDraft.waypoints,
        roadPlanDraft.generalId || undefined
      );
      if (!res.ok && res.error) {
        notify(res.error, 'error');
        return res.state;
      }
      playSfx('build', soundEnabled);
      const u = res.state.units[roadPlanDraft.unitId];
      if (u) pushMapEffect(u.col, u.row, '自動鋪路啟動', '#ffe366');
      notify('已啟動連續自動鋪路工程，工作隊將於每季自動施工！', 'info');
      setRoadPlanDraft(null);
      return res.state;
    });
  }, [roadPlanDraft, notify, soundEnabled, pushMapEffect]);

  const handleAbortActiveRoadPlan = useCallback((unitId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = cancelRoadBuildPlan(prev, unitId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else {
        playSfx('demolish', soundEnabled);
        notify('已中止自動鋪路工程。', 'info');
      }
      return res.state;
    });
  }, [notify, soundEnabled]);

  const handleMoveUnit = (unitId: string, col: number, row: number) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = moveUnit(prev, unitId, col, row);
      if (!res.ok && res.error) notify(res.error, 'error');
      else playSfx('click', soundEnabled);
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
      const unit = prev.units[unitId];
      const res = buildImprovement(prev, unitId, action, customCityName);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else if (unit) {
        if (action === 'demolish_road') {
          playSfx('demolish', soundEnabled);
          pushMapEffect(unit.col, unit.row, '拆除街道', '#f0a695');
        } else if (action === 'new_city') {
          playSfx('milestone', soundEnabled);
          pushMapEffect(unit.col, unit.row, '新都落成！', '#ffe282');
          notify('新都市落成，勢力版圖隨之擴張！', 'info');
        } else {
          playSfx('build', soundEnabled);
          pushMapEffect(unit.col, unit.row, BUILD_ACTIONS[action].label, '#9be8bd');
        }
      }
      return res.state;
    });
  };

  const handleRecruitUnit = (cityId: string, unitType: UnitType) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = recruitUnit(prev, cityId, unitType);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('build', soundEnabled);
        const city = prev.cities[cityId];
        if (city) pushMapEffect(city.col, city.row, '編組新軍', '#a8d5ff');
      }
      return res.state;
    });
  };

  const handleInvestCity = (cityId: string, focus: InvestFocus) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = investCity(prev, cityId, focus);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('coin', soundEnabled);
        const city = prev.cities[cityId];
        if (city) pushMapEffect(city.col, city.row, '內政投資 +6', '#ffe58f');
      }
      return res.state;
    });
  };

  const handleSetTaxRate = (cityId: string, taxRate: TaxRate) => {
    playSfx('click', soundEnabled);
    setGameState((prev) => {
      if (!prev) return prev;
      return setCityTaxRate(prev, cityId, taxRate).state;
    });
  };

  const handleUpgradeCity = (cityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = upgradeCityScale(prev, cityId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('milestone', soundEnabled);
        const city = prev.cities[cityId];
        if (city) pushMapEffect(city.col, city.row, `都市擴建 Lv.${city.scale + 1}！`, '#ffe282');
        notify(`「${city?.name}」擴建完成！`, 'info');
      }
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
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('coin', soundEnabled);
        const home = prev.cities[homeCityId];
        const cargoName = SPECIALTIES[cargoSpecialtyId ?? home?.specialtyId ?? 'frontier_goods']?.name;
        if (home) pushMapEffect(home.col, home.row, `商隊出發：${cargoName}`, '#ffd670');
        notify(`商隊已載運【${cargoName}】出發！`, 'info');
      }
      return res.state;
    });
  };

  const handleCancelCaravan = (caravanId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = cancelCaravan(prev, caravanId);
      if (!res.ok && res.error) notify(res.error, 'error');
      else playSfx('demolish', soundEnabled);
      return res.state;
    });
  };

  const handleEndTurn = () => {
    setGameState((prev) => {
      if (!prev) return prev;
      const prevGold = prev.factions[prev.playerFactionId]?.gold ?? 0;
      const next = endTurn(prev);
      const nextGold = next.factions[next.playerFactionId]?.gold ?? 0;
      const goldDelta = nextGold - prevGold;

      playSfx('turn', soundEnabled);
      const cap = Object.values(next.cities).find((c) => c.factionId === next.playerFactionId);
      if (cap && goldDelta > 0) {
        pushMapEffect(cap.col, cap.row, `+${goldDelta} 金`, '#ffe278');
      }
      if (next.market.trends[0]) {
        notify(`換季商情：${next.market.trends[0].title}`, 'info');
      }
      saveGameToSlot(AUTO_SAVE_SLOT, '自動存檔（每季更新）', next);
      return next;
    });
  };

  const handleQuickSave = () => {
    if (!gameState) return;
    const ok = saveGameToSlot(AUTO_SAVE_SLOT, '自動存檔（每季更新）', gameState);
    playSfx('click', soundEnabled);
    notify(ok ? '已快速存檔至自動存檔槽！' : '存檔失敗。', ok ? 'info' : 'error');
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
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((v) => !v)}
            onEndTurn={handleEndTurn}
            onOpenCultureTrade={() => setShowCultureTradeModal(true)}
            onOpenIntelligence={() => setShowIntelligenceModal(true)}
            onOpenGeneralRoster={() => setShowGeneralRosterModal(true)}
            onOpenTalentDiscovery={() => {
              const cap = Object.values(gameState.cities).find(
                (c) => c.factionId === gameState.playerFactionId
              );
              setTalentModalCityId(cap?.id ?? '');
            }}
            onOpenRoster={(mode) =>
              setDrawerMode((cur) => (cur === mode ? null : mode))
            }
            onOpenSaveLoad={() => setShowSaveModal(true)}
            onOpenHelp={() => setShowHelpModal(true)}
            onReturnTitle={() => {
              setDrawerMode(null);
              setRoadPlanDraft(null);
              setShowCheatModal(false);
              setGameState(null);
            }}
            onQuickSave={handleQuickSave}
            onSecretSeasonClick={handleSecretSeasonClick}
          />

          <div className="main-workspace">
            <div className="map-area">
              <ThreeMapCanvas
                state={gameState}
                effects={effects}
                focusTarget={focusTarget}
                roadPlanDraft={
                  roadPlanDraft && roadPlanPreview
                    ? {
                        unitId: roadPlanDraft.unitId,
                        waypoints: roadPlanDraft.waypoints,
                        previewPath: roadPlanPreview.path,
                        newRoadCount: roadPlanPreview.newRoadCount,
                      }
                    : null
                }
                onAddRoadWaypoint={handleAddRoadWaypoint}
                onSelectHex={handleSelectHex}
                onClearSelection={handleClearSelection}
                onMoveUnit={handleMoveUnit}
                onChangeMapStyle={handleChangeMapStyle}
              />

              {drawerMode && (
                <InspectorPanel
                  state={gameState}
                  mode={drawerMode}
                  onChangeMode={setDrawerMode}
                  onClose={handleClearSelection}
                  onSelectUnit={(unitId) => {
                    setRoadPlanDraft((cur) => (cur && cur.unitId !== unitId ? null : cur));
                    setGameState((prev) => (prev ? { ...prev, selectedUnitId: unitId } : prev));
                  }}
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
                  onRecruitWandering={handleRecruitWandering}
                  onOpenTalentDiscovery={(cityId) => setTalentModalCityId(cityId)}
                  onRewardGold={handleRewardGold}
                  onBestowTreasure={handleBestowTreasure}
                  onTransferGeneral={handleTransferGeneral}
                  onAppointGovernor={handleAppointGovernor}
                  onReliefCity={handleReliefCity}
                  onLevyCityEmergency={handleLevyCityEmergency}
                  roadPlanDraft={roadPlanDraft}
                  roadPlanPreview={roadPlanPreview}
                  onStartRoadPlan={handleStartRoadPlan}
                  onUndoRoadWaypoint={() =>
                    setRoadPlanDraft((cur) =>
                      cur ? { ...cur, waypoints: cur.waypoints.slice(0, -1) } : cur
                    )
                  }
                  onResetRoadWaypoints={() =>
                    setRoadPlanDraft((cur) => (cur ? { ...cur, waypoints: [] } : cur))
                  }
                  onChangeRoadPlanGeneral={(generalId) =>
                    setRoadPlanDraft((cur) => (cur ? { ...cur, generalId } : cur))
                  }
                  onConfirmRoadPlan={handleConfirmRoadPlan}
                  onCancelRoadPlanDraft={() => setRoadPlanDraft(null)}
                  onAbortActiveRoadPlan={handleAbortActiveRoadPlan}
                />
              )}

              <ChronicleLog logs={gameState.logs} />

              {toast && (
                <div className={`event-scroll-banner ${toast.kind === 'error' ? 'is-error' : ''}`}>
                  <Scroll size={15} />
                  <span>{toast.text}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showSaveModal && (
        <SaveLoadModal
          currentState={gameState}
          onClose={() => setShowSaveModal(false)}
          onLoadState={handleLoadState}
          onNotify={(m) => notify(m, 'info')}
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

      {showIntelligenceModal && gameState && (
        <IntelligenceModal
          state={gameState}
          onRewardGold={handleRewardGold}
          onBestowTreasure={handleBestowTreasure}
          onRecruitWandering={handleRecruitWandering}
          onFocusHex={(col, row) => {
            handleSelectHex(col, row);
            focusHex(col, row);
          }}
          onClose={() => setShowIntelligenceModal(false)}
        />
      )}

      {showGeneralRosterModal && gameState && (
        <GeneralRosterModal
          state={gameState}
          onRecruitWandering={handleRecruitWandering}
          onRewardGold={handleRewardGold}
          onBestowTreasure={handleBestowTreasure}
          onUnequipTreasure={handleUnequipTreasure}
          onTransferGeneral={handleTransferGeneral}
          onAppointGovernor={handleAppointGovernor}
          onAppointAdvisor={handleAppointAdvisor}
          onDismissGeneral={handleDismissGeneral}
          onFocusCity={(col, row) => {
            handleSelectHex(col, row);
            focusHex(col, row);
          }}
          onClose={() => setShowGeneralRosterModal(false)}
        />
      )}

      {talentModalCityId !== null && gameState && (
        <TalentDiscoveryModal
          state={gameState}
          defaultCityId={talentModalCityId || undefined}
          onDiscover={handleDiscoverGeneral}
          onClose={() => setTalentModalCityId(null)}
        />
      )}

      {showCheatModal && gameState && (
        <CheatConsoleModal
          state={gameState}
          onApplyCheat={handleApplyCheat}
          onClose={() => setShowCheatModal(false)}
        />
      )}

      {showHelpModal && <HelpModal onClose={() => setShowHelpModal(false)} />}
    </>
  );
};

export default App;
