/**
 * Phase 3B-18 — 戰術戰場 UI（戰鬥線第 2 項）。
 *
 * 全屏覆蓋層：15×11 棋盤以 Canvas 2D 俯視繪製（odd-r pointy-top，
 * 沿用 src/utils/hex.ts 的 hexToPixel／pixelToHex，不依賴 HexMapCanvas），
 * 右側為指令選單與戰報欄。
 *
 * 回合流程：玩家操作我方回合；敵方回合由 AI 戰術行為自動執行
 * （Phase 3B-23，src/engine/tacticalAI.ts 的 planAiStep 逐步執行，
 * 每步約 0.5 秒，玩家看得到 AI 在做什麼；單挑時彈出特寫視窗，
 * 需玩家按「繼續戰鬥」才繼續）。
 *
 * 戰鬥結束後：結果畫面 → 俘虜四選一（勝方為玩家時）與寶物繳獲 →
 * onFinish 回傳最終戰場、俘虜選擇與繳獲寶物，由 App 回寫遊戲狀態。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Swords } from 'lucide-react';
import { UNIT_COSTS } from '../data/cultures';
import {
  buildBattleSummary,
  buildFullBattleReport,
  getLootDisplay,
  getNewCaptives,
  getAvailableCommands,
  executeEndTacticalRound,
  executeTacticalCommand,
  executeTacticalMove,
  getReachableHexKeys,
  sfxForBattleCommand,
  type BattleReport,
  type BattleSummary,
  type TacticalCommandId,
} from '../engine/tacticalBattleSession';
import {
  getSiegeStructureStatus,
  resolveCapturedCommander,
  retreatUnit,
  rollTreasureLoot,
  SIEGE_STAGE_LABELS,
  unitCategory,
  type CaptiveChoice,
  type DuelOutcome,
  type TacticalBattle,
  type TacticalCell,
  type TacticalTerrain,
  type TacticalUnit,
} from '../engine/tacticalBattle';
import { planAiStep } from '../engine/tacticalAI';
import { describeUnitBattleBonuses } from '../engine/tacticalBonuses';
import type { GameState } from '../types/game';
import { hexDistance, hexKey, hexToPixel, pixelToHex } from '../utils/hex';
import { playSfx } from '../utils/sound';

export interface TacticalBattleOutcome {
  battle: TacticalBattle;
  /** 每位俘虜的處置（key 為戰術單位 id；勝方非玩家時為空，由回寫端自動釋放） */
  captiveChoices: Record<string, CaptiveChoice>;
  lootedTreasureId: string | null;
}

interface TacticalBattleModalProps {
  state: GameState;
  initialBattle: TacticalBattle;
  onFinish: (outcome: TacticalBattleOutcome) => void;
  /** 攻城目標都市名（Phase 3B-19 會話記下，戰鬥線第 7 項用於標頭與結算呈現） */
  siegeCityName?: string | null;
  /** 音效開關（App 的 soundEnabled，預設開） */
  soundEnabled?: boolean;
}

/** 移動動畫：部隊棋子由舊格滑向新格（約 0.32 秒，Canvas 內插值）。 */
interface MoveAnim {
  unitId: string;
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  startedAt: number;
}

/** 打擊特效：目標格閃爍＋飄字（傷害數字／破門，約 0.9 秒後清除）。 */
interface HitEffect {
  id: string;
  col: number;
  row: number;
  text: string;
  kind: 'damage' | 'breach' | 'fire';
  createdAt: number;
}

const MOVE_ANIM_MS = 320;
const HIT_EFFECT_MS = 900;

/** 城防破損階段著色（Phase 3B-26）：完好灰棕、受損琥珀、危殆紅、破損暗色。 */
const SIEGE_STAGE_COLORS: Record<string, string> = {
  intact: '#6b6f75',
  damaged: '#b98a2e',
  critical: '#c0392b',
  broken: '#3a3230',
};

const HEX_SIZE = 26;
const PAD = 30;
const BOARD_W = Math.ceil(HEX_SIZE * Math.sqrt(3) * 15.5 + PAD * 2);
const BOARD_H = Math.ceil(HEX_SIZE * 1.5 * 10 + HEX_SIZE * Math.sqrt(3) + PAD * 2);

const TERRAIN_COLORS: Record<TacticalTerrain, string> = {
  plains: '#8f7f56',
  steppe: '#a39a62',
  forest: '#4c6b3d',
  desert: '#c2a05e',
  hills: '#7d7468',
  river: '#4d7d99',
};

const COMMAND_HINTS: Partial<Record<TacticalCommandId, string>> = {
  melee: '點選鄰接的敵軍',
  ranged: '點選射程內的敵軍',
  charge: '點選直線 2–3 格內的敵軍',
  fire: '點選 2 格內的目標格',
  flank: '點選鄰接的敵軍',
  siege: '點選射程內的城防結構',
  duel: '點選鄰接的敵方主將',
};

interface DuelInfo {
  attackerName: string;
  defenderName: string;
  attackerCombat: number;
  defenderCombat: number;
  winnerName: string;
  loserName: string;
  wound: number;
  /** 平手：雙方各自退回，無勝負 */
  tied: boolean;
  /** 被俘的敗方武將名（戰後依俘虜處置）；未被俘為 null */
  capturedName: string | null;
}

interface TargetMode {
  commandId: TacticalCommandId;
}

/** 由單挑結果建立特寫視窗資料（玩家指令與 AI 指令共用）。 */
function buildDuelInfo(
  attackerBefore: TacticalUnit,
  defenderBefore: TacticalUnit,
  after: TacticalBattle,
  duel: DuelOutcome
): DuelInfo {
  const baseInfo = {
    attackerName: attackerBefore.generalName ?? attackerBefore.name,
    defenderName: defenderBefore.generalName ?? defenderBefore.name,
    attackerCombat: attackerBefore.combat,
    defenderCombat: defenderBefore.combat,
  };
  if (duel.tied) {
    return {
      ...baseInfo,
      winnerName: '',
      loserName: '',
      wound: 0,
      tied: true,
      capturedName: null,
    };
  }
  const winner = duel.winnerId ? after.units[duel.winnerId] : undefined;
  const loser = duel.loserId ? after.units[duel.loserId] : undefined;
  const capturedUnit = duel.capturedId ? after.units[duel.capturedId] : undefined;
  return {
    ...baseInfo,
    winnerName: winner ? (winner.generalName ?? winner.name) : '',
    loserName: loser ? (loser.generalName ?? loser.name) : '',
    wound: duel.wound,
    tied: false,
    capturedName: capturedUnit ? (capturedUnit.generalName ?? capturedUnit.name) : null,
  };
}

/** 俘虜總覽資料：四維／特技／身上寶物（世界武將資料為準，缺失時退回戰術單位數值）。 */
function getCaptiveProfile(
  state: GameState,
  unit: TacticalUnit
): {
  leadership: number | null;
  combat: number | null;
  intellect: number | null;
  politics: number | null;
  traits: string[];
  treasureNames: string[];
} {
  const general = unit.generalId ? state.generals[unit.generalId] : undefined;
  return {
    leadership: general?.leadership ?? unit.leadership ?? null,
    combat: general?.combat ?? unit.combat ?? null,
    intellect: general?.intellect ?? null,
    politics: general?.politics ?? null,
    traits: general?.traits ?? [],
    treasureNames: (general?.treasureIds ?? unit.treasureIds).map(
      (id) => state.treasures[id]?.name ?? id
    ),
  };
}

function hexPath(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (30 + 60 * i);
    const px = x + size * Math.cos(angle);
    const py = y + size * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export const TacticalBattleModal: React.FC<TacticalBattleModalProps> = ({
  state,
  initialBattle,
  onFinish,
  siegeCityName = null,
  soundEnabled = true,
}) => {
  const [battle, setBattle] = useState<TacticalBattle>(initialBattle);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [inspectedUnitId, setInspectedUnitId] = useState<string | null>(null);
  const [targetMode, setTargetMode] = useState<TargetMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [duelInfo, setDuelInfo] = useState<DuelInfo | null>(null);
  /** 單挑揭曉停頓（Phase 3B-26）：特寫視窗先顯示對決動畫，約 0.7 秒後才揭曉勝負。 */
  const [duelRevealed, setDuelRevealed] = useState(false);
  useEffect(() => {
    if (!duelInfo) return;
    setDuelRevealed(false);
    const t = window.setTimeout(() => setDuelRevealed(true), 700);
    return () => window.clearTimeout(t);
  }, [duelInfo]);
  const [loot, setLoot] = useState<{
    looted: boolean;
    treasureId: string | null;
    roll: number;
  } | null>(null);
  const [captiveChoices, setCaptiveChoices] = useState<Record<string, CaptiveChoice>>({});
  const [captiveNotes, setCaptiveNotes] = useState<Record<string, string | null>>({});
  const [confirmConcede, setConfirmConcede] = useState(false);
  /** 移動動畫與打擊特效（Phase 3B-26）：Canvas 內插值／飄字，引擎狀態不變。 */
  const [moveAnim, setMoveAnim] = useState<MoveAnim | null>(null);
  const [hitEffects, setHitEffects] = useState<HitEffect[]>([]);
  /** 動畫驅動 tick：有效果時以 rAF 持續重繪棋盤，無效果時不跑迴圈。 */
  const [animTick, setAnimTick] = useState(0);
  /** 戰鬥中即時俘虜通知（Phase 3B-24）：新進俘虜池時顯示，戰鬥結束即清除（結果畫面另有俘虜總覽）。 */
  const [captureBanner, setCaptureBanner] = useState<{ text: string; key: number } | null>(null);
  const prevCaptiveIdsRef = useRef<string[]>(initialBattle.capturedCommanderIds);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // AI 逐步執行用：timeout 回呼讀最新戰場（避免閉包舊值），
  // aiActedRef 記錄本回合已行動的部隊 id。
  const battleRef = useRef<TacticalBattle>(battle);
  battleRef.current = battle;
  const aiActedRef = useRef<string[]>([]);
  const aiTimerRef = useRef<number | null>(null);
  const [aiStepTick, setAiStepTick] = useState(0);
  const [aiActionBanner, setAiActionBanner] = useState<string | null>(null);
  const battleEnded = battle.phase !== 'ongoing';
  const playerFactionId = state.playerFactionId;
  const playerWon = battle.winnerFactionId === playerFactionId;
  const livingPlayerUnits = useMemo(
    () =>
      Object.values(battle.units).filter(
        (u) => u.factionId === playerFactionId && !u.retreated && u.hp > 0
      ),
    [battle.units, playerFactionId]
  );
  const allPlayerUnitsActed =
    livingPlayerUnits.length > 0 && livingPlayerUnits.every((u) => u.actedThisTurn);

  const selectedUnit: TacticalUnit | null = selectedUnitId
    ? battle.units[selectedUnitId] ?? null
    : null;
  const inspectedUnit: TacticalUnit | null = inspectedUnitId
    ? battle.units[inspectedUnitId] ?? null
    : null;

  const reachableKeys = useMemo(() => {
    if (!selectedUnit || targetMode) return new Set<string>();
    return getReachableHexKeys(battle, selectedUnit.id);
  }, [battle, selectedUnit, targetMode]);

  const commands = useMemo(() => {
    if (!selectedUnit) return [];
    return getAvailableCommands(battle, selectedUnit.id);
  }, [battle, selectedUnit]);

  // Phase 3B-25：選取／檢視部隊攜帶的戰場加成說明（特技／寶物／光環）。
  const selectedUnitBonuses = useMemo(
    () => (selectedUnit ? describeUnitBattleBonuses(battle, selectedUnit) : []),
    [battle, selectedUnit]
  );
  const inspectedUnitBonuses = useMemo(
    () => (inspectedUnit ? describeUnitBattleBonuses(battle, inspectedUnit) : []),
    [battle, inspectedUnit]
  );

  const turnFactionName = state.factions[battle.turnFactionId]?.name ?? battle.turnFactionId;
  const isPlayerTurn = battle.turnFactionId === playerFactionId;

  /* ---------------- 攻城狀態（Phase 3B-26） ---------------- */
  const siegeStatus = useMemo(
    () => (battle.kind === 'siege' ? getSiegeStructureStatus(battle) : []),
    [battle]
  );
  const siegeStatusByKey = useMemo(
    () => new Map(siegeStatus.map((s) => [hexKey(s.col, s.row), s])),
    [siegeStatus]
  );
  /** 選「築梯／衝車／砲擊」時，射程內可攻擊的城防結構（棋盤金框高亮）。 */
  const siegeTargets = useMemo(() => {
    if (!selectedUnit || targetMode?.commandId !== 'siege') return new Set<string>();
    return new Set(
      siegeStatus
        .filter((s) => s.hp > 0 && hexDistance(selectedUnit, s) <= selectedUnit.range)
        .map((s) => hexKey(s.col, s.row))
    );
  }, [selectedUnit, targetMode, siegeStatus]);
  const siegeGate = siegeStatus.find((s) => s.kind === 'gate');
  const siegeTowers = siegeStatus.filter((s) => s.kind === 'tower');
  const siegeWallHp = siegeStatus
    .filter((s) => s.kind === 'wall')
    .reduce((sum, s) => sum + s.hp, 0);
  const siegeWallMax = siegeStatus
    .filter((s) => s.kind === 'wall')
    .reduce((sum, s) => sum + s.maxHp, 0);

  /* ---------------- 棋盤繪製 ---------------- */
  /** 部隊棋子（移動中的部隊另以插值位置繪製，共用此函式）。 */
  const drawUnitToken = (
    ctx: CanvasRenderingContext2D,
    unit: TacticalUnit,
    cx: number,
    cy: number
  ) => {
    const faction = state.factions[unit.factionId];
    const color = faction?.color ?? '#888888';
    const isSelected = unit.id === selectedUnitId;
    const actor = targetMode && selectedUnit ? selectedUnit : null;
    const isTargetable =
      actor &&
      targetMode?.commandId &&
      ['melee', 'ranged', 'charge', 'flank', 'duel'].includes(targetMode.commandId) &&
      unit.factionId !== actor.factionId;
    ctx.beginPath();
    ctx.arc(cx, cy, HEX_SIZE * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.save();
    if (unit.actedThisTurn) ctx.globalAlpha = 0.72;
    ctx.fill();
    ctx.lineWidth = isSelected ? 3 : isTargetable ? 3 : 1.5;
    ctx.strokeStyle = isSelected
      ? '#ffd86b'
      : isTargetable
        ? '#ff6b5e'
        : unit.actedThisTurn
          ? 'rgba(26, 20, 15, 0.55)'
          : '#1a140f';
    ctx.stroke();
    ctx.restore();
    // 兵種字
    ctx.fillStyle = '#fff8e6';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(UNIT_COSTS[unit.type]?.shortGlyph ?? '兵', cx, cy - 1);
    // 主將星
    if (unit.isCommander) {
      ctx.fillStyle = '#ffd86b';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('★', cx + 13, cy - 13);
    }
    // 已行動標記（每回合僅能移動或攻擊一次）
    if (unit.actedThisTurn) {
      ctx.fillStyle = '#1b281c';
      ctx.beginPath();
      ctx.arc(cx - 12, cy - 12, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7ddb8a';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#7ddb8a';
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('✓', cx - 12, cy - 11.5);
    }
    // HP 條
    const barW = 30;
    const barY = cy + HEX_SIZE * 0.62 + 3;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - barW / 2, barY, barW, 4);
    ctx.fillStyle = unit.hp / unit.maxHp > 0.5 ? '#7ddb8a' : unit.hp / unit.maxHp > 0.25 ? '#e8c85a' : '#e06a5a';
    ctx.fillRect(cx - barW / 2, barY, barW * Math.max(0, unit.hp / unit.maxHp), 4);
    // HP 數字
    ctx.fillStyle = '#f7e7c4';
    ctx.font = '10px sans-serif';
    ctx.fillText(`${unit.hp}`, cx, barY + 12);
  };

  const drawBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, BOARD_W, BOARD_H);

    const actor = targetMode && selectedUnit ? selectedUnit : null;

    for (const row of battle.cells) {
      for (const cell of row) {
        const { x, y } = hexToPixel(cell.col, cell.row, HEX_SIZE);
        const cx = x + PAD;
        const cy = y + PAD;
        hexPath(ctx, cx, cy, HEX_SIZE - 1);
        ctx.fillStyle = TERRAIN_COLORS[cell.terrain];
        ctx.fill();
        ctx.strokeStyle = 'rgba(20, 14, 8, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (cell.burning) {
          // 燃燒火焰閃爍（Phase 3B-26）：透明度隨 animTick 起伏；rAF 在有燃燒格時持續重繪。
          const flicker = 0.45 + 0.15 * Math.sin(animTick / 2.5);
          hexPath(ctx, cx, cy, HEX_SIZE - 1);
          ctx.fillStyle = `rgba(230, 110, 30, ${flicker.toFixed(2)})`;
          ctx.fill();
          ctx.fillStyle = '#ffd86b';
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('燃', cx, cy);
        }
        if (cell.structure) {
          // 城防破損階段著色（Phase 3B-26）：完好按種類本色、受損琥珀、
          // 危殆紅、破損暗色並標「破」；HP 數字下方顯示階段字。
          const status = siegeStatusByKey.get(hexKey(cell.col, cell.row));
          const stage = status?.stage ?? 'intact';
          // 受擊震動（Phase 3B-26）：本格有打擊特效時城防左右微震，隨特效淡出。
          const hitHere = hitEffects.find(
            (e) => e.col === cell.col && e.row === cell.row && Date.now() - e.createdAt < HIT_EFFECT_MS
          );
          const hitAge = hitHere ? Date.now() - hitHere.createdAt : 0;
          const shakeX = hitHere
            ? Math.sin(hitAge / 28) * 3 * (1 - hitAge / HIT_EFFECT_MS)
            : 0;
          const scx = cx + shakeX;
          const scy = cy;
          const kindColor =
            cell.structure === 'gate'
              ? '#7a5230'
              : cell.structure === 'tower'
                ? '#4d4a55'
                : '#6b6f75';
          hexPath(ctx, scx, scy, HEX_SIZE - 1);
          ctx.fillStyle = stage === 'intact' ? kindColor : SIEGE_STAGE_COLORS[stage];
          ctx.fill();
          ctx.strokeStyle =
            stage === 'broken' ? '#6b5a4a' : stage === 'critical' ? '#ff6b5e' : '#1a140f';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#f7e7c4';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            cell.structure === 'gate' ? '門' : cell.structure === 'tower' ? '塔' : '牆',
            scx,
            scy - 5
          );
          ctx.font = '10px sans-serif';
          ctx.fillText(
            stage === 'broken'
              ? '破'
              : `${cell.structureHp ?? 0}（${SIEGE_STAGE_LABELS[stage]}）`,
            scx,
            scy + 9
          );
        }
        // 攻城目標高亮：選「築梯／衝車／砲擊」時，射程內城防結構金框提示。
        if (siegeTargets.has(hexKey(cell.col, cell.row))) {
          hexPath(ctx, cx, cy, HEX_SIZE - 1);
          ctx.fillStyle = 'rgba(255, 216, 107, 0.3)';
          ctx.fill();
          ctx.strokeStyle = '#ffd86b';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        // 可達格
        if (reachableKeys.has(hexKey(cell.col, cell.row))) {
          hexPath(ctx, cx, cy, HEX_SIZE - 1);
          ctx.fillStyle = 'rgba(120, 200, 120, 0.35)';
          ctx.fill();
        }
        // 火攻目標格提示（2 格內）
        if (actor && targetMode?.commandId === 'fire' && hexDistance(actor, cell) <= 2) {
          hexPath(ctx, cx, cy, HEX_SIZE - 1);
          ctx.fillStyle = 'rgba(230, 110, 30, 0.3)';
          ctx.fill();
        }
      }
    }

    // 部隊棋子（移動中的部隊先跳過，另以插值位置繪製，避免重影）
    const now = Date.now();
    for (const unit of Object.values(battle.units)) {
      if (unit.retreated || unit.hp <= 0) continue;
      if (
        moveAnim &&
        moveAnim.unitId === unit.id &&
        now - moveAnim.startedAt < MOVE_ANIM_MS
      ) {
        continue;
      }
      const { x, y } = hexToPixel(unit.col, unit.row, HEX_SIZE);
      drawUnitToken(ctx, unit, x + PAD, y + PAD);
    }

    // 移動動畫：棋子由舊格滑向新格（ease-out，約 0.32 秒）
    if (moveAnim) {
      const movingUnit = battle.units[moveAnim.unitId];
      const age = now - moveAnim.startedAt;
      if (movingUnit && !movingUnit.retreated && movingUnit.hp > 0 && age < MOVE_ANIM_MS) {
        const p = Math.min(1, age / MOVE_ANIM_MS);
        const eased = 1 - (1 - p) * (1 - p);
        const from = hexToPixel(moveAnim.fromCol, moveAnim.fromRow, HEX_SIZE);
        const to = hexToPixel(moveAnim.toCol, moveAnim.toRow, HEX_SIZE);
        drawUnitToken(
          ctx,
          movingUnit,
          from.x + (to.x - from.x) * eased + PAD,
          from.y + (to.y - from.y) * eased + PAD
        );
      }
    }

    // 打擊特效：目標格閃爍＋飄字（傷害數字／破門，約 0.9 秒淡出）
    for (const effect of hitEffects) {
      const age = now - effect.createdAt;
      if (age >= HIT_EFFECT_MS) continue;
      const p = age / HIT_EFFECT_MS;
      const { x, y } = hexToPixel(effect.col, effect.row, HEX_SIZE);
      const cx = x + PAD;
      const cy = y + PAD;
      hexPath(ctx, cx, cy, HEX_SIZE - 1);
      ctx.fillStyle =
        effect.kind === 'breach'
          ? `rgba(255, 216, 107, ${0.5 * (1 - p)})`
          : `rgba(224, 106, 90, ${0.45 * (1 - p)})`;
      ctx.fill();
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = effect.kind === 'breach' ? '#ffd86b' : '#ffd9c9';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(effect.text, cx, cy - p * 18);
      ctx.globalAlpha = 1;
    }
  }, [battle, reachableKeys, selectedUnitId, state.factions, targetMode, selectedUnit, moveAnim, hitEffects, siegeStatusByKey, siegeTargets, animTick]);

  useEffect(() => {
    drawBoard();
  }, [drawBoard]);

  /* ---------------- 動畫與音效輔助（Phase 3B-26） ---------------- */
  const startMoveAnim = (
    unitId: string,
    fromCol: number,
    fromRow: number,
    toCol: number,
    toRow: number
  ) => {
    const anim: MoveAnim = { unitId, fromCol, fromRow, toCol, toRow, startedAt: Date.now() };
    setMoveAnim(anim);
    window.setTimeout(() => {
      setMoveAnim((cur) => (cur === anim ? null : cur));
    }, MOVE_ANIM_MS + 50);
  };

  const addHitEffect = (col: number, row: number, text: string, kind: HitEffect['kind']) => {
    const id = `hit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const effect: HitEffect = { id, col, row, text, kind, createdAt: Date.now() };
    setHitEffects((prev) => [...prev.slice(-5), effect]);
    window.setTimeout(() => {
      setHitEffects((prev) => prev.filter((e) => e.id !== id));
    }, HIT_EFFECT_MS + 50);
  };

  /** 破門偵測：城門 HP 由 >0 變為 0 時播放破門音效並加「破門！」特效。 */
  const playBreachIfNeeded = (prev: TacticalBattle, next: TacticalBattle) => {
    if (prev.kind !== 'siege') return;
    const prevGate = getSiegeStructureStatus(prev).find((s) => s.kind === 'gate');
    const nextGate = getSiegeStructureStatus(next).find((s) => s.kind === 'gate');
    if (prevGate && nextGate && prevGate.hp > 0 && nextGate.hp <= 0) {
      playSfx('battle_breach', soundEnabled);
      addHitEffect(nextGate.col, nextGate.row, '破門！', 'breach');
    }
  };

  /** 有動畫進行時以 rAF 持續重繪棋盤（移動插值／飄字淡出／燃燒閃爍），無效果時停下。 */
  const hasActiveAnim =
    (moveAnim !== null && Date.now() - moveAnim.startedAt < MOVE_ANIM_MS) ||
    hitEffects.length > 0 ||
    battle.cells.flat().some((c) => c.burning);
  useEffect(() => {
    if (!hasActiveAnim) return;
    let raf = 0;
    const loop = () => {
      setAnimTick((t) => t + 1);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [hasActiveAnim]);

  /* ---------------- 戰鬥中即時俘虜通知（Phase 3B-24） ----------------
   * 俘虜池新增成員時在棋盤上方顯示明顯橫幅（誰被誰俘虜），不只留在戰報欄。
   * 俘虜方為被俘者所屬勢力的對手（戰場僅攻守兩方）：單挑被俘在特寫視窗
   * 已顯示勝者，橫幅以勢力層級補上「誰被誰俘虜」；戰鬥結束即清除，
   * 結果畫面的俘虜總覽接手。 */
  useEffect(() => {
    if (battleEnded) {
      setCaptureBanner(null);
      prevCaptiveIdsRef.current = battle.capturedCommanderIds;
      return;
    }
    const fresh = getNewCaptives(
      { ...battle, capturedCommanderIds: prevCaptiveIdsRef.current },
      battle
    );
    prevCaptiveIdsRef.current = battle.capturedCommanderIds;
    if (fresh.length === 0) return;
    const parts = fresh
      .map((u) => {
        const captorFactionId =
          u.factionId === battle.attackerFactionId
            ? battle.defenderFactionId
            : battle.attackerFactionId;
        const originName = state.factions[u.factionId]?.name ?? u.factionId;
        const captorName = state.factions[captorFactionId]?.name ?? captorFactionId;
        return `${u.generalName ?? u.name}（${originName}）被 ${captorName} 俘虜！`;
      })
      .join('、');
    setCaptureBanner({ text: parts, key: Date.now() });
    playSfx('battle_capture', soundEnabled);
  }, [battle, battleEnded, state.factions, soundEnabled]);

  /* ---------------- 戰鬥結束音效（Phase 3B-26）：勝敗各一聲，只響一次 ---------------- */
  const battleEndSfxPlayedRef = useRef(false);
  useEffect(() => {
    if (!battleEnded || battleEndSfxPlayedRef.current) return;
    battleEndSfxPlayedRef.current = true;
    playSfx(playerWon ? 'battle_victory' : 'battle_defeat', soundEnabled);
  }, [battleEnded, playerWon, soundEnabled]);

  /* ---------------- 戰鬥結束：寶物繳獲擲骰（一次） ----------------
   * 繳獲來源為俘虜池第一位（最早被俘）主將，每場戰鬥只擲一次。
   * 無俘虜／俘虜無寶物／擲骰未中時亦擲骰（rollTreasureLoot 回傳未繳獲），
   * 結果畫面一律顯示戰利品結果與未繳獲原因（Phase 3B-24）。 */
  useEffect(() => {
    if (battleEnded && loot === null) {
      const result = rollTreasureLoot(battle);
      setLoot({ looted: result.looted, treasureId: result.treasureId, roll: result.roll });
      setBattle(result.battle);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleEnded]);

  const clearSelection = () => {
    setSelectedUnitId(null);
    setTargetMode(null);
  };

  // Esc：取消目標選擇（單挑視窗開啟時先關單挑視窗）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (duelInfo) {
        setDuelInfo(null);
        return;
      }
      setTargetMode(null);
      setNotice(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [duelInfo]);

  const runCommand = (commandId: TacticalCommandId, target?: { unitId?: string; col?: number; row?: number }) => {
    if (!selectedUnit) return;
    const before = battle.units[selectedUnit.id];
    const defenderBefore = target?.unitId ? battle.units[target.unitId] : undefined;
    const result = executeTacticalCommand(battle, commandId, selectedUnit.id, target);
    if (!result.ok) {
      setNotice(result.error ?? '指令失敗');
      return;
    }
    setNotice(null);
    // 戰鬥音效（Phase 3B-26）：指令與音效一對一（見 sfxForBattleCommand）。
    playSfx(sfxForBattleCommand(commandId), soundEnabled);
    playBreachIfNeeded(battle, result.battle);
    // 打擊特效：目標格飄傷害數字（單挑另有特寫視窗，不另加飄字）。
    if (result.damage && result.damage > 0 && commandId !== 'duel') {
      if (target?.unitId) {
        const targetUnit = result.battle.units[target.unitId];
        if (targetUnit) {
          addHitEffect(targetUnit.col, targetUnit.row, `-${result.damage}`, 'damage');
        }
      } else if (target?.col !== undefined && target?.row !== undefined) {
        addHitEffect(
          target.col,
          target.row,
          `-${result.damage}`,
          commandId === 'fire' ? 'fire' : 'damage'
        );
      }
    }
    if (commandId === 'duel' && defenderBefore) {
      if (result.duel) {
        setDuelInfo(buildDuelInfo(before, defenderBefore, result.battle, result.duel));
      } else {
        // 備援：舊版士氣推斷（引擎現已回傳 duel，不應走到此處）
        const afterAttacker = result.battle.units[selectedUnit.id];
        const afterDefender = result.battle.units[target!.unitId!];
        const baseInfo = {
          attackerName: before.generalName ?? before.name,
          defenderName: defenderBefore.generalName ?? defenderBefore.name,
          attackerCombat: before.combat,
          defenderCombat: defenderBefore.combat,
        };
        const attackerWon =
          afterAttacker.morale > before.morale || afterDefender.morale < defenderBefore.morale;
        const winner = attackerWon ? afterAttacker : afterDefender;
        const loser = attackerWon ? afterDefender : afterAttacker;
        const loserBefore = attackerWon ? defenderBefore : before;
        setDuelInfo({
          ...baseInfo,
          winnerName: winner.generalName ?? winner.name,
          loserName: loser.generalName ?? loser.name,
          wound: Math.max(0, loserBefore.hp - loser.hp),
          tied: false,
          capturedName: null,
        });
      }
    }
    setBattle(result.battle);
    setTargetMode(null);
    if (commandId === 'retreat') setSelectedUnitId(null);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (battleEnded || !isPlayerTurn) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const scaleX = BOARD_W / rect.width;
    const scaleY = BOARD_H / rect.height;
    const px = (e.clientX - rect.left) * scaleX - PAD;
    const py = (e.clientY - rect.top) * scaleY - PAD;
    const { col, row } = pixelToHex(px, py, HEX_SIZE);
    if (col < 0 || col >= battle.cols || row < 0 || row >= battle.rows) return;
    const cell: TacticalCell | null = battle.cells[row]?.[col] ?? null;
    const clickedUnit = Object.values(battle.units).find(
      (u) => !u.retreated && u.hp > 0 && u.col === col && u.row === row
    );

    // 目標選擇模式
    if (targetMode && selectedUnit) {
      const cmd = targetMode.commandId;
      if (cmd === 'fire') {
        if (hexDistance(selectedUnit, { col, row }) <= 2) {
          runCommand('fire', { col, row });
        } else {
          setNotice('火攻射程為 2 格');
        }
        return;
      }
      if (cmd === 'siege') {
        if (cell?.structure && (cell.structureHp ?? 0) > 0) {
          runCommand('siege', { col, row });
        } else {
          setNotice('請點選城防結構（城牆／城門／箭塔）');
        }
        return;
      }
      if (clickedUnit && clickedUnit.factionId !== selectedUnit.factionId) {
        runCommand(cmd, { unitId: clickedUnit.id });
        return;
      }
      setNotice('請點選有效的目標');
      return;
    }

    // 點選己方回合部隊 → 選取
    if (clickedUnit && clickedUnit.factionId === battle.turnFactionId) {
      setSelectedUnitId(clickedUnit.id);
      setInspectedUnitId(clickedUnit.id);
      setNotice(null);
      return;
    }
    // 點選敵軍 → 只檢視
    if (clickedUnit) {
      setInspectedUnitId(clickedUnit.id);
      return;
    }
    // 點選可達格 → 移動已選部隊（棋子滑向新格＋移動音效）
    if (selectedUnit && reachableKeys.has(hexKey(col, row))) {
      const result = executeTacticalMove(battle, selectedUnit.id, col, row);
      if (!result.ok) {
        setNotice(result.error ?? '無法移動');
      } else {
        setNotice(null);
        startMoveAnim(selectedUnit.id, selectedUnit.col, selectedUnit.row, col, row);
        playSfx('battle_move', soundEnabled);
        setBattle(result.battle);
      }
      return;
    }
    // 其他格 → 取消選取
    clearSelection();
    setInspectedUnitId(null);
  };

  const handleEndRound = () => {
    const next = executeEndTacticalRound(battle);
    playSfx('turn', soundEnabled);
    setBattle(next);
    clearSelection();
    setInspectedUnitId(null);
    setNotice(null);
  };

  /* ---------------- 敵方回合：AI 逐步自動執行 ----------------
   * 每步約 0.5 秒，玩家看得到 AI 在做什麼；單挑特寫開啟時暫停，
   * 等玩家按「繼續戰鬥」才繼續。回合回到玩家時清空已行動記錄。 */
  useEffect(() => {
    if (isPlayerTurn) {
      aiActedRef.current = [];
      setAiActionBanner(null);
    }
  }, [isPlayerTurn]);

  useEffect(() => {
    if (battleEnded || isPlayerTurn || duelInfo) return;
    aiTimerRef.current = window.setTimeout(() => {
      const before = battleRef.current;
      const step = planAiStep(before, before.turnFactionId, aiActedRef.current);
      aiActedRef.current = step.actedIds;
      setAiActionBanner(step.action.description);
      if (step.duel && step.action.actorId && step.action.targetUnitId) {
        const actorBefore = before.units[step.action.actorId];
        const defenderBefore = before.units[step.action.targetUnitId];
        if (actorBefore && defenderBefore) {
          setDuelInfo(buildDuelInfo(actorBefore, defenderBefore, step.battle, step.duel));
        }
      }
      // AI 步驟的動畫與音效（Phase 3B-26）：與玩家指令同一套呈現。
      if (
        step.action.type === 'move' &&
        step.action.actorId &&
        step.action.col !== undefined &&
        step.action.row !== undefined
      ) {
        const actorBefore = before.units[step.action.actorId];
        if (actorBefore) {
          startMoveAnim(
            step.action.actorId,
            actorBefore.col,
            actorBefore.row,
            step.action.col,
            step.action.row
          );
        }
        playSfx('battle_move', soundEnabled);
      } else if (step.action.type === 'command' && step.action.commandId) {
        playSfx(sfxForBattleCommand(step.action.commandId), soundEnabled);
        playBreachIfNeeded(before, step.battle);
        if (step.action.targetUnitId && step.action.commandId !== 'duel') {
          const targetBefore = before.units[step.action.targetUnitId];
          const targetAfter = step.battle.units[step.action.targetUnitId];
          if (targetBefore && targetAfter && targetAfter.hp < targetBefore.hp) {
            addHitEffect(
              targetAfter.col,
              targetAfter.row,
              `-${targetBefore.hp - targetAfter.hp}`,
              'damage'
            );
          }
        } else if (
          step.action.commandId === 'fire' &&
          step.action.col !== undefined &&
          step.action.row !== undefined
        ) {
          addHitEffect(step.action.col, step.action.row, '火攻', 'fire');
        }
      } else if (step.action.type === 'endRound') {
        playSfx('turn', soundEnabled);
      }
      setBattle(step.battle);
      if (step.turnDone) {
        aiActedRef.current = [];
      } else {
        setAiStepTick((t) => t + 1);
      }
    }, 500);
    return () => {
      if (aiTimerRef.current !== null) window.clearTimeout(aiTimerRef.current);
    };
  }, [battle, battleEnded, isPlayerTurn, duelInfo, soundEnabled, aiStepTick]);

  const handleConcede = () => {
    if (!confirmConcede) {
      setConfirmConcede(true);
      return;
    }
    let next = battle;
    for (const u of Object.values(next.units)) {
      if (u.factionId === battle.attackerFactionId && !u.retreated && u.hp > 0) {
        next = retreatUnit(next, u.id).battle;
      }
    }
    setBattle(next);
    clearSelection();
    setConfirmConcede(false);
  };

  const handleCaptiveChoice = (unitId: string, choice: CaptiveChoice) => {
    const resolved = resolveCapturedCommander(battle, unitId, choice);
    if (!resolved.ok) {
      setNotice(resolved.error ?? '俘虜處置失敗');
      return;
    }
    setCaptiveChoices((prev) => ({ ...prev, [unitId]: choice }));
    setCaptiveNotes((prev) => ({ ...prev, [unitId]: resolved.note ?? null }));
    setBattle(resolved.battle);
  };

  const handleFinish = () => {
    onFinish({
      battle,
      captiveChoices,
      lootedTreasureId: loot?.looted ? loot.treasureId : null,
    });
  };

  /** 敗方俘虜清單（按被俘順序）；勝方主將中途被俘、戰後救回者不在此列。 */
  const capturedUnits: TacticalUnit[] =
    battle.winnerFactionId
      ? battle.capturedCommanderIds
          .map((id) => battle.units[id])
          .filter(
            (u): u is TacticalUnit =>
              Boolean(u) && u.factionId !== battle.winnerFactionId
          )
      : [];
  /** 全部敗方俘虜是否皆已選好處置（未選完前不可返回大地圖）。 */
  const allCaptivesResolved =
    capturedUnits.length === 0 ||
    capturedUnits.every((u) => captiveChoices[u.id] !== undefined);
  /** 戰利品呈現與戰後摘要（Phase 3B-24）：與回寫結果一致（歸屬、贖金總額）。 */
  const lootDisplay = useMemo(
    () => (battleEnded ? getLootDisplay(state, battle, loot) : null),
    [state, battle, loot, battleEnded]
  );
  const battleSummary: BattleSummary | null = useMemo(
    () =>
      battleEnded ? buildBattleSummary(state, battle, captiveChoices, loot) : null,
    [state, battle, captiveChoices, loot, battleEnded]
  );
  /** 完整戰報（Phase 3B-26）：與編年史寫入同一份文字（buildFullBattleReport）。
   * 攻城勝利時攻陷都市即目標都市（引擎規則：攻城戰攻方勝 → 都市改屬攻方）。 */
  const fullReport: BattleReport | null = useMemo(
    () =>
      battleEnded
        ? buildFullBattleReport(state, battle, captiveChoices, loot, {
            capturedCityName:
              battle.kind === 'siege' && battle.phase === 'attacker_won'
                ? siegeCityName
                : null,
            siegeCityName,
          })
        : null,
    [state, battle, captiveChoices, loot, battleEnded, siegeCityName]
  );
  const logTail = battle.log.slice(-12).reverse();

  return (
    <div className="modal-backdrop" style={{ zIndex: 60 }}>
      <div className="modal-card modal-xl" style={{ maxHeight: '94vh' }}>
        <div className="modal-header">
          <h2>
            <Swords size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            戰術戰場（
            {battle.kind === 'siege'
              ? `攻城戰${siegeCityName ? `：進攻「${siegeCityName}」` : ''}`
              : '野戰'}
            ）
          </h2>
          <span style={{ fontSize: 12, color: '#d8c298' }}>
            第 {battle.round} / {battle.maxRounds} 回合 ·{' '}
            {battleEnded
              ? battle.winnerFactionId
                ? `${state.factions[battle.winnerFactionId]?.name ?? ''}獲勝`
                : '戰鬥結束'
              : isPlayerTurn
                ? `我方回合（${turnFactionName}）`
                : `敵方回合（AI 行動中：${turnFactionName}）`}
          </span>
        </div>

        <div className="modal-body" style={{ overflow: 'auto' }}>
          {!battleEnded && !isPlayerTurn && (
            <div
              style={{
                padding: '6px 10px',
                marginBottom: 8,
                borderRadius: 6,
                background: 'rgba(217, 167, 78, 0.12)',
                border: '1px solid rgba(217, 167, 78, 0.4)',
                fontSize: 12,
                color: '#f7e7c4',
              }}
            >
              敵方回合（AI 行動中）：{turnFactionName}
              的部隊由 AI 操作，每步約 0.5 秒；單挑時會彈出特寫視窗，
              請按「繼續戰鬥」讓 AI 繼續行動。
            </div>
          )}

          {captureBanner && !battleEnded && (
            <div
              style={{
                padding: '8px 10px',
                marginBottom: 8,
                borderRadius: 6,
                background: 'rgba(224, 106, 90, 0.18)',
                border: '1px solid rgba(224, 106, 90, 0.65)',
                fontSize: 13,
                fontWeight: 700,
                color: '#ffd9c9',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <span>⚑ {captureBanner.text}</span>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => setCaptureBanner(null)}
              >
                ×
              </button>
            </div>
          )}

          {/* 伏擊橫幅（Phase 3B-27，TR-11 孫子兵法）：開戰即顯示，整場保留 */}
          {battle.ambushFactionId && !battleEnded && (
            <div
              style={{
                padding: '8px 10px',
                marginBottom: 8,
                borderRadius: 6,
                background: 'rgba(255, 210, 122, 0.10)',
                border: '1px solid rgba(255, 210, 122, 0.6)',
                fontSize: 13,
                fontWeight: 700,
                color: '#ffd27a',
              }}
            >
              ⚑ 伏擊！{state.factions[battle.ambushFactionId]?.name ?? ''}設有埋伏（孫子兵法）：伏兵方先手、首回合 AP
              +2，敵軍士氣 −10。
            </div>
          )}

          {/* 城防總覽（Phase 3B-26，攻城戰）：城門／箭塔／城牆殘餘與破損階段 */}
          {battle.kind === 'siege' && (
            <div
              style={{
                padding: '8px 10px',
                marginBottom: 8,
                borderRadius: 6,
                background: 'rgba(20, 14, 8, 0.4)',
                border: '1px solid rgba(217, 167, 78, 0.35)',
                fontSize: 12,
                color: '#d8c298',
                lineHeight: 1.8,
              }}
            >
              <div style={{ fontWeight: 700, color: '#ffd86b' }}>
                城防總覽{siegeCityName ? `——「${siegeCityName}」` : ''}
                {siegeGate?.stage === 'broken' ? '（城門已破！）' : ''}
              </div>
              {siegeGate && (
                <div>
                  城門：
                  <span
                    style={{
                      display: 'inline-block',
                      width: 120,
                      height: 8,
                      borderRadius: 4,
                      background: 'rgba(0,0,0,0.6)',
                      verticalAlign: 'middle',
                      margin: '0 6px',
                    }}
                  >
                    <span
                      style={{
                        display: 'block',
                        height: '100%',
                        borderRadius: 4,
                        width: `${Math.max(0, (siegeGate.hp / Math.max(1, siegeGate.maxHp)) * 100)}%`,
                        background:
                          siegeGate.stage === 'intact'
                            ? '#7ddb8a'
                            : siegeGate.stage === 'damaged'
                              ? '#e8c85a'
                              : siegeGate.stage === 'critical'
                                ? '#e06a5a'
                                : '#5a4a42',
                      }}
                    />
                  </span>
                  {siegeGate.hp}／{siegeGate.maxHp}（{SIEGE_STAGE_LABELS[siegeGate.stage]}）
                  {siegeGate.stage === 'broken' ? '——破門即攻方獲勝' : ''}
                </div>
              )}
              <div>
                箭塔：
                {siegeTowers.length > 0
                  ? siegeTowers
                      .map(
                        (t) =>
                          `${t.hp}／${t.maxHp}（${SIEGE_STAGE_LABELS[t.stage]}）`
                      )
                      .join('、')
                  : '—'}
                {'　'}城牆合計：{siegeWallHp}／{siegeWallMax}
              </div>
              <div style={{ color: '#bba98b', fontSize: 11 }}>
                破損階段：完好（＞2/3）→受損（＞1/3）→危殆（＞0）→破損（0）；攻城兵種對城防傷害
                ×1.5，具「攻城」特技再 ×1.3。
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div>
              <canvas
                ref={canvasRef}
                width={BOARD_W * (window.devicePixelRatio || 1)}
                height={BOARD_H * (window.devicePixelRatio || 1)}
                style={{ width: BOARD_W, height: BOARD_H, maxWidth: '100%', cursor: 'pointer', borderRadius: 8, background: '#241c12' }}
                onClick={handleCanvasClick}
              />
              <div style={{ fontSize: 11, color: '#bba98b', marginTop: 4 }}>
                點選己方部隊選取（綠格為可移動範圍），點綠格移動；點指令後再點目標。
                {targetMode && selectedUnit && (
                  <span style={{ color: '#ffd86b' }}>
                    {' '}
                    正在選擇目標：{COMMAND_HINTS[targetMode.commandId] ?? ''}（按 Esc 取消）
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11, color: '#bba98b' }}>
                地形：平原／草原 1 AP，森林／沙漠／丘陵／渡河 2 AP；城防結構不可通行。
                ★ 為主將（被擊敗即被俘）。
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 260 }}>
              {selectedUnit && !battleEnded ? (
                <>
                  <div className="panel-card" style={{ marginBottom: 8 }}>
                    <div className="panel-card-title">{selectedUnit.name}</div>
                    <div style={{ fontSize: 12, color: '#d8c298', lineHeight: 1.7 }}>
                      <div>
                        {UNIT_COSTS[selectedUnit.type]?.label} ·{' '}
                        {state.factions[selectedUnit.factionId]?.name} · HP {selectedUnit.hp}/
                        {selectedUnit.maxHp} · 士氣 {selectedUnit.morale} · AP {selectedUnit.ap}/
                        {selectedUnit.maxAp} · 射程 {selectedUnit.range}
                      </div>
                      <div>
                        攻城 {UNIT_COSTS[selectedUnit.type]?.siege ?? 0}
                        {unitCategory(selectedUnit.type) === 'siege'
                          ? ' · 攻城兵種：對城防傷害 ×1.5'
                          : ''}
                        {selectedUnit.actedThisTurn ? (
                          <span style={{ color: '#7ddb8a', fontWeight: 700 }}> · 已行動</span>
                        ) : (
                          <span style={{ color: '#ffd86b' }}> · 可行動（移動或攻擊 1 次）</span>
                        )}
                      </div>
                      <div>
                        帶隊武將：
                        {selectedUnit.generalName ?? '無'}
                        {selectedUnit.isCommander ? ' · 主將' : ''}
                      </div>
                      <div>
                        特技：
                        {selectedUnit.traits.length > 0
                          ? selectedUnit.traits.join('、')
                          : '無'}
                      </div>
                      <div>
                        寶物：
                        {selectedUnit.treasureIds.length > 0
                          ? selectedUnit.treasureIds
                              .map((id) => state.treasures[id]?.name ?? id)
                              .join('、')
                          : '無'}
                      </div>
                      {selectedUnitBonuses.length > 0 && (
                        <div style={{ color: '#ffd86b' }}>
                          戰場加成：{selectedUnitBonuses.join('；')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {commands.map((cmd) => (
                      <button
                        key={cmd.id}
                        type="button"
                        className="btn btn-sm"
                        disabled={!cmd.available}
                        title={cmd.available ? '' : cmd.reason}
                        style={{
                          borderColor:
                            targetMode?.commandId === cmd.id ? '#ffd86b' : undefined,
                        }}
                        onClick={() => {
                          if (!cmd.available) return;
                          if (cmd.targetKind === 'self' || cmd.targetKind === 'none') {
                            runCommand(cmd.id);
                          } else {
                            setTargetMode({ commandId: cmd.id });
                            setNotice(COMMAND_HINTS[cmd.id] ?? '請點選目標');
                          }
                        }}
                      >
                        {cmd.label}（AP {cmd.apCost}）
                        {cmd.description ? (
                          <span
                            style={{
                              display: 'block',
                              fontSize: 10,
                              color: '#bba98b',
                              whiteSpace: 'normal',
                              textAlign: 'left',
                            }}
                          >
                            {cmd.description}
                          </span>
                        ) : null}
                        {!cmd.available && cmd.reason ? (
                          <span style={{ display: 'block', fontSize: 10, color: '#f5a599' }}>
                            {cmd.reason}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                  {targetMode && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ width: '100%', marginTop: 6 }}
                      onClick={() => {
                        setTargetMode(null);
                        setNotice(null);
                      }}
                    >
                      取消選擇目標（Esc）
                    </button>
                  )}
                </>
              ) : inspectedUnit && !battleEnded ? (
                <div className="panel-card">
                  <div className="panel-card-title">{inspectedUnit.name}</div>
                  <div style={{ fontSize: 12, color: '#d8c298', lineHeight: 1.7 }}>
                    <div>
                      {UNIT_COSTS[inspectedUnit.type]?.label} ·{' '}
                      {state.factions[inspectedUnit.factionId]?.name} · HP {inspectedUnit.hp}/
                      {inspectedUnit.maxHp} · 士氣 {inspectedUnit.morale} · AP{' '}
                      {inspectedUnit.ap}/{inspectedUnit.maxAp}
                    </div>
                    <div>
                      帶隊武將：{inspectedUnit.generalName ?? '無'}
                      {inspectedUnit.isCommander ? ' · 主將' : ''}
                    </div>
                    <div>
                      特技：
                      {inspectedUnit.traits.length > 0
                        ? inspectedUnit.traits.join('、')
                        : '無'}
                    </div>
                    <div>
                      寶物：
                      {inspectedUnit.treasureIds.length > 0
                        ? inspectedUnit.treasureIds
                            .map((id) => state.treasures[id]?.name ?? id)
                            .join('、')
                        : '無'}
                    </div>
                    {inspectedUnitBonuses.length > 0 && (
                      <div style={{ color: '#ffd86b' }}>
                        戰場加成：{inspectedUnitBonuses.join('；')}
                      </div>
                    )}
                  </div>
                </div>
              ) : !battleEnded ? (
                <div style={{ fontSize: 12, color: '#bba98b' }}>
                  {isPlayerTurn
                    ? allPlayerUnitsActed
                      ? '本回合所有部隊均已行動，請點「結束回合」。'
                      : '點選一支我方部隊，查看指令（每回合僅能移動或攻擊一次）。'
                    : aiActionBanner
                      ? `敵方 AI：${aiActionBanner}`
                      : '敵方回合由 AI 操作中，請稍候。'}
                </div>
              ) : null}

              {!battleEnded && !isPlayerTurn && selectedUnit && aiActionBanner && (
                <div
                  style={{
                    fontSize: 11.5,
                    color: '#ffd27a',
                    marginTop: 6,
                    padding: '4px 8px',
                    borderRadius: 4,
                    border: '1px solid rgba(255, 210, 122, 0.45)',
                    background: 'rgba(255, 210, 122, 0.08)',
                  }}
                >
                  敵方 AI：{aiActionBanner}
                </div>
              )}

              {notice && (
                <div style={{ fontSize: 12, color: '#f5a599', marginTop: 8 }}>{notice}</div>
              )}

              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#ffd86b', marginBottom: 4 }}>
                  戰報
                </div>
                <div
                  style={{
                    maxHeight: 180,
                    overflow: 'auto',
                    fontSize: 12,
                    color: '#d8c298',
                    lineHeight: 1.6,
                  }}
                >
                  {logTail.length === 0 && <div>戰鬥開始。</div>}
                  {logTail.map((line, i) => (
                    <div key={`${battle.log.length - i}-${line}`}>{line}</div>
                  ))}
                </div>
              </div>

              {!battleEnded && (
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{
                      flex: 1,
                      boxShadow:
                        isPlayerTurn && allPlayerUnitsActed
                          ? '0 0 12px rgba(255, 216, 107, 0.7)'
                          : undefined,
                      borderColor:
                        isPlayerTurn && allPlayerUnitsActed ? '#ffd86b' : undefined,
                    }}
                    disabled={!isPlayerTurn}
                    onClick={handleEndRound}
                  >
                    {isPlayerTurn && allPlayerUnitsActed ? '結束回合（全部已行動）' : '結束回合'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!isPlayerTurn}
                    style={{
                      borderColor: confirmConcede ? '#e48f82' : undefined,
                      color: confirmConcede ? '#f5a599' : undefined,
                    }}
                    onClick={handleConcede}
                  >
                    {confirmConcede ? '確認放棄此戰？' : '放棄此戰'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {battleEnded && (
            <div
              style={{
                marginTop: 12,
                padding: 12,
                borderRadius: 8,
                background: 'rgba(217, 167, 78, 0.08)',
                border: '1px solid rgba(217, 167, 78, 0.35)',
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 700, color: '#ffd86b', marginBottom: 6 }}>
                {battle.winnerFactionId
                  ? `${state.factions[battle.winnerFactionId]?.name ?? ''}獲勝`
                  : '戰鬥結束'}
                {battle.round > battle.maxRounds ? '（守方堅守至回合上限）' : ''}
              </div>

              {/* 攻城結算橫幅（Phase 3B-26）：攻陷／守城成功與城門狀態 */}
              {battle.kind === 'siege' && (
                <div
                  style={{
                    padding: '8px 10px',
                    marginBottom: 8,
                    borderRadius: 6,
                    background:
                      battle.phase === 'attacker_won'
                        ? 'rgba(255, 216, 107, 0.14)'
                        : 'rgba(125, 219, 138, 0.1)',
                    border:
                      battle.phase === 'attacker_won'
                        ? '1px solid rgba(255, 216, 107, 0.55)'
                        : '1px solid rgba(125, 219, 138, 0.45)',
                    fontSize: 13,
                    fontWeight: 700,
                    color: battle.phase === 'attacker_won' ? '#ffd86b' : '#bfe9c3',
                    lineHeight: 1.7,
                  }}
                >
                  {battle.phase === 'attacker_won' ? (
                    <>
                      🏰 攻陷「{siegeCityName ?? '該城'}」！都市改屬
                      {state.factions[battle.winnerFactionId ?? '']?.name ?? ''}
                      {siegeGate?.stage === 'broken'
                        ? '（城門已破）'
                        : siegeGate
                          ? `（城門殘 ${siegeGate.hp}／${siegeGate.maxHp}，守軍主將被擊敗）`
                          : ''}
                    </>
                  ) : (
                    <>
                      🛡 守城成功：「{siegeCityName ?? '該城'}」未被攻陷
                      {siegeGate
                        ? `（城門殘 ${siegeGate.hp}／${siegeGate.maxHp}，${SIEGE_STAGE_LABELS[siegeGate.stage]}）`
                        : ''}
                      {battle.round > battle.maxRounds ? '，守方堅守至回合上限' : ''}
                    </>
                  )}
                </div>
              )}
              <div style={{ fontSize: 12, color: '#d8c298', lineHeight: 1.8 }}>
                {Object.values(battle.units).map((u) => (
                  <div key={u.id}>
                    {u.name}（{state.factions[u.factionId]?.name}）：{' '}
                    {u.hp <= 0 && !u.retreated
                      ? '陣亡'
                      : u.retreated
                        ? `撤退（殘兵 ${u.hp}）`
                        : `存活（殘兵 ${u.hp}）`}
                  </div>
                ))}
              </div>

              {capturedUnits.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#ffd86b' }}>
                    俘獲敵方主將（{capturedUnits.length} 位）：
                    {capturedUnits
                      .map((u) => u.generalName ?? u.name)
                      .join('、')}
                  </div>
                  {playerWon ? (
                    capturedUnits.map((u) => {
                      const name = u.generalName ?? u.name;
                      const chosen = captiveChoices[u.id];
                      const profile = getCaptiveProfile(state, u);
                      return (
                        <div
                          key={u.id}
                          style={{
                            marginTop: 8,
                            padding: 8,
                            borderRadius: 6,
                            background: 'rgba(20, 14, 8, 0.35)',
                            border: '1px solid rgba(217, 167, 78, 0.25)',
                          }}
                        >
                          <div style={{ fontSize: 12, color: '#f7e7c4' }}>
                            {name}（{state.factions[u.factionId]?.name ?? u.factionId}）
                            {chosen && (
                              <span style={{ color: '#8ef0b8', marginLeft: 6 }}>
                                {captiveNotes[u.id] ?? '已處置'}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: '#d8c298', lineHeight: 1.7 }}>
                            <div>
                              統 {profile.leadership ?? '—'} · 武 {profile.combat ?? '—'} ·
                              智 {profile.intellect ?? '—'} · 政 {profile.politics ?? '—'}
                            </div>
                            <div>特技：{profile.traits.length > 0 ? profile.traits.join('、') : '無'}</div>
                            <div>
                              身上寶物：
                              {profile.treasureNames.length > 0
                                ? profile.treasureNames.join('、')
                                : '無'}
                            </div>
                          </div>
                          {!chosen && (
                            <div
                              style={{
                                display: 'flex',
                                gap: 6,
                                marginTop: 6,
                                flexWrap: 'wrap',
                              }}
                            >
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => handleCaptiveChoice(u.id, 'recruit')}
                              >
                                登庸（忠誠 70）
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => handleCaptiveChoice(u.id, 'ransom')}
                              >
                                贖金（金 300）
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => handleCaptiveChoice(u.id, 'release')}
                              >
                                釋放
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => handleCaptiveChoice(u.id, 'execute')}
                              >
                                處決
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ fontSize: 12, color: '#bba98b', marginTop: 4 }}>
                      勝方非玩家，俘虜由敵方處置（本次自動釋放）。
                    </div>
                  )}
                </div>
              )}

              {/* 戰利品呈現（Phase 3B-24）：有無繳獲一律顯示，歸屬與回寫一致 */}
              {lootDisplay && (
                <div style={{ marginTop: 10, fontSize: 12, color: '#d8c298', lineHeight: 1.7 }}>
                  {lootDisplay.status === 'looted' ? (
                    <div>
                      <span style={{ color: '#ffd86b', fontWeight: 700 }}>戰利品：</span>
                      繳獲寶物「{lootDisplay.treasureName}」
                      {lootDisplay.treasureGrade ? `（${lootDisplay.treasureGrade}級）` : ''}
                      {lootDisplay.treasureEffect ? `：${lootDisplay.treasureEffect}` : ''}
                      {lootDisplay.recipientName ? (
                        <span>
                          {' → '}
                          歸屬：
                          {lootDisplay.recipientKind === 'city' ? '勝方都市 ' : ''}
                          {lootDisplay.recipientName}
                        </span>
                      ) : null}
                    </div>
                  ) : lootDisplay.status === 'none' ? (
                    <div>戰利品：未繳獲戰利品（{lootDisplay.reason}）</div>
                  ) : (
                    <div>戰利品：結算中…</div>
                  )}
                </div>
              )}

              {/* 戰後摘要（Phase 3B-24）：勝負、陣亡／撤退／存活、俘虜與處置、贖金總額 */}
              {battleSummary && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 8,
                    borderRadius: 6,
                    background: 'rgba(20, 14, 8, 0.35)',
                    border: '1px solid rgba(217, 167, 78, 0.25)',
                    fontSize: 12,
                    color: '#d8c298',
                    lineHeight: 1.8,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#ffd86b' }}>
                    戰後摘要
                  </div>
                  <div>
                    勝方：{battleSummary.winnerName} · 第 {battleSummary.rounds} /{' '}
                    {battle.maxRounds} 回合
                  </div>
                  <div>
                    陣亡：
                    {battleSummary.killedNames.length > 0
                      ? battleSummary.killedNames.join('、')
                      : '無'}
                  </div>
                  <div>
                    撤退：
                    {battleSummary.retreatedNames.length > 0
                      ? battleSummary.retreatedNames.join('、')
                      : '無'}
                  </div>
                  <div>
                    存活：{battleSummary.survivorNames.length} 支
                    {battleSummary.survivorNames.length > 0
                      ? `（${battleSummary.survivorNames.map((s) => `${s.name} ${s.hp}`).join('、')}）`
                      : ''}
                  </div>
                  <div>
                    俘虜：{battleSummary.captiveCount} 位
                    {battleSummary.captiveCount > 0
                      ? `（${battleSummary.captiveNames.join('、')}）`
                      : ''}
                  </div>
                  <div>
                    俘虜處置：
                    {capturedUnits.length === 0
                      ? '無俘虜'
                      : playerWon
                        ? capturedUnits
                            .map(
                              (u) =>
                                `${u.generalName ?? u.name}：${captiveNotes[u.id] ?? '尚未選擇'}`
                            )
                            .join('、')
                        : '由勝方處置（本次自動釋放）'}
                  </div>
                  <div>贖金總額：金 {battleSummary.ransomGold}</div>
                </div>
              )}

              {/* 完整戰報（Phase 3B-26）：與寫入編年史同一份文字 */}
              {fullReport && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 8,
                    borderRadius: 6,
                    background: 'rgba(20, 14, 8, 0.35)',
                    border: '1px solid rgba(217, 167, 78, 0.25)',
                    fontSize: 12,
                    color: '#d8c298',
                    lineHeight: 1.8,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#ffd86b' }}>
                    完整戰報（已寫入編年史）
                  </div>
                  {fullReport.lines.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 12 }}
                disabled={Boolean(capturedUnits.length > 0 && playerWon && !allCaptivesResolved)}
                onClick={handleFinish}
              >
                返回大地圖
              </button>
              {capturedUnits.length > 0 && playerWon && !allCaptivesResolved && (
                <div style={{ fontSize: 11, color: '#f5a599', marginTop: 4 }}>
                  請先選擇每一位俘虜的處置。
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {duelInfo && (
        <div className="modal-backdrop" style={{ zIndex: 70 }}>
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2>武將單挑</h2>
            </div>
            <div className="modal-body" style={{ textAlign: 'center' }}>
              {!duelRevealed ? (
                <>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 8,
                    }}
                  >
                    <div
                      className="duel-token-left"
                      style={{ fontSize: 15, fontWeight: 700, color: '#f7e7c4' }}
                    >
                      {duelInfo.attackerName}
                      <div style={{ fontSize: 12, color: '#bba98b' }}>
                        武 {duelInfo.attackerCombat}
                      </div>
                    </div>
                    <div style={{ fontSize: 22 }}>⚔</div>
                    <div
                      className="duel-token-right"
                      style={{ fontSize: 15, fontWeight: 700, color: '#f7e7c4' }}
                    >
                      {duelInfo.defenderName}
                      <div style={{ fontSize: 12, color: '#bba98b' }}>
                        武 {duelInfo.defenderCombat}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: '#ffd86b', marginTop: 12 }}>
                    對決中……
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#f7e7c4' }}>
                    {duelInfo.attackerName}（武 {duelInfo.attackerCombat}） vs{' '}
                    {duelInfo.defenderName}（武 {duelInfo.defenderCombat}）
                  </div>
                  {duelInfo.tied ? (
                    <>
                      <div style={{ fontSize: 14, color: '#ffd86b', marginTop: 10 }}>
                        平手！雙方各自退回
                      </div>
                      <div style={{ fontSize: 12, color: '#d8c298', marginTop: 6, lineHeight: 1.7 }}>
                        士氣不變、無人受傷
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, color: '#ffd86b', marginTop: 10 }}>
                        {duelInfo.winnerName} 獲勝！
                      </div>
                      <div style={{ fontSize: 12, color: '#d8c298', marginTop: 6, lineHeight: 1.7 }}>
                        勝方士氣 +25，敗方 {duelInfo.loserName} 士氣 -25
                        {duelInfo.wound > 0 ? `、受傷 ${duelInfo.wound}` : ''}
                        {duelInfo.capturedName ? (
                          <div style={{ color: '#ff9d6b', marginTop: 4 }}>
                            {duelInfo.capturedName} 被俘！戰後依俘虜處置。
                          </div>
                        ) : null}
                      </div>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: 12 }}
                    onClick={() => setDuelInfo(null)}
                  >
                    繼續戰鬥
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
