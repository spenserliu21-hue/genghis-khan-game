import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scroll } from 'lucide-react';
import { BanquetModal } from './components/BanquetModal';
import { CheatConsoleModal } from './components/CheatConsoleModal';
import { ConsortOfferModal } from './components/ConsortOfferModal';
import { CityCaptureModal } from './components/CityCaptureModal';
import { ChronicleLog } from './components/ChronicleLog';
import { CultureTradeModal } from './components/CultureTradeModal';
import { DiplomacyModal } from './components/DiplomacyModal';
import { FactionCultureModal } from './components/FactionCultureModal';
import EncounterChoiceModal from './components/EncounterChoiceModal';
import EndingModal from './components/EndingModal';
import EventChoiceModal from './components/EventChoiceModal';
import { GeneralRosterModal } from './components/GeneralRosterModal';
import { HelpModal } from './components/HelpModal';
import { InspectorPanel, type DrawerMode } from './components/InspectorPanel';
import { IntelligenceModal } from './components/IntelligenceModal';
import { RoyalFamilyModal } from './components/RoyalFamilyModal';
import RoyalDaughterModal from './components/RoyalDaughterModal';
import { SaveLoadModal } from './components/SaveLoadModal';
import { TacticalBattleModal, type TacticalBattleOutcome } from './components/TacticalBattleModal';
import { TalentDiscoveryModal } from './components/TalentDiscoveryModal';
import { ThreeMapCanvas } from './components/ThreeMapCanvas';
import { TitleScreen } from './components/TitleScreen';
import { TopBar } from './components/TopBar';
import { BUILD_ACTIONS, IMPROVEMENT_LABELS, UNIT_COSTS } from './data/cultures';
import { SPECIALTIES } from './data/trade';
import {
  applyAttackDeclaration,
  applyCheatAction,
  appointAdvisor,
  appointGovernor,
  assignRoadBuildPlan,
  bestowTreasureToGeneral,
  buildImprovement,
  calcCityConstructionTurns,
  cancelCaravan,
  cancelCityConstruction,
  cancelCityResearch,
  cancelRoadBuildPlan,
  captureCity,
  consumeCitySabotage,
  createInitialGameState,
  demolishCityImprovement,
  demolishImprovement,
  disbandUnit,
  discoverNewGeneral,
  dismissGeneral,
  dismissPendingCityCapture,
  dispatchCaravan,
  endTurn,
  enterFriendlyCity,
  expandRoadWaypoints,
  getAttackBlockReason,
  getCityConstructionLabel,
  getEffectiveGeneralStats,
  getMoveEncounter,
  getRelation,
  investCity,
  levyCityEmergency,
  moveUnit,
  musterCityDefendersOnAttack,
  occupyCapturedCity,
  performDiplomacy,
  performStrategy,
  previewCityResearch,
  recruitUnit,
  recruitWanderingGeneral,
  replaceUnitLeader,
  reliefCity,
  resolveAllCityCaptureCaptives,
  resolveCityCaptureCaptive,
  resolveTruceProposal,
  rewardGeneralGold,
  searchGenerals,
  setCityDelegated,
  setCityTaxRate,
  setFactionColor,
  setNationDelegated,
  startCityConstruction,
  startCityResearch,
  transferGeneral,
  unequipTreasure,
  upgradeCityScale,
  type CheatAction,
  type DiplomacyParams,
  type DiplomacyResult,
  type MoveEncounter,
  type SearchGeneralsResult,
  type StrategyParams,
  type StrategyResult,
} from './engine/gameEngine';
import { issueWorkerTransportShips } from './engine/armyCorps';
import {
  commitBanquetToGameState,
  type BanquetSession,
} from './engine/banquetEngine';
import { resolveConsortOffer } from './engine/consortAcquisition';
import {
  applyEventChoice,
  getHistoricalEvent,
  type EventBranchId,
} from './engine/historicalEvents';
import {
  assignMentor,
  dismissEnding,
  marryPrincessToGeneral,
  removeMentor,
  resolveDaughterChoice,
} from './engine/royalFamily';
import {
  applyEncounterChoice,
  getSeasonalEncounter,
  type EncounterBranchId,
} from './engine/seasonalEncounters';
import { executeCultureDecree, unlockCultureNode } from './engine/cultureTree';
import type {
  BuildActionType,
  CaptiveDisposalAction,
  CityConstructionTarget,
  CultureNodeId,
  GameState,
  General,
  GeneralGender,
  ImprovementType,
  InvestFocus,
  MapFloatingEffect,
  MapStyleId,
  NewGameOptions,
  PendingDaughterChoice,
  PendingEncounter,
  PendingEnding,
  PendingEvent,
  SpecialtyId,
  TalentFocus,
  TaxRate,
  UnitType,
} from './types/game';
import type { TacticalBattle } from './engine/tacticalBattle';
import {
  applyBattleResultToState,
  createBattleSession,
  getSiegePrepInfo,
  resolvePendingBattle,
  type BattleSession,
} from './engine/tacticalBattleSession';
import { ArmyFormationModal } from './components/ArmyFormationModal';
import { BattlePreviewModal } from './components/BattlePreviewModal';
import { CaravanDispatchModal } from './components/CaravanDispatchModal';
import { CityCommandBar } from './components/CityCommandBar';
import { CityMarketModal } from './components/CityMarketModal';
import { GeneralPickerModal } from './components/GeneralPickerModal';
import { GrandBattleModal } from './components/GrandBattleModal';
import { SupplyConvoyModal } from './components/SupplyConvoyModal';
import {
  applyGrandBattleResultToState,
  autoResolveGrandBattle,
  buildEngagementPreview,
  collectGrandBattleCaptives,
  createGrandBattle,
  forceRetreatFromEngagement,
  GRAND_MODE_LABELS,
  type EngagementPreview,
  type GrandBattleState,
  type GrandCaptiveChoice,
} from './engine/grandBattle';
import {
  cancelMilitaryJob,
  cancelSupplyConvoy,
  dispatchSupplyConvoy,
  executeMilitaryOrder,
  MILITARY_ORDER_LABELS,
  MILITARY_ORDER_UNITS,
  previewMilitaryOrder,
  tradeCityMarket,
  type MarketItemEntry,
} from './engine/militaryLogistics';
import type { MilitaryJobKind, MilitaryOrderKind, SupplyCargo } from './types/game';
import { getReachableHexes, hexKey } from './utils/hex';
import { playSfx } from './utils/sound';
import { AUTO_SAVE_SLOT, listSaveSlots, saveGameToSlot } from './utils/storage';

/** 音效開關的 localStorage 鍵（Phase 3B-26）：重開遊戲後仍記得上次的靜音設定。 */
const SOUND_ENABLED_KEY = 'genghis-sound-enabled';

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
  const [showFactionCultureModal, setShowFactionCultureModal] = useState(false);
  const [showGeneralRosterModal, setShowGeneralRosterModal] = useState(false);
  const [rosterPreset, setRosterPreset] = useState<{
    tab: 'mine' | 'wandering' | 'unborn' | 'all' | 'deceased' | 'treasures';
    query: string;
    ownTerritoryOnly?: boolean;
  } | null>(null);
  const [showIntelligenceModal, setShowIntelligenceModal] = useState(false);
  /** 外交視窗（Phase 3C-1）：13 勢力關係與 8 項外交命令 */
  const [showDiplomacyModal, setShowDiplomacyModal] = useState(false);
  const [talentModalCityId, setTalentModalCityId] = useState<string | null>(null);
  const [banquetCityId, setBanquetCityId] = useState<string | null>(null);
  const [marketCityId, setMarketCityId] = useState<string | null>(null);
  const [caravanCityId, setCaravanCityId] = useState<string | null>(null);
  const [convoyCityId, setConvoyCityId] = useState<string | null>(null);
  const [armyFormationCityId, setArmyFormationCityId] = useState<string | null>(null);
  const [pickerRequest, setPickerRequest] = useState<
    | { type: 'military'; cityId: string; kind: MilitaryOrderKind }
    | { type: 'invest'; cityId: string; focus: InvestFocus }
    | { type: 'construction'; cityId: string; target: CityConstructionTarget }
    | { type: 'research'; cityId: string }
    | { type: 'search'; cityId: string }
    | { type: 'worker'; cityId: string }
    | null
  >(null);
  const [pickerAutoRepeat, setPickerAutoRepeat] = useState(false);
  const [showCheatModal, setShowCheatModal] = useState(false);
  const [secretKeyUnlocked, setSecretKeyUnlocked] = useState(false);
  const [tacticalBattle, setTacticalBattle] = useState<TacticalBattle | null>(null);
  /** 目前戰術戰場的會話（Phase 3B-19：戰後需 targetCityId／發起部隊回寫攻城歸屬） */
  const [tacticalBattleSession, setTacticalBattleSession] = useState<BattleSession | null>(null);
  /** Phase W3：21×15 大戰場戰前預覽與進行中狀態 */
  const [grandPreview, setGrandPreview] = useState<EngagementPreview | null>(null);
  const [grandPreviewCancelable, setGrandPreviewCancelable] = useState(true);
  const [grandBattle, setGrandBattle] = useState<GrandBattleState | null>(null);
  /** 移動遭遇確認（Phase 3B-19）：點選敵軍／敵城格時先確認再開戰／佔領 */
  const [battleConfirm, setBattleConfirm] = useState<
    (MoveEncounter & { unitId: string; willAutoDeclareWar?: boolean }) | null
  >(null);
  /** 移動到己方城市時詢問是否進城並解散部隊 */
  const [enterCityConfirm, setEnterCityConfirm] = useState<{
    unitId: string;
    unitName: string;
    generalName: string | null;
    cityId: string;
    cityName: string;
    col: number;
    row: number;
  } | null>(null);
  /** 待決歷史事件（Phase 3C-3）：pendingEvent 由 effect 消費後彈選擇視窗 */
  const [eventModal, setEventModal] = useState<PendingEvent | null>(null);
  /** 待決季節奇遇（Phase 3C-4）：pendingEncounter 由 effect 消費後彈選擇視窗 */
  const [encounterModal, setEncounterModal] = useState<PendingEncounter | null>(null);
  /** 王室總覽視窗（Phase 4）：後宮宴飲／子嗣導師／待嫁公主／一門聯姻 */
  const [showRoyalFamilyModal, setShowRoyalFamilyModal] = useState(false);
  /** 待決君主女兒冊封（Phase 4）：pendingDaughterChoice 由 effect 消費後彈冊封視窗 */
  const [daughterModal, setDaughterModal] = useState<PendingDaughterChoice | null>(null);
  /** 待顯示結局（Phase 4）：pendingEnding 由 effect 消費後彈結局畫面 */
  const [endingModal, setEndingModal] = useState<PendingEnding | null>(null);
  /** 攻城準備資訊（Phase 3B-26）：開戰確認視窗顯示城防結構與攻城兵種。 */
  const siegePrep =
    battleConfirm && battleConfirm.kind === 'siege' && gameState
      ? getSiegePrepInfo(gameState, battleConfirm.unitId, battleConfirm.targetCityId)
      : null;
  const [drawerMode, setDrawerMode] = useState<DrawerMode | null>(null);
  const [roadPlanDraft, setRoadPlanDraft] = useState<{
    unitId: string;
    waypoints: Array<{ col: number; row: number }>;
  } | null>(null);
  const secretClickRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(SOUND_ENABLED_KEY);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SOUND_ENABLED_KEY, soundEnabled ? '1' : '0');
    } catch {
      /* 忽略儲存失敗（無痕／停用儲存時仍可正常遊戲） */
    }
  }, [soundEnabled]);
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

  // Phase 3B-19：消費待處理遭遇戰（AI 回合觸發）。
  // 玩家參戰 → 彈出戰術戰場 UI（敵方回合由 AI 戰術行為自動執行，第 4 項）；
  // AI 對 AI → 真引擎自動結算，不彈 UI。
  useEffect(() => {
    if (!gameState?.pendingBattle || tacticalBattle || grandBattle || grandPreview || battleConfirm) return;
    const pending = gameState.pendingBattle;
    const attacker = gameState.units[pending.attackerUnitId];
    const target = gameState.units[pending.targetUnitId];
    if (!attacker || !target) {
      setGameState((prev) => (prev ? { ...prev, pendingBattle: null } : prev));
      return;
    }
    const playerInvolved =
      attacker.factionId === gameState.playerFactionId ||
      target.factionId === gameState.playerFactionId;
    if (playerInvolved && !gameState.nationDelegated) {
      const preview = buildEngagementPreview(
        gameState,
        pending.attackerUnitId,
        pending.targetUnitId,
        {
          targetCityId: pending.targetCityId ?? null,
          ambushFactionId: pending.ambush && target ? target.factionId : null,
          willAutoDeclareWar: false,
          seed: pending.seed,
        }
      );
      if (!preview) {
        setGameState((prev) => (prev ? { ...prev, pendingBattle: null } : prev));
        return;
      }
      setGrandPreviewCancelable(false);
      setGrandPreview(preview);
      notify(
        `遭遇戰：${attacker.name}遭遇${target.name}（${GRAND_MODE_LABELS[preview.mode]}）${pending.ambush ? '——伏擊！' : ''}，請選擇指揮方式！`,
        'info'
      );
    } else {
      const res = resolvePendingBattle(gameState);
      setGameState(res.state);
      if (res.summary) {
        const prefix = playerInvolved ? '【全國委任】自動戰鬥結算' : 'AI 遭遇戰';
        const parts = [`${prefix}：${res.summary.winnerName}獲勝`];
        if (res.summary.killedUnitNames.length > 0) {
          parts.push(`陣亡：${res.summary.killedUnitNames.join('、')}`);
        }
        if (res.summary.capturedCityName) {
          parts.push(`攻陷「${res.summary.capturedCityName}」`);
        }
        notify(parts.join('，'), 'info');
      } else if (res.skippedReason) {
        notify(`AI 遭遇戰未能結算：${res.skippedReason}`, 'error');
      }
    }
    // 只在 pendingBattle 出現／戰場關閉時消費一次；gameState 整體不列入
    // 依賴，避免結算後寫回又重複觸發。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState?.pendingBattle, tacticalBattle, grandBattle, grandPreview, battleConfirm]);

  const activeCityCapture = gameState?.pendingCityCaptures?.[0] ?? null;
  const activeTruceProposal = gameState?.pendingTruceProposals?.[0] ?? null;
  const activeConsortOffer = gameState?.pendingConsortOffers?.[0] ?? null;

  // Phase 3C-3：消費待決歷史事件（沿用 pendingBattle 模式）。
  // 玩家勢力事件由 endTurn 評估後寫入 pendingEvent；戰術戰場或遭遇
  // 確認視窗開啟時先等，關閉後再彈事件視窗；選完分支才套用效果。
  useEffect(() => {
    if (
      !gameState?.pendingEvent ||
      tacticalBattle ||
      grandBattle ||
      grandPreview ||
      battleConfirm ||
      activeCityCapture ||
      activeTruceProposal ||
      activeConsortOffer ||
      eventModal
    )
      return;
    setEventModal(gameState.pendingEvent);
    // 只在 pendingEvent 出現／戰場關閉時消費一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState?.pendingEvent, tacticalBattle, grandBattle, grandPreview, battleConfirm, activeCityCapture, activeTruceProposal, activeConsortOffer]);

  // Phase 3C-4：消費待決季節奇遇（沿用 pendingEvent 模式）。
  // 玩家勢力選擇型奇遇（SE-03／SE-09）由 endTurn 評估後寫入
  // pendingEncounter；歷史事件先決斷（pendingEvent 存在時先等），
  // 再彈奇遇視窗；選完分支才套用效果。
  useEffect(() => {
    if (
      !gameState?.pendingEncounter ||
      tacticalBattle ||
      grandBattle ||
      grandPreview ||
      battleConfirm ||
      activeCityCapture ||
      activeTruceProposal ||
      activeConsortOffer ||
      eventModal ||
      encounterModal ||
      gameState?.pendingEvent
    )
      return;
    setEncounterModal(gameState.pendingEncounter);
    // 只在 pendingEncounter 出現／事件視窗關閉時消費一次；pendingEvent
    // 列入依賴，歷史事件決斷後（pendingEvent 清除）才輪到奇遇視窗。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    gameState?.pendingEncounter,
    gameState?.pendingEvent,
    tacticalBattle,
    grandBattle,
    grandPreview,
    battleConfirm,
    activeCityCapture,
    activeTruceProposal,
    activeConsortOffer,
  ]);

  // Phase 4：消費待決君主女兒冊封（沿用 pendingEvent 模式）。
  // 女兒滿 15 歲（快速成長為 6 歲）時由 endTurn 寫入 pendingDaughterChoice；
  // 歷史事件／季節奇遇先決斷（pendingEvent／pendingEncounter 存在時先等），
  // 再彈王室冊封視窗；玩家選路線後才套用效果。
  useEffect(() => {
    if (
      !gameState?.pendingDaughterChoice ||
      tacticalBattle ||
      grandBattle ||
      grandPreview ||
      battleConfirm ||
      activeCityCapture ||
      activeTruceProposal ||
      activeConsortOffer ||
      eventModal ||
      encounterModal ||
      daughterModal ||
      gameState?.pendingEvent ||
      gameState?.pendingEncounter
    )
      return;
    setDaughterModal(gameState.pendingDaughterChoice);
    // 只在 pendingDaughterChoice 出現／事件或奇遇視窗關閉時消費一次；
    // pendingEvent／pendingEncounter 列入依賴，決斷後才輪到冊封視窗。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    gameState?.pendingDaughterChoice,
    gameState?.pendingEvent,
    gameState?.pendingEncounter,
    tacticalBattle,
    grandBattle,
    grandPreview,
    battleConfirm,
    enterCityConfirm,
    activeCityCapture,
    activeTruceProposal,
    activeConsortOffer,
    eventModal,
    encounterModal,
  ]);

  // Phase 4：消費待顯示結局（沿用 pendingEvent 模式）。
  // 歷史事件／季節奇遇／女兒冊封先決斷，再彈結局畫面；
  // 結局後按「繼續遊戲」即清除，遊戲繼續進行。
  useEffect(() => {
    if (
      !gameState?.pendingEnding ||
      tacticalBattle ||
      grandBattle ||
      grandPreview ||
      battleConfirm ||
      activeCityCapture ||
      activeTruceProposal ||
      activeConsortOffer ||
      eventModal ||
      encounterModal ||
      daughterModal ||
      endingModal ||
      gameState?.pendingEvent ||
      gameState?.pendingEncounter ||
      gameState?.pendingDaughterChoice
    )
      return;
    setEndingModal(gameState.pendingEnding);
    // 只在 pendingEnding 出現／前置視窗關閉時消費一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    gameState?.pendingEnding,
    gameState?.pendingEvent,
    gameState?.pendingEncounter,
    gameState?.pendingDaughterChoice,
    tacticalBattle,
    grandBattle,
    grandPreview,
    battleConfirm,
    enterCityConfirm,
    activeCityCapture,
    activeTruceProposal,
    activeConsortOffer,
    eventModal,
    encounterModal,
    daughterModal,
  ]);

  // Secret hotkey: Ctrl+Shift+G (or Cmd+Shift+G) toggles the hidden playtest cheat console
  useEffect(() => {
    if (!gameState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setSecretKeyUnlocked(true);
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

  const resetSessionModals = useCallback(() => {
    setDrawerMode(null);
    setRoadPlanDraft(null);
    setShowCheatModal(false);
    setShowDiplomacyModal(false);
    setShowRoyalFamilyModal(false);
    setShowIntelligenceModal(false);
    setShowCultureTradeModal(false);
    setShowFactionCultureModal(false);
    setShowGeneralRosterModal(false);
    setRosterPreset(null);
    setTalentModalCityId(null);
    setBanquetCityId(null);
    setMarketCityId(null);
    setCaravanCityId(null);
    setConvoyCityId(null);
    setArmyFormationCityId(null);
    setPickerRequest(null);
    setPickerAutoRepeat(false);
    setTacticalBattle(null);
    setTacticalBattleSession(null);
    setGrandPreview(null);
    setGrandBattle(null);
    setBattleConfirm(null);
    setEnterCityConfirm(null);
    setEventModal(null);
    setEncounterModal(null);
    setDaughterModal(null);
    setEndingModal(null);
  }, []);

  const handleStartNewGame = (
    factionId: string,
    mapStyle: MapStyleId,
    options?: NewGameOptions
  ) => {
    playSfx('milestone', soundEnabled);
    resetSessionModals();
    const initial = createInitialGameState(factionId, mapStyle, options);
    setGameState(initial);
    const capital = Object.values(initial.cities).find(
      (c) => c.factionId === initial.playerFactionId
    );
    if (capital) {
      focusHex(capital.col, capital.row);
    }
  };

  const handleSearchGenerals = (
    cityId: string,
    executorGeneralId: string
  ): SearchGeneralsResult | void => {
    if (!gameState) return undefined;
    const res = searchGenerals(gameState, {
      cityId,
      executorGeneralId,
    });
    if (!res.ok) {
      if (res.error) notify(res.error, 'error');
      return res;
    }
    setGameState(res.state);
    if (res.found && res.general && res.treasure) {
      playSfx('milestone', soundEnabled);
      notify(
        `尋訪雙喜！尋得「${res.general.name}」，並意外獲無主寶物「${res.treasure.name}」！`,
        'info'
      );
    } else if (res.found && res.general) {
      playSfx('milestone', soundEnabled);
      notify(`尋訪有獲！於「${gameState.cities[cityId]?.name}」尋得「${res.general.name}」，現為在野武將！`, 'info');
    } else if (res.treasure) {
      playSfx('milestone', soundEnabled);
      notify(
        `意外尋寶！於「${gameState.cities[cityId]?.name}」尋獲無主寶物「${res.treasure.name}」（${res.treasure.grade}級）！`,
        'info'
      );
    } else {
      playSfx('click', soundEnabled);
      notify('尋訪一無所獲。', 'info');
    }
    return res;
  };

  const handleOpenRosterWandering = (generalName?: string) => {
    setRosterPreset({ tab: 'wandering', query: generalName ?? '' });
    setShowGeneralRosterModal(true);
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
    resetSessionModals();
    setGameState(loaded);
    const cap = Object.values(loaded.cities).find((c) => c.factionId === loaded.playerFactionId);
    if (cap) {
      focusHex(cap.col, cap.row);
    }
    notify(`已讀取 ${loaded.year} 年存檔！`, 'info');
  };

  const handleSelectHex = (col: number, row: number) => {
    setRoadPlanDraft((cur) => (cur ? null : cur));
    let pickedOwnCity = false;
    setGameState((prev) => {
      if (!prev) return prev;
      const key = hexKey(col, row);
      const playerUnitHere = Object.values(prev.units).find(
        (u) => u.factionId === prev.playerFactionId && u.col === col && u.row === row
      );
      const tile = prev.tiles[key];
      const cityHere = tile?.cityId ? prev.cities[tile.cityId] : undefined;
      if (cityHere && cityHere.factionId === prev.playerFactionId) {
        pickedOwnCity = true;
      }
      return {
        ...prev,
        selectedHexKey: key,
        selectedUnitId: playerUnitHere ? playerUnitHere.id : null,
      };
    });
    // Phase W1：點擊我方都市優先顯示底部三國志 11 指令列（即使格上有部隊亦顯示，點「詳情」可切回左側欄）
    if (pickedOwnCity) {
      setDrawerMode(null);
    } else {
      setDrawerMode('inspect');
    }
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
    // 預覽費率取自工作隊帶隊武將（具「開拓」者自動享優惠；督造制已移除，不另選人）
    return expandRoadWaypoints(gameState, worker.factionId, fullWaypoints, worker);
  }, [gameState, roadPlanDraft]);

  const handleStartRoadPlan = useCallback((unitId: string) => {
    playSfx('click', soundEnabled);
    setRoadPlanDraft({ unitId, waypoints: [] });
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
      worker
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
        roadPlanDraft.waypoints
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
    if (!gameState) return;
    // Phase 3B-19：點選敵軍／敵城格是開戰命令，不是移動——先確認再開戰／佔領，
    // 取消則不移動。敵方格子本就被尋路擋下，moveUnit 永遠移不進去，故須在此攔截。
    // Phase 3C-1：同盟／停戰／附庸對象不可攻擊（直接拒絕並說明原因）；
    // 中立對象開戰即自動正式宣戰，確認視窗加註提醒。
    const encounter = getMoveEncounter(gameState, unitId, col, row);
    if (encounter) {
      if (encounter.blockedReason) {
        notify(encounter.blockedReason, 'error');
        return;
      }
      const willAutoDeclareWar =
        encounter.targetFactionId !== null &&
        getRelation(gameState, gameState.playerFactionId, encounter.targetFactionId)
          .status !== 'war';
      // 若看似空城，先即時檢視城內是否仍有真實現役將領與倉庫兵力可出城迎戰（絕不憑空生民兵）
      let effectiveState = gameState;
      let effectiveEncounter = encounter;
      if (encounter.kind === 'siege' && !encounter.targetUnitId && encounter.targetCityId) {
        const mustered = musterCityDefendersOnAttack(gameState, encounter.targetCityId);
        if (mustered.unitId) {
          effectiveState = mustered.state;
          const defUnit = effectiveState.units[mustered.unitId];
          effectiveEncounter = {
            ...encounter,
            targetUnitId: mustered.unitId,
            defenderName: defUnit?.name ?? encounter.defenderName,
          };
          setGameState(effectiveState);
        }
      }
      if (effectiveEncounter.targetUnitId) {
        const preview = buildEngagementPreview(effectiveState, unitId, effectiveEncounter.targetUnitId, {
          targetCityId: effectiveEncounter.kind === 'siege' ? effectiveEncounter.targetCityId : null,
          ambushFactionId: effectiveEncounter.ambushFactionId ?? null,
          willAutoDeclareWar,
        });
        if (preview) {
          setGrandPreviewCancelable(true);
          setGrandPreview(preview);
          return;
        }
      }
      setBattleConfirm({ ...effectiveEncounter, unitId, willAutoDeclareWar });
      return;
    }
    const unit = gameState.units[unitId];
    const targetTile = gameState.tiles[hexKey(col, row)];
    const targetCity = targetTile?.cityId ? gameState.cities[targetTile.cityId] : undefined;
    if (
      unit &&
      targetCity &&
      unit.factionId === gameState.playerFactionId &&
      targetCity.factionId === gameState.playerFactionId &&
      (unit.col !== col || unit.row !== row) &&
      getReachableHexes(gameState, unit).has(hexKey(col, row))
    ) {
      const leader = unit.generalId ? gameState.generals[unit.generalId] : undefined;
      setEnterCityConfirm({
        unitId,
        unitName: unit.name,
        generalName: leader?.name ?? null,
        cityId: targetCity.id,
        cityName: targetCity.name,
        col,
        row,
      });
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      const res = moveUnit(prev, unitId, col, row);
      if (!res.ok && res.error) notify(res.error, 'error');
      else playSfx('click', soundEnabled);
      return res.state;
    });
  };

  /** 遭遇確認：有守軍 → 開戰術戰場；空城 → 直接佔領並移入城格。 */
  const handleConfirmBattle = () => {
    if (!battleConfirm || !gameState) return;
    const confirm = battleConfirm;
    setBattleConfirm(null);
    // Phase 3C-1：攻擊中立對象即自動正式宣戰（同盟／停戰／附庸已被
    // handleMoveUnit 擋下，此處再防一層）；宣戰寫入狀態後再開戰／佔領。
    let base = gameState;
    if (confirm.targetFactionId) {
      const block = getAttackBlockReason(base, base.playerFactionId, confirm.targetFactionId);
      if (block) {
        notify(block, 'error');
        return;
      }
      const decl = applyAttackDeclaration(base, base.playerFactionId, confirm.targetFactionId);
      if (decl.declared) {
        base = decl.state;
        setGameState(base);
        notify(`已對「${confirm.defenderFactionName}」正式宣戰！`, 'info');
      }
    }
    if (confirm.targetUnitId) {
      const session = createBattleSession(
        base,
        confirm.unitId,
        confirm.targetUnitId,
        (Date.now() % 2147483646) + 1,
        {
          forceKind: confirm.kind === 'siege' ? 'siege' : undefined,
          targetCityId: confirm.targetCityId,
          ambushFactionId: confirm.ambushFactionId ?? null,
        }
      );
      if ('error' in session) {
        notify(session.error, 'error');
        return;
      }
      playSfx('click', soundEnabled);
      // Phase 3C-2 內應開門：攻城戰已開打，買通標記用掉後清除（只影響本次攻城）。
      if (session.kind === 'siege' && session.targetCityId) {
        const consumed = consumeCitySabotage(base, session.targetCityId);
        if (consumed !== base) setGameState(consumed);
      }
      setTacticalBattleSession(session);
      setTacticalBattle(session.battle);
      return;
    }
    // 空城直接佔領：先改屬、再移入城格。
    if (!confirm.targetCityId) return;
    const unit = base.units[confirm.unitId];
    const city = base.cities[confirm.targetCityId];
    if (!unit || !city) return;
    const cap = captureCity(base, city.id, unit.factionId);
    if (!cap.ok) {
      if (cap.error) notify(cap.error, 'error');
      return;
    }
    const moved = occupyCapturedCity(cap.state, unit.id, city.id);
    playSfx('milestone', soundEnabled);
    notify(`「${city.name}」為空城，直接佔領！`, 'info');
    setGameState(moved.state);
  };

  const handleCancelBattleConfirm = () => {
    setBattleConfirm(null);
  };

  const handleConfirmMoveOnlyToCity = () => {
    if (!enterCityConfirm) return;
    const { unitId, col, row } = enterCityConfirm;
    setEnterCityConfirm(null);
    setGameState((prev) => {
      if (!prev) return prev;
      const res = moveUnit(prev, unitId, col, row);
      if (!res.ok && res.error) notify(res.error, 'error');
      else playSfx('click', soundEnabled);
      return res.state;
    });
  };

  const handleEnterFriendlyCity = (unitId: string, cityId: string) => {
    setEnterCityConfirm(null);
    setGameState((prev) => {
      if (!prev) return prev;
      const res = enterFriendlyCity(prev, unitId, cityId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('milestone', soundEnabled);
        if (res.returnedGeneral && res.returnedCity) {
          notify(
            `部隊已進城解散，「${res.returnedGeneral.name}」進駐「${res.returnedCity.name}」。`,
            'info'
          );
        } else if (res.returnedCity) {
          notify(`部隊已進入「${res.returnedCity.name}」並解散。`, 'info');
        }
      }
      return res.state;
    });
  };

  const handleResolveTruceProposal = (proposalId: string, accept: boolean) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = resolveTruceProposal(prev, proposalId, accept);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx(accept ? 'milestone' : 'click', soundEnabled);
        const latestLog = res.state.logs[0]?.text;
        notify(latestLog ?? (accept ? '已同意停戰請求。' : '已拒絕停戰請求。'), 'info');
      }
      return res.state;
    });
  };

  const handleResolveConsortOffer = (offerId: string, accept: boolean) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = resolveConsortOffer(prev, offerId, accept);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx(accept ? 'milestone' : 'click', soundEnabled);
        const latestLog = res.state.logs[0]?.text;
        notify(latestLog ?? (accept ? '已納入後宮。' : '已婉拒禮送。'), 'info');
      }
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
      if (action !== 'road' && action !== 'demolish_road' && action !== 'new_city') {
        notify('都市設施請由「都市」指令指派武將督建（依政治力計算工期）。', 'error');
        return prev;
      }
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

  const handleIssueWorkerShips = (unitId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const unit = prev.units[unitId];
      const res = issueWorkerTransportShips(prev, unitId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else if (unit) {
        playSfx('build', soundEnabled);
        pushMapEffect(unit.col, unit.row, '已配發運兵船', '#a8d5ff');
        notify('工作隊已配發運兵船，可以渡海。', 'info');
      }
      return res.state;
    });
  };

  const handleRecruitUnit = (
    cityId: string,
    unitType: UnitType,
    executorGeneralId?: string
  ) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = recruitUnit(prev, cityId, unitType, executorGeneralId);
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

  const handleExecuteCultureDecree = () => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = executeCultureDecree(prev, prev.playerFactionId);
      if (!res.ok) {
        notify(res.error ?? '無法頒行「興文振武」', 'error');
      } else {
        playSfx('milestone', soundEnabled);
        notify(res.message, 'info');
      }
      return res.state;
    });
  };

  const handleUnlockCultureNode = (nodeId: CultureNodeId) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = unlockCultureNode(prev, prev.playerFactionId, nodeId);
      if (!res.ok) {
        notify(res.error ?? '無法解鎖此文化典章', 'error');
      } else {
        playSfx('build', soundEnabled);
        notify(res.message, 'info');
      }
      return res.state;
    });
  };

  const handleCancelCityConstruction = (cityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = cancelCityConstruction(prev, cityId);
      if (!res.ok) notify(res.error ?? '無法中止工程', 'error');
      else {
        playSfx('click', soundEnabled);
        notify('已中止都市督建工程（退還半數費用）。', 'info');
      }
      return res.state;
    });
  };

  const handleCancelCityResearch = (cityId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = cancelCityResearch(prev, cityId);
      if (!res.ok) notify(res.error ?? '無法中止研鑽', 'error');
      else {
        playSfx('click', soundEnabled);
        notify('已中止學堂興學研鑽（退還半數費用）。', 'info');
      }
      return res.state;
    });
  };

  const handleInvestCity = (
    cityId: string,
    focus: InvestFocus,
    executorGeneralId: string
  ) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = investCity(prev, cityId, focus, executorGeneralId);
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

  const handleDemolishImprovement = (unitId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const unit = prev.units[unitId];
      const tile = unit ? prev.tiles[`${unit.col},${unit.row}`] : undefined;
      const label = tile && tile.improvement !== 'none'
        ? IMPROVEMENT_LABELS[tile.improvement]
        : '';
      const res = demolishImprovement(prev, unitId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('demolish', soundEnabled);
        if (unit) pushMapEffect(unit.col, unit.row, `拆除${label}`, '#f0a695');
        notify(`已拆除${label}，此格可改建其他設施。`, 'info');
      }
      return res.state;
    });
  };

  /** 都市金 40 拆除：直接拆腹地內最近的一座該類設施（不需派工作隊，金 40／座）。 */
  const handleDemolishCityImprovement = (
    cityId: string,
    improvementType: Exclude<ImprovementType, 'none'>
  ) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const city = prev.cities[cityId];
      const label = IMPROVEMENT_LABELS[improvementType];
      const res = demolishCityImprovement(prev, cityId, improvementType);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('demolish', soundEnabled);
        if (city) pushMapEffect(city.col, city.row, `拆除${label}`, '#f0a695');
        notify(`已拆除${label}（金 40），此格可改建其他設施。`, 'info');
      }
      return res.state;
    });
  };

  const handleReplaceUnitLeader = (unitId: string, generalId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const unit = prev.units[unitId];
      const oldGeneral = unit?.generalId ? prev.generals[unit.generalId] : undefined;
      const res = replaceUnitLeader(prev, unitId, generalId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('build', soundEnabled);
        const general = prev.generals[generalId];
        if (unit && general) {
          notify(
            `「${unit.name}」已更換帶隊武將為「${general.name}」${
              oldGeneral ? `，「${oldGeneral.name}」回到原城恢復閒置。` : '。'
            }`,
            'info'
          );
        }
      }
      return res.state;
    });
  };

  const handleDisbandUnit = (unitId: string) => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = disbandUnit(prev, unitId);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
      } else {
        playSfx('demolish', soundEnabled);
        if (res.returnedGeneral && res.returnedCity) {
          notify(
            `「${res.returnedGeneral.name}」已返回「${res.returnedCity.name}」。`,
            'info'
          );
        } else {
          notify('部隊已解散。', 'info');
        }
      }
      return res.state;
    });
  };

  // 戰術戰場（Phase 3B-18，戰鬥線第 2 項）：部隊卡片「開戰」入口。
  // 遭遇觸發（第 3 項）與 AI 戰術行為（第 4 項）已做，敵方回合由 AI 自動執行。
  const handleOpenBattle = (unitId: string, targetUnitId: string) => {
    if (!gameState) return;
    const target = gameState.units[targetUnitId];
    if (!target) return;
    // Phase 3C-1：同盟／停戰／附庸不可開戰（按鈕已過濾，此處再防一層）；
    // 攻擊中立對象即自動正式宣戰。
    const block = getAttackBlockReason(gameState, gameState.playerFactionId, target.factionId);
    if (block) {
      notify(block, 'error');
      return;
    }
    const willAutoDeclareWar =
      getRelation(gameState, gameState.playerFactionId, target.factionId).status !== 'war';
    const preview = buildEngagementPreview(gameState, unitId, targetUnitId, {
      willAutoDeclareWar,
    });
    if (!preview) {
      notify('無法建立戰區預覽。', 'error');
      return;
    }
    playSfx('click', soundEnabled);
    setGrandPreviewCancelable(true);
    setGrandPreview(preview);
  };

  /** Phase W3：戰區預覽 → 親自指揮 21×15 大戰場 */
  const handleGrandManualCommand = () => {
    if (!gameState || !grandPreview) return;
    let base = gameState;
    if (grandPreview.willAutoDeclareWar) {
      const decl = applyAttackDeclaration(
        base,
        base.playerFactionId,
        grandPreview.defenderFactionId
      );
      if (decl.declared) {
        base = decl.state;
        setGameState(base);
        notify(`已對「${grandPreview.defenderFactionName}」正式宣戰！`, 'info');
      }
    }
    const battle = createGrandBattle(base, grandPreview, (Date.now() % 2147483646) + 1);
    setGrandPreview(null);
    setGrandBattle(battle);
    playSfx('click', soundEnabled);
  };

  /** Phase W3：戰區預覽 → 自動結算 */
  const handleGrandAutoResolve = () => {
    if (!gameState || !grandPreview) return;
    const preview = grandPreview;
    setGrandPreview(null);
    let base = gameState;
    if (preview.willAutoDeclareWar) {
      const decl = applyAttackDeclaration(base, base.playerFactionId, preview.defenderFactionId);
      if (decl.declared) base = decl.state;
    }
    const finished = autoResolveGrandBattle(base, preview, (Date.now() % 2147483646) + 1);
    if (
      finished.phase === 'victory' &&
      finished.winnerFactionId === base.playerFactionId &&
      collectGrandBattleCaptives(finished).length > 0
    ) {
      setGameState(base);
      setGrandBattle(finished);
      return;
    }
    setGameState((prev) => {
      if (!prev) return prev;
      let cur = prev;
      if (preview.willAutoDeclareWar) {
        const decl = applyAttackDeclaration(cur, cur.playerFactionId, preview.defenderFactionId);
        if (decl.declared) cur = decl.state;
      }
      const { state: next, summary } = applyGrandBattleResultToState(cur, finished);
      playSfx(summary.winnerFactionId === prev.playerFactionId ? 'milestone' : 'demolish', soundEnabled);
      notify(
        `會戰自動結算：${summary.winnerName}（攻損 ${summary.attackerKIA + summary.attackerWounded}、守損 ${summary.defenderKIA + summary.defenderWounded}${summary.capturedCityName ? `，攻陷「${summary.capturedCityName}」` : ''}）`,
        'info'
      );
      return next;
    });
  };

  /** Phase W3：戰區預覽 → 棄輜重強行撤退 */
  const handleGrandForceRetreat = () => {
    if (!gameState || !grandPreview) return;
    const preview = grandPreview;
    setGrandPreview(null);
    setGameState((prev) => {
      if (!prev) return prev;
      const res = forceRetreatFromEngagement(prev, preview.attackerUnitId, preview.targetUnitId);
      notify(res.message, res.ok ? 'info' : 'error');
      return res.state;
    });
  };

  /** Phase W3：21×15 大戰場結束回寫 */
  const handleFinishGrandBattle = (
    finished: GrandBattleState,
    captiveChoices?: Record<string, GrandCaptiveChoice>
  ) => {
    setGrandBattle(null);
    setGameState((prev) => {
      if (!prev) return prev;
      const { state: next, summary } = applyGrandBattleResultToState(prev, finished, {
        captiveChoices,
      });
      playSfx(summary.winnerFactionId === prev.playerFactionId ? 'milestone' : 'demolish', soundEnabled);
      const captiveNote =
        summary.captiveOutcomes && summary.captiveOutcomes.length > 0
          ? `｜${summary.captiveOutcomes.join('、')}`
          : '';
      notify(
        `會戰結束：${summary.winnerName}（攻損 ${summary.attackerKIA + summary.attackerWounded}、守損 ${summary.defenderKIA + summary.defenderWounded}${summary.capturedCityName ? `，攻陷「${summary.capturedCityName}」` : ''}${captiveNote}）`,
        'info'
      );
      return next;
    });
  };

  /** 外交命令（Phase 3C-1）：由外交視窗呼叫，回傳結果供視窗內顯示。 */
  const handlePerformDiplomacy = useCallback(
    (params: DiplomacyParams): DiplomacyResult | null => {
      if (!gameState) return null;
      const res = performDiplomacy(gameState, {
        ...params,
        seed: (Date.now() % 2147483646) + 1,
      });
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return res;
      }
      setGameState(res.state);
      playSfx(res.success ? 'coin' : 'demolish', soundEnabled);
      notify(res.message, res.success ? 'info' : 'error');
      return res;
    },
    [gameState, notify, soundEnabled]
  );

  /** 策略命令（Phase 3C-2）：由外交視窗「策略」分頁呼叫，回傳結果供視窗內顯示。 */
  const handlePerformStrategy = useCallback(
    (params: StrategyParams): StrategyResult | null => {
      if (!gameState) return null;
      const res = performStrategy(gameState, {
        ...params,
        seed: (Date.now() % 2147483646) + 1,
      });
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return res;
      }
      setGameState(res.state);
      playSfx(res.success ? 'coin' : 'demolish', soundEnabled);
      notify(res.message, res.success ? 'info' : 'error');
      return res;
    },
    [gameState, notify, soundEnabled]
  );

  /** 歷史事件分支選擇（Phase 3C-3）：由事件視窗呼叫，選分支後才套用效果。 */
  const handleChooseEventBranch = useCallback(
    (branch: EventBranchId) => {
      if (!gameState || !eventModal) return;
      const res = applyEventChoice(
        gameState,
        eventModal.eventId,
        eventModal.factionId,
        branch,
        (Date.now() % 2147483646) + 1
      );
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return;
      }
      setGameState(res.state);
      setEventModal(null);
      playSfx('milestone', soundEnabled);
      const eventName = getHistoricalEvent(eventModal.eventId)?.name ?? eventModal.eventId;
      notify(
        `【歷史事件】${eventName}：${(res.notes ?? []).join('；')}`,
        'info'
      );
    },
    [gameState, eventModal, notify, soundEnabled]
  );

  /** 季節奇遇分支選擇（Phase 3C-4）：由奇遇視窗呼叫，選分支後才套用效果。 */
  const handleChooseEncounterBranch = useCallback(
    (branch: EncounterBranchId) => {
      if (!gameState || !encounterModal) return;
      const res = applyEncounterChoice(
        gameState,
        encounterModal.encounterId,
        encounterModal.factionId,
        branch,
        (Date.now() % 2147483646) + 1
      );
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return;
      }
      setGameState(res.state);
      setEncounterModal(null);
      playSfx('milestone', soundEnabled);
      const encounterName =
        getSeasonalEncounter(encounterModal.encounterId)?.name ?? encounterModal.encounterId;
      notify(
        `【季節奇遇】${encounterName}：${(res.notes ?? []).join('；')}`,
        'info'
      );
    },
    [gameState, encounterModal, notify, soundEnabled]
  );

  /** 子嗣導師指派／解除（Phase 4）：由王室視窗呼叫，回傳結果供視窗內顯示。 */
  const handleAssignMentor = useCallback(
    (childId: string, mentorGeneralId: string) => {
      if (!gameState) return null;
      const res = assignMentor(gameState, childId, mentorGeneralId);
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return res;
      }
      setGameState(res.state);
      playSfx('milestone', soundEnabled);
      notify('已指派導師（每季金 60）。', 'info');
      return res;
    },
    [gameState, notify, soundEnabled]
  );

  const handleRemoveMentor = useCallback(
    (childId: string) => {
      if (!gameState) return null;
      const res = removeMentor(gameState, childId);
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return res;
      }
      setGameState(res.state);
      playSfx('click', soundEnabled);
      notify('已解除導師。', 'info');
      return res;
    },
    [gameState, notify, soundEnabled]
  );

  /** 一門聯姻（Phase 4）：由王室視窗呼叫，回傳結果供視窗內顯示。 */
  const handleMarryPrincess = useCallback(
    (princessId: string, generalId: string) => {
      if (!gameState) return null;
      const res = marryPrincessToGeneral(
        gameState,
        gameState.playerFactionId,
        princessId,
        generalId
      );
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return res;
      }
      setGameState(res.state);
      playSfx('milestone', soundEnabled);
      notify('一門聯姻已成！詳見編年史。', 'info');
      return res;
    },
    [gameState, notify, soundEnabled]
  );

  /** 君主女兒冊封選擇（Phase 4）：由冊封視窗呼叫，選路線後才套用效果。 */
  const handleChooseDaughterRoute = useCallback(
    (route: 'A' | 'B') => {
      if (!gameState || !daughterModal) return;
      const childName = gameState.generals[daughterModal.childId]?.name ?? '';
      const res = resolveDaughterChoice(gameState, daughterModal.childId, route);
      if (!res.ok) {
        if (res.error) notify(res.error, 'error');
        return;
      }
      setGameState(res.state);
      setDaughterModal(null);
      playSfx('milestone', soundEnabled);
      notify(
        route === 'A'
          ? `公主「${childName}」登錄為一門女武將！`
          : `公主「${childName}」已冊封待嫁，留於王室後宮名單。`,
        'info'
      );
    },
    [gameState, daughterModal, notify, soundEnabled]
  );

  /** 結局畫面關閉（Phase 4）：繼續遊戲，只清除待顯示結局。 */
  const handleContinueEnding = useCallback(() => {
    setEndingModal(null);
    setGameState((prev) => (prev ? dismissEnding(prev) : prev));
  }, []);

  const handleFinishTacticalBattle = (outcome: TacticalBattleOutcome) => {
    setTacticalBattle(null);
    // 戰後回寫需用開戰時記下的會話：攻城目標都市與發起部隊（Phase 3B-19
    // 攻城歸屬），本次戰鬥結束即清除，不留到下一場。
    const session = tacticalBattleSession;
    setTacticalBattleSession(null);
    setGameState((prev) => {
      if (!prev) return prev;
      const { state: next, summary } = applyBattleResultToState(prev, outcome.battle, {
        captiveChoices: outcome.captiveChoices,
        lootedTreasureId: outcome.lootedTreasureId,
        siegeCityId: session?.targetCityId ?? null,
        siegeAttackerUnitId: session?.attackerUnitIds[0] ?? null,
      });
      playSfx(summary.winnerFactionId === prev.playerFactionId ? 'milestone' : 'demolish', soundEnabled);
      const parts = [`戰術戰場結束：${summary.winnerName}獲勝`];
      if (summary.killedUnitNames.length > 0) {
        parts.push(`陣亡：${summary.killedUnitNames.join('、')}`);
      }
      if (summary.captiveOutcomes.length > 0) parts.push(...summary.captiveOutcomes);
      if (summary.lootedTreasureName) parts.push(`繳獲寶物「${summary.lootedTreasureName}」`);
      if (summary.capturedCityName) parts.push(`攻陷「${summary.capturedCityName}」`);
      if (summary.goldGained > 0) parts.push(`得金 ${summary.goldGained}`);
      notify(parts.join('，'), 'info');
      // 若本場戰鬥來自待處理遭遇戰（AI 回合觸發），戰後清除標記。
      return { ...next, pendingBattle: null };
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

  const handleEndTurn = useCallback(() => {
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
      if (next.season !== prev.season && next.market.trends[0]) {
        notify(`換季商情：${next.market.trends[0].title}`, 'info');
      }
      // Phase 3C-5：本季 AI 外交／策略行動中影響玩家的提示（對玩家宣戰、
      // 對玩家議和成功、對玩家用謀略成功等），以 toast 顯示後清除。
      const aiAlerts = next.aiDiplomacyAlerts ?? [];
      if (aiAlerts.length > 0) {
        notify(`【外交動態】${aiAlerts.join('；')}`, 'info');
      }
      saveGameToSlot(AUTO_SAVE_SLOT, '自動存檔（每回合更新）', next);
      return { ...next, aiDiplomacyAlerts: [] };
    });
  }, [soundEnabled, pushMapEffect, notify]);

  const handleChangeFactionColor = useCallback(
    (factionId: string, color: string, accentColor?: string) => {
      setGameState((prev) =>
        prev ? setFactionColor(prev, factionId, color, accentColor) : prev
      );
    },
    []
  );

  const handleToggleNationDelegation = useCallback(
    (explicit?: boolean) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const target = explicit !== undefined ? explicit : !prev.nationDelegated;
        const res = setNationDelegated(prev, target);
        if (!res.ok && res.error) {
          notify(res.error, 'error');
          return res.state;
        }
        playSfx('click', soundEnabled);
        notify(
          target
            ? '已開啟「全國 AI 委任」，AI 將自動接管內政、外交與作戰（隨時可解除）！'
            : '已解除全國委任，回歸玩家親自統治。',
          'info'
        );
        return res.state;
      });
    },
    [soundEnabled, notify]
  );

  const handleToggleCityDelegation = useCallback(
    (cityId: string, delegated: boolean) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const res = setCityDelegated(prev, cityId, delegated);
        if (!res.ok && res.error) {
          notify(res.error, 'error');
          return res.state;
        }
        const cityName = prev.cities[cityId]?.name ?? '都市';
        playSfx('click', soundEnabled);
        notify(
          delegated
            ? `已將「${cityName}」委任 AI 治理（僅接管本城內政／建設／商隊）。`
            : `已解除「${cityName}」委任，回歸手動管理。`,
          'info'
        );
        return res.state;
      });
    },
    [soundEnabled, notify]
  );

  const handleResolveCaptive = useCallback(
    (generalId: string, action: CaptiveDisposalAction) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const res = resolveCityCaptureCaptive(prev, generalId, action);
        if (!res.ok && res.error) {
          notify(res.error, 'error');
          return res.state;
        }
        playSfx(action === 'execute' ? 'demolish' : action === 'recruit' ? 'milestone' : 'click', soundEnabled);
        return res.state;
      });
    },
    [soundEnabled, notify]
  );

  const handleResolveAllCaptives = useCallback(
    (action: CaptiveDisposalAction) => {
      setGameState((prev) => {
        if (!prev) return prev;
        const res = resolveAllCityCaptureCaptives(prev, action);
        if (!res.ok && res.error) {
          notify(res.error, 'error');
          return res.state;
        }
        playSfx(action === 'execute' ? 'demolish' : action === 'recruit' ? 'milestone' : 'click', soundEnabled);
        return res.state;
      });
    },
    [soundEnabled, notify]
  );

  const handleDismissCityCapture = useCallback(() => {
    setGameState((prev) => {
      if (!prev) return prev;
      const res = dismissPendingCityCapture(prev);
      if (!res.ok && res.error) {
        notify(res.error, 'error');
        return res.state;
      }
      playSfx('click', soundEnabled);
      return res.state;
    });
  }, [soundEnabled, notify]);

  // 全國 AI 委任自動推進回合：有阻擋式彈窗或待決事件時自動暫停，避免覆蓋選擇。
  useEffect(() => {
    if (!gameState?.started || !gameState.nationDelegated) return;
    const isBlocked = Boolean(
      tacticalBattle ||
        battleConfirm ||
        enterCityConfirm ||
        activeCityCapture ||
        activeTruceProposal ||
        activeConsortOffer ||
        eventModal ||
        encounterModal ||
        daughterModal ||
        endingModal ||
        showSaveModal ||
        showDiplomacyModal ||
        showIntelligenceModal ||
        showRoyalFamilyModal ||
        showGeneralRosterModal ||
        showCultureTradeModal ||
        showFactionCultureModal ||
        caravanCityId ||
        showCheatModal ||
        showHelpModal ||
        talentModalCityId ||
        banquetCityId ||
        gameState.pendingBattle ||
        gameState.pendingEvent ||
        gameState.pendingEncounter ||
        gameState.pendingDaughterChoice ||
        gameState.pendingEnding
    );
    if (isBlocked) return;
    const timer = window.setTimeout(() => {
      handleEndTurn();
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [
    gameState?.started,
    gameState?.nationDelegated,
    gameState?.turn,
    gameState?.pendingBattle,
    gameState?.pendingEvent,
    gameState?.pendingEncounter,
    gameState?.pendingDaughterChoice,
    gameState?.pendingEnding,
    tacticalBattle,
    battleConfirm,
    enterCityConfirm,
    activeCityCapture,
    activeTruceProposal,
    activeConsortOffer,
    eventModal,
    encounterModal,
    daughterModal,
    endingModal,
    showSaveModal,
    showDiplomacyModal,
    showIntelligenceModal,
    showRoyalFamilyModal,
    showGeneralRosterModal,
    showCultureTradeModal,
    showFactionCultureModal,
    caravanCityId,
    showCheatModal,
    showHelpModal,
    talentModalCityId,
    banquetCityId,
    handleEndTurn,
  ]);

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
            onChangeFactionColor={handleChangeFactionColor}
            onOpenFactionCulture={() => setShowFactionCultureModal(true)}
            onOpenCultureTrade={() => setShowCultureTradeModal(true)}
            onOpenIntelligence={() => setShowIntelligenceModal(true)}
            onOpenDiplomacy={() => setShowDiplomacyModal(true)}
            onOpenRoyalFamily={() => setShowRoyalFamilyModal(true)}
            onOpenGeneralRoster={() => {
              setRosterPreset(null);
              setShowGeneralRosterModal(true);
            }}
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
              resetSessionModals();
              setGameState(null);
            }}
            onQuickSave={handleQuickSave}
            onToggleNationDelegation={() => handleToggleNationDelegation()}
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
                  onIssueWorkerShips={handleIssueWorkerShips}
                  onRecruitUnit={handleRecruitUnit}
                  onDisbandUnit={handleDisbandUnit}
                  onEnterFriendlyCity={handleEnterFriendlyCity}
                  onReplaceUnitLeader={handleReplaceUnitLeader}
                  onOpenBattle={handleOpenBattle}
                  onDemolishImprovement={handleDemolishImprovement}
                  onDemolishCityImprovement={handleDemolishCityImprovement}
                  onSetTaxRate={handleSetTaxRate}
                  onUpgradeCity={handleUpgradeCity}
                  onDispatchCaravan={handleDispatchCaravan}
                  onCancelCaravan={handleCancelCaravan}
                  onRecruitWandering={handleRecruitWandering}
                  onSearchGenerals={handleSearchGenerals}
                  onOpenRosterWandering={handleOpenRosterWandering}
                  onOpenFactionCulture={() => setShowFactionCultureModal(true)}
                  onOpenCityConstruction={(cityId) => {
                    setPickerAutoRepeat(false);
                    setPickerRequest({ type: 'construction', cityId, target: 'repair_defense' });
                  }}
                  onCancelCityConstruction={handleCancelCityConstruction}
                  onStartCityResearch={(cityId) => {
                    setPickerAutoRepeat(false);
                    setPickerRequest({ type: 'research', cityId });
                  }}
                  onCancelCityResearch={handleCancelCityResearch}
                  onOpenTalentDiscovery={(cityId) => setTalentModalCityId(cityId)}
                  onOpenBanquet={(cityId) => setBanquetCityId(cityId)}
                  onRewardGold={handleRewardGold}
                  onBestowTreasure={handleBestowTreasure}
                  onTransferGeneral={handleTransferGeneral}
                  onAppointGovernor={handleAppointGovernor}
                  onReliefCity={handleReliefCity}
                  onLevyCityEmergency={handleLevyCityEmergency}
                  onToggleCityDelegation={handleToggleCityDelegation}
                  onToggleNationDelegation={(val) => handleToggleNationDelegation(val)}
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
                  onConfirmRoadPlan={handleConfirmRoadPlan}
                  onCancelRoadPlanDraft={() => setRoadPlanDraft(null)}
                  onAbortActiveRoadPlan={handleAbortActiveRoadPlan}
                />
              )}

              {(() => {
                const commandBarCity = (() => {
                  if (drawerMode || !gameState.selectedHexKey) return null;
                  const selTile = gameState.tiles[gameState.selectedHexKey];
                  const selCity = selTile?.cityId ? gameState.cities[selTile.cityId] : undefined;
                  if (!selCity || selCity.factionId !== gameState.playerFactionId) return null;
                  return selCity;
                })();
                return (
                  <>
                    <ChronicleLog
                      logs={gameState.logs}
                      hasBottomLeftCityCard={Boolean(commandBarCity)}
                    />

                    {/* Phase W1：三國志 11 底部六大類都市指令列＋精簡都市小卡 */}
                    {commandBarCity && (
                      <CityCommandBar
                        state={gameState}
                        cityId={commandBarCity.id}
                    onOpenSidePanel={() => setDrawerMode('inspect')}
                    onInvest={(cityId, focus) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'invest', cityId, focus });
                    }}
                    onStartConstruction={(cityId, target) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'construction', cityId, target });
                    }}
                    onCancelConstruction={handleCancelCityConstruction}
                    onStartResearch={(cityId) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'research', cityId });
                    }}
                    onCancelResearch={handleCancelCityResearch}
                    onOpenMarket={(cityId) => setMarketCityId(cityId)}
                    onRecruitWorker={(cityId) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'worker', cityId });
                    }}
                    onOpenCaravan={(cityId) => setCaravanCityId(cityId)}
                    onOpenConvoy={(cityId) => setConvoyCityId(cityId)}
                    onOpenArmyFormation={(cityId) => setArmyFormationCityId(cityId)}
                    onMilitaryOrder={(cityId, kind) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'military', cityId, kind });
                    }}
                    onCancelMilitaryJob={(cityId, kind: MilitaryJobKind) => {
                      const res = cancelMilitaryJob(gameState, cityId, kind);
                      if (!res.ok) notify(res.error ?? '取消失敗', 'error');
                      else {
                        setGameState(res.state);
                        playSfx('click', soundEnabled);
                        notify(`已中止【${MILITARY_ORDER_LABELS[kind]}】督造。`, 'info');
                      }
                    }}
                    onSearchGenerals={(cityId) => {
                      setPickerAutoRepeat(false);
                      setPickerRequest({ type: 'search', cityId });
                    }}
                    onOpenRoster={(tab) => {
                      setRosterPreset({
                        tab: tab === 'wandering' ? 'wandering' : 'mine',
                        query: '',
                        ownTerritoryOnly: tab === 'wandering',
                      });
                      setShowGeneralRosterModal(true);
                    }}
                    onOpenDiplomacy={() => setShowDiplomacyModal(true)}
                    onOpenRoyalFamily={() => setShowRoyalFamilyModal(true)}
                    onOpenBanquet={(cityId) => setBanquetCityId(cityId)}
                    onOpenTalentDiscovery={(cityId) => setTalentModalCityId(cityId)}
                    onOpenIntelligence={() => setShowIntelligenceModal(true)}
                    onToggleNationDelegation={() => handleToggleNationDelegation()}
                    onToggleCityDelegation={handleToggleCityDelegation}
                    onUpgradeCity={handleUpgradeCity}
                    onReliefCity={handleReliefCity}
                  />
                    )}
                  </>
                );
              })()}

              {gameState.nationDelegated && (
                <div className="delegation-banner">
                  <span>🤖 全國 AI 委任接管中 — AI 正在自動治理內政、外交與作戰</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-delegated-active"
                    onClick={() => handleToggleNationDelegation(false)}
                  >
                    解除全國委任（回歸玩家控制）
                  </button>
                </div>
              )}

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

      {caravanCityId && gameState && (
        <CaravanDispatchModal
          state={gameState}
          cityId={caravanCityId}
          onDispatchCaravan={handleDispatchCaravan}
          onCancelCaravan={handleCancelCaravan}
          onClose={() => setCaravanCityId(null)}
        />
      )}

      {showFactionCultureModal && gameState && (
        <FactionCultureModal
          state={gameState}
          onUnlockNode={handleUnlockCultureNode}
          onExecuteDecree={handleExecuteCultureDecree}
          onClose={() => setShowFactionCultureModal(false)}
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
          onOpenFactionCulture={() => setShowFactionCultureModal(true)}
        />
      )}

      {showIntelligenceModal && gameState && (
        <IntelligenceModal
          state={gameState}
          onRewardGold={handleRewardGold}
          onBestowTreasure={handleBestowTreasure}
          onRecruitWandering={handleRecruitWandering}
          onChangeFactionColor={handleChangeFactionColor}
          onFocusHex={(col, row) => {
            handleSelectHex(col, row);
            focusHex(col, row);
          }}
          onClose={() => setShowIntelligenceModal(false)}
        />
      )}

      {showDiplomacyModal && gameState && (
        <DiplomacyModal
          state={gameState}
          onClose={() => setShowDiplomacyModal(false)}
          onPerform={handlePerformDiplomacy}
          onPerformStrategy={handlePerformStrategy}
        />
      )}

      {activeCityCapture && !tacticalBattle && !battleConfirm && (
        <CityCaptureModal
          capture={activeCityCapture}
          onResolveCaptive={handleResolveCaptive}
          onResolveAllCaptives={handleResolveAllCaptives}
          onClose={handleDismissCityCapture}
        />
      )}

      {activeTruceProposal &&
        !tacticalBattle &&
        !battleConfirm &&
        !enterCityConfirm &&
        !activeCityCapture && (
          <div className="modal-backdrop">
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>🕊️ 外交停戰請求</h2>
              </div>
              <div className="modal-body">
                <p>
                  「<strong>{activeTruceProposal.proposerFactionName}</strong>」派遣使節「
                  <strong>{activeTruceProposal.executorGeneralName}</strong>」前來議和，請求停戰{' '}
                  <strong>{activeTruceProposal.truceTurns}</strong> 季，並願奉上議和金{' '}
                  <strong>{activeTruceProposal.offeredGold}</strong>。
                </p>
                <p style={{ fontSize: 13, color: '#d8c298' }}>
                  同意後雙方立即停戰 {activeTruceProposal.truceTurns} 季（關係 +10，獲得金{' '}
                  {activeTruceProposal.offeredGold}）；拒絕則維持交戰狀態（關係 −5）。
                </p>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button
                    className="btn"
                    onClick={() => handleResolveTruceProposal(activeTruceProposal.id, false)}
                  >
                    拒絕停戰（繼續交戰）
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={() => handleResolveTruceProposal(activeTruceProposal.id, true)}
                  >
                    同意停戰（停戰 {activeTruceProposal.truceTurns} 季）
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {enterCityConfirm && gameState && (
        <div className="modal-backdrop" onClick={() => setEnterCityConfirm(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>部隊進入己方城市</h2>
            </div>
            <div className="modal-body">
              <p>
                「<strong>{enterCityConfirm.unitName}</strong>」即將移動至己方城市「
                <strong>{enterCityConfirm.cityName}</strong>」。請問是否要進城並解散部隊？
              </p>
              <p style={{ fontSize: 13, color: '#d8c298' }}>
                {enterCityConfirm.generalName
                  ? `選擇「進城（解散部隊）」將解散部隊，並將帶隊武將「${enterCityConfirm.generalName}」調入「${enterCityConfirm.cityName}」。`
                  : `選擇「進城（解散部隊）」將解散該部隊。`}
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button className="btn" onClick={() => setEnterCityConfirm(null)}>
                  取消
                </button>
                <button className="btn" onClick={handleConfirmMoveOnlyToCity}>
                  僅移動（保留部隊）
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() =>
                    handleEnterFriendlyCity(enterCityConfirm.unitId, enterCityConfirm.cityId)
                  }
                >
                  進城（解散部隊）
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeConsortOffer &&
        !tacticalBattle &&
        !battleConfirm &&
        !enterCityConfirm &&
        !activeCityCapture &&
        !activeTruceProposal &&
        !banquetCityId &&
        gameState && (
          <ConsortOfferModal
            offer={activeConsortOffer}
            playerGold={gameState.factions[gameState.playerFactionId]?.gold ?? 0}
            onResolve={handleResolveConsortOffer}
          />
        )}

      {eventModal && !activeCityCapture && !activeTruceProposal && !activeConsortOffer && gameState && getHistoricalEvent(eventModal.eventId) && (
        <EventChoiceModal
          state={gameState}
          event={getHistoricalEvent(eventModal.eventId)!}
          factionId={eventModal.factionId}
          onChoose={handleChooseEventBranch}
        />
      )}

      {encounterModal && gameState && getSeasonalEncounter(encounterModal.encounterId) && (
        <EncounterChoiceModal
          state={gameState}
          encounter={getSeasonalEncounter(encounterModal.encounterId)!}
          factionId={encounterModal.factionId}
          cityId={encounterModal.cityId}
          caravanId={encounterModal.caravanId}
          onChoose={handleChooseEncounterBranch}
        />
      )}

      {showGeneralRosterModal && gameState && (
        <GeneralRosterModal
          state={gameState}
          initialTab={rosterPreset?.tab}
          initialQuery={rosterPreset?.query}
          initialOwnTerritoryOnly={rosterPreset?.ownTerritoryOnly}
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

      {showRoyalFamilyModal && gameState && (
        <RoyalFamilyModal
          state={gameState}
          onClose={() => setShowRoyalFamilyModal(false)}
          onAssignMentor={handleAssignMentor}
          onRemoveMentor={handleRemoveMentor}
          onMarryPrincess={handleMarryPrincess}
          onOpenBanquet={(cityId) => setBanquetCityId(cityId)}
        />
      )}

      {daughterModal && gameState && gameState.generals[daughterModal.childId] && (
        <RoyalDaughterModal
          state={gameState}
          child={gameState.generals[daughterModal.childId]}
          onChoose={handleChooseDaughterRoute}
        />
      )}

      {endingModal && gameState && (
        <EndingModal state={gameState} ending={endingModal} onContinue={handleContinueEnding} />
      )}

      {banquetCityId && gameState && (
        <BanquetModal
          state={gameState}
          cityId={banquetCityId}
          soundEnabled={soundEnabled}
          secretSceneUnlocked={secretKeyUnlocked}
          onStartBanquet={(nextState) => setGameState(nextState)}
          onFinishBanquet={(session: BanquetSession) => {
            setGameState((prev) =>
              prev ? commitBanquetToGameState(prev, session) : prev
            );
            setBanquetCityId(null);
            notify('宴會圓滿結束！', 'info');
          }}
          onClose={() => setBanquetCityId(null)}
          onNotify={notify}
        />
      )}

      {armyFormationCityId && gameState && (
        <ArmyFormationModal
          state={gameState}
          cityId={armyFormationCityId}
          onFormed={(nextState, unitId) => {
            setGameState(unitId ? { ...nextState, selectedUnitId: unitId } : nextState);
            setArmyFormationCityId(null);
            playSfx('milestone', soundEnabled);
            notify('一軍六部軍團已編組出征！', 'info');
          }}
          onClose={() => setArmyFormationCityId(null)}
          onNotify={notify}
        />
      )}

      {marketCityId && gameState && (
        <CityMarketModal
          state={gameState}
          cityId={marketCityId}
          onTrade={(cityId, params: { action: 'buy' | 'sell'; kind: MarketItemEntry['kind']; specialtyId?: SpecialtyId; quantity: number }) => {
            const res = tradeCityMarket(gameState, cityId, params);
            if (!res.ok) notify(res.error ?? '交易失敗', 'error');
            else {
              setGameState(res.state);
              playSfx('coin', soundEnabled);
              notify(params.action === 'buy' ? '市集購入成功，已入庫。' : '市集售出成功。', 'info');
            }
          }}
          onClose={() => setMarketCityId(null)}
        />
      )}

      {convoyCityId && gameState && (
        <SupplyConvoyModal
          state={gameState}
          originCityId={convoyCityId}
          onDispatch={(params: {
            originCityId: string;
            targetCityId: string;
            generalId: string;
            cargo: SupplyCargo;
            afterArrival: 'stay' | 'return';
            recurring?: boolean;
          }) => {
            const res = dispatchSupplyConvoy(gameState, params);
            if (!res.ok) notify(res.error ?? '派遣輸送隊失敗', 'error');
            else {
              setGameState(res.state);
              playSfx('click', soundEnabled);
              notify('輜重運兵輸送隊已出發！', 'info');
            }
          }}
          onCancelConvoy={(convoyId) => {
            const res = cancelSupplyConvoy(gameState, convoyId);
            if (!res.ok) notify(res.error ?? '撤銷失敗', 'error');
            else {
              setGameState(res.state);
              playSfx('click', soundEnabled);
              notify('已撤銷輸送隊並返還物資。', 'info');
            }
          }}
          onClose={() => setConvoyCityId(null)}
        />
      )}

      {pickerRequest && gameState && (() => {
        const city = gameState.cities[pickerRequest.cityId];
        if (!city) return null;
        if (pickerRequest.type === 'military') {
          const isJob =
            pickerRequest.kind === 'bows' ||
            pickerRequest.kind === 'siegeEngines' ||
            pickerRequest.kind === 'warships';
          const sortKey =
            pickerRequest.kind === 'conscript' ||
            pickerRequest.kind === 'horses' ||
            pickerRequest.kind === 'elephants'
              ? 'leadPol'
              : 'intPol';
          return (
            <GeneralPickerModal
              state={gameState}
              cityId={pickerRequest.cityId}
              title={`${city.name}・${MILITARY_ORDER_LABELS[pickerRequest.kind]}`}
              subtitle={isJob ? '多回合工期督造（完工前鎖定槽位與督造武將）' : '單回合即時軍務（依武將能力與城市條件計算上限）'}
              defaultSortKey={sortKey}
              extraToggle={
                isJob
                  ? {
                      label: '完工後自動續辦（常駐產線）',
                      value: pickerAutoRepeat,
                      onChange: setPickerAutoRepeat,
                    }
                  : undefined
              }
              renderPreview={(ids) => {
                if (ids.length === 0) {
                  return { text: '請勾選 1 名駐城閒置武將以即時試算費用與產量。', canConfirm: false };
                }
                const pv = previewMilitaryOrder(gameState, pickerRequest.cityId, pickerRequest.kind, ids[0]);
                return {
                  text: pv.allowed
                    ? `預計產出 ${pv.expectedOutput.toLocaleString()} ${MILITARY_ORDER_UNITS[pickerRequest.kind]} ｜ 金 -${pv.goldCost}、糧 -${pv.foodCost}${pv.isJob ? ` ｜ 工期 ${pv.durationTurns} 回合` : ''}`
                    : '無法執行此軍務',
                  detail: [pv.capLabel, pv.bonusNote].filter(Boolean).join(' ・ '),
                  canConfirm: pv.allowed,
                  errorText: pv.allowed ? undefined : pv.reason,
                };
              }}
              onConfirm={(ids) => {
                if (ids.length === 0) return;
                const res = executeMilitaryOrder(
                  gameState,
                  pickerRequest.cityId,
                  pickerRequest.kind,
                  ids[0],
                  isJob ? { autoRepeat: pickerAutoRepeat } : undefined
                );
                if (!res.ok) notify(res.error ?? '軍務執行失敗', 'error');
                else {
                  setGameState(res.state);
                  playSfx('build', soundEnabled);
                  notify(`已執行「${city.name}」${MILITARY_ORDER_LABELS[pickerRequest.kind]}！`, 'info');
                  setPickerRequest(null);
                }
              }}
              onClose={() => setPickerRequest(null)}
            />
          );
        }
        if (pickerRequest.type === 'construction') {
          const targetLabel = getCityConstructionLabel(pickerRequest.target);
          return (
            <GeneralPickerModal
              state={gameState}
              cityId={pickerRequest.cityId}
              title={`${city.name}・${pickerRequest.target === 'repair_defense' ? '修繕城防' : `興建${targetLabel}`}`}
              subtitle="請勾選 1 名駐城武將督建（政治力愈高工期愈短；完工後自動配置於最佳腹地地格）"
              defaultSortKey="politics"
              renderPreview={(ids) => {
                if (ids.length === 0) {
                  return { text: '請勾選 1 名督建武將。', canConfirm: false };
                }
                const g = gameState.generals[ids[0]];
                const pol = g ? getEffectiveGeneralStats(gameState, g).politics : 0;
                const turns = calcCityConstructionTurns(gameState, ids[0], pickerRequest.target);
                return {
                  text: `將由「${g?.name}」（政治 ${pol}）督建【${targetLabel}】，預計工期 ${turns} 回合。`,
                  detail:
                    pickerRequest.target === 'repair_defense'
                      ? '完工後依政治力回復城防值（上限 100）。'
                      : '完工後自動於都市腹地最佳空地（或升級既有對應設施）落成。',
                  canConfirm: true,
                };
              }}
              onConfirm={(ids) => {
                if (ids.length === 0) return;
                const res = startCityConstruction(
                  gameState,
                  pickerRequest.cityId,
                  pickerRequest.target,
                  ids[0]
                );
                if (!res.ok) notify(res.error ?? '無法開始督建', 'error');
                else {
                  setGameState(res.state);
                  playSfx('build', soundEnabled);
                  notify(`已展開「${city.name}」${targetLabel}工程！`, 'info');
                  setPickerRequest(null);
                }
              }}
              onClose={() => setPickerRequest(null)}
            />
          );
        }
        if (pickerRequest.type === 'research') {
          return (
            <GeneralPickerModal
              state={gameState}
              cityId={pickerRequest.cityId}
              title={`${city.name}・興學研鑽`}
              subtitle="請勾選 1 名駐城武將主持學堂研鑽（智力與學堂數決定工期與文化點產出）"
              defaultSortKey="intellect"
              renderPreview={(ids) => {
                if (ids.length === 0) {
                  return { text: '請勾選 1 名主持武將。', canConfirm: false };
                }
                const g = gameState.generals[ids[0]];
                const intel = g ? getEffectiveGeneralStats(gameState, g).intellect : 0;
                const pv = previewCityResearch(gameState, pickerRequest.cityId, ids[0]);
                if (!pv.ok) {
                  return { text: pv.reason ?? '無法研鑽', canConfirm: false, errorText: pv.reason };
                }
                return {
                  text: `將由「${g?.name}」（智力 ${intel}）主持研鑽，工期 ${pv.turns} 回合，預計產出 +${pv.expectedCp} 文化點。`,
                  detail: `目前腹地學堂 ×${pv.academyCount}・費用金 ${pv.goldCost}`,
                  canConfirm: (gameState.factions[gameState.playerFactionId]?.gold ?? 0) >= pv.goldCost,
                  errorText:
                    (gameState.factions[gameState.playerFactionId]?.gold ?? 0) < pv.goldCost
                      ? `國庫資金不足（需金 ${pv.goldCost}）`
                      : undefined,
                };
              }}
              onConfirm={(ids) => {
                if (ids.length === 0) return;
                const res = startCityResearch(gameState, pickerRequest.cityId, ids[0]);
                if (!res.ok) notify(res.error ?? '無法執行興學研鑽', 'error');
                else {
                  setGameState(res.state);
                  playSfx('build', soundEnabled);
                  notify(`「${city.name}」學堂興學研鑽開始！`, 'info');
                  setPickerRequest(null);
                }
              }}
              onClose={() => setPickerRequest(null)}
            />
          );
        }
        if (pickerRequest.type === 'invest') {
          const focusLabel =
            pickerRequest.focus === 'agriculture'
              ? '農耕開發'
              : pickerRequest.focus === 'pasture'
                ? '牧畜振興'
                : pickerRequest.focus === 'commerce'
                  ? '商業振興'
                  : '城防修繕';
          return (
            <GeneralPickerModal
              state={gameState}
              cityId={pickerRequest.cityId}
              title={`${city.name}・${focusLabel}`}
              subtitle="請勾選 1 名駐城閒置武將執行內政投資（依政治力決定成效）"
              defaultSortKey="politics"
              renderPreview={(ids) =>
                ids.length === 0
                  ? { text: '請勾選 1 名執行武將。', canConfirm: false }
                  : {
                      text: `將由「${gameState.generals[ids[0]]?.name}」執行${focusLabel}（政治 ${gameState.generals[ids[0]]?.politics}）`,
                      canConfirm: true,
                    }
              }
              onConfirm={(ids) => {
                if (ids.length === 0) return;
                handleInvestCity(pickerRequest.cityId, pickerRequest.focus, ids[0]);
                setPickerRequest(null);
              }}
              onClose={() => setPickerRequest(null)}
            />
          );
        }
        if (pickerRequest.type === 'worker') {
          const faction = gameState.factions[gameState.playerFactionId];
          const canAfford =
            Boolean(faction) &&
            faction.gold >= UNIT_COSTS.worker.gold &&
            faction.food >= UNIT_COSTS.worker.food;
          return (
            <GeneralPickerModal
              state={gameState}
              cityId={pickerRequest.cityId}
              title={`${city.name}・編組工作隊`}
              subtitle="請勾選 1 名駐城閒置武將率領工作隊（具「開拓」特技者鋪路費半價）"
              defaultSortKey="politics"
              renderPreview={(ids) => {
                if (ids.length === 0) {
                  return { text: '請勾選 1 名帶隊武將。', canConfirm: false };
                }
                const g = gameState.generals[ids[0]];
                const hasPioneer = g?.traits.includes('開拓');
                return {
                  text: `將由「${g?.name}」率領工作隊出城（金 -${UNIT_COSTS.worker.gold}、糧 -${UNIT_COSTS.worker.food}）`,
                  detail: hasPioneer ? '★ 此將具「開拓」特技，鋪設街道費用減半！' : '負責開墾農田、牧場、村落、市集與連續鋪路。',
                  canConfirm: canAfford,
                  errorText: canAfford ? undefined : `資源不足（需 金 ${UNIT_COSTS.worker.gold}・糧 ${UNIT_COSTS.worker.food}）`,
                };
              }}
              onConfirm={(ids) => {
                if (ids.length === 0 || !canAfford) return;
                handleRecruitUnit(pickerRequest.cityId, 'worker', ids[0]);
                setPickerRequest(null);
              }}
              onClose={() => setPickerRequest(null)}
            />
          );
        }
        return (
          <GeneralPickerModal
            state={gameState}
            cityId={pickerRequest.cityId}
            title={`${city.name}・尋訪人才（含低機率尋寶）`}
            subtitle="請勾選 1 名駐城閒置武將執行尋訪（每回合每城限 1 次）"
            defaultSortKey="intellect"
            renderPreview={(ids) =>
              ids.length === 0
                ? { text: '請勾選 1 名執行武將。', canConfirm: false }
                : {
                    text: `將由「${gameState.generals[ids[0]]?.name}」前往尋訪（智謀 ${gameState.generals[ids[0]]?.intellect}）`,
                    detail: '有機會尋得在野人才，並有 4%–6% 低機率順帶尋獲無主寶物。',
                    canConfirm: true,
                  }
            }
            onConfirm={(ids) => {
              if (ids.length === 0) return;
              handleSearchGenerals(pickerRequest.cityId, ids[0]);
              setPickerRequest(null);
            }}
            onClose={() => setPickerRequest(null)}
          />
        );
      })()}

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

      {grandPreview && gameState && (
        <BattlePreviewModal
          preview={grandPreview}
          canCancel={grandPreviewCancelable}
          onManualCommand={handleGrandManualCommand}
          onAutoResolve={handleGrandAutoResolve}
          onForceRetreat={handleGrandForceRetreat}
          onCancel={() => setGrandPreview(null)}
        />
      )}

      {grandBattle && gameState && (
        <GrandBattleModal
          gameState={gameState}
          initialBattle={grandBattle}
          onFinish={handleFinishGrandBattle}
          soundEnabled={soundEnabled}
        />
      )}

      {tacticalBattle && gameState && (
        <TacticalBattleModal
          state={gameState}
          initialBattle={tacticalBattle}
          onFinish={handleFinishTacticalBattle}
          siegeCityName={
            tacticalBattleSession?.targetCityId
              ? (gameState.cities[tacticalBattleSession.targetCityId]?.name ?? null)
              : null
          }
          soundEnabled={soundEnabled}
        />
      )}

      {battleConfirm && gameState && (
        <div className="modal-backdrop" onClick={handleCancelBattleConfirm}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {battleConfirm.targetUnitId
                  ? `開戰確認（${battleConfirm.kind === 'siege' ? '攻城戰' : '野戰'}）`
                  : '空城佔領確認'}
              </h2>
            </div>
            <div className="modal-body">
              <p>
                「{battleConfirm.attackerName}」將
                {battleConfirm.targetUnitId ? '進攻' : '佔領'}
                {battleConfirm.kind === 'siege' && battleConfirm.cityName
                  ? `「${battleConfirm.cityName}」`
                  : ''}
                {battleConfirm.defenderName
                  ? `「${battleConfirm.defenderName}」`
                  : ''}
                （{battleConfirm.defenderFactionName}）
                {battleConfirm.targetUnitId
                  ? '，開戰後將進入戰術戰場。'
                  : '——城內無守軍，確認後直接佔領，不開戰。'}
              </p>
              <p>
                {battleConfirm.targetUnitId
                  ? '攻守雙方鄰接的友軍最多各 4 支參戰；戰鬥結束前部隊無法移動。'
                  : '佔領後太守與駐軍武將將下野在野，部隊移入城格。'}
              </p>
              {battleConfirm.ambush && battleConfirm.targetUnitId && (
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#ffd27a',
                    lineHeight: 1.7,
                    border: '1px solid rgba(255, 210, 122, 0.6)',
                    background: 'rgba(255, 210, 122, 0.08)',
                    borderRadius: 6,
                    padding: '6px 10px',
                  }}
                >
                  ⚑ 伏擊！敵軍設有埋伏（孫子兵法）：開戰時敵方士氣 −10、伏兵方先手。
                </div>
              )}
              {battleConfirm.willAutoDeclareWar && (
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#f5a599',
                    lineHeight: 1.7,
                    border: '1px solid rgba(245, 165, 153, 0.6)',
                    background: 'rgba(245, 165, 153, 0.08)',
                    borderRadius: 6,
                    padding: '6px 10px',
                  }}
                >
                  ⚠ 此舉將正式宣戰：目前與「{battleConfirm.defenderFactionName}」為中立關係，
                  {battleConfirm.targetUnitId ? '開戰' : '佔領'}後將進入交戰狀態（關係 −30）。
                </div>
              )}
              {battleConfirm.kind === 'siege' && siegePrep && (
                <div
                  style={{
                    fontSize: 13,
                    color: '#d8c298',
                    lineHeight: 1.7,
                    borderTop: '1px solid #4a3823',
                    paddingTop: 8,
                  }}
                >
                  <div>
                    城防：城門 {siegePrep.gateHp}、箭塔 {siegePrep.towerCount} 座各{' '}
                    {siegePrep.towerHp}、城牆 {siegePrep.wallCount} 格各 {siegePrep.wallHp}
                  </div>
                  <div>
                    我方參戰 {siegePrep.attackerCount} 支；
                    {siegePrep.siegeUnitNames.length > 0
                      ? `攻城兵種：${siegePrep.siegeUnitNames.join('、')}（對城防傷害 ×1.5）`
                      : '無攻城兵種（對城防無 ×1.5 加成，破門較慢）'}
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn" onClick={handleCancelBattleConfirm}>
                  取消（不移動）
                </button>
                <button className="btn btn-primary" onClick={handleConfirmBattle}>
                  {battleConfirm.targetUnitId ? '確認開戰' : '確認佔領'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default App;
