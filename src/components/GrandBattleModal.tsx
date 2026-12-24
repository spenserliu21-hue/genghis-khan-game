import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  attackGrandStructure,
  attackGrandUnit,
  calculateGrandDamage,
  COMPASS_DIRS,
  COMPASS_LABELS,
  endGrandSideTurn,
  executeFatedDuel,
  executeGrandTactic,
  getGrandAttackableTargets,
  getGrandEffectiveAp,
  getGrandReachableHexes,
  getMoraleTier,
  GRAND_COLS,
  GRAND_MAX_ACTIVE_PER_SIDE,
  GRAND_MODE_LABELS,
  GRAND_ROWS,
  GRAND_TACTICS,
  isNavalMode,
  MORALE_TIER_LABELS,
  moveGrandUnit,
  runGrandAiTurn,
  type CompassDir,
  type GrandBattleState,
  type GrandCell,
  type GrandTacticId,
  type GrandTerrain,
  type GrandUnit,
} from '../engine/grandBattle';
import type { GameState } from '../types/game';
import { ACQUIRED_TRAIT_META } from '../engine/warProgression';
import { hexDistance, hexKey } from '../utils/hex';
import { playSfx } from '../utils/sound';
import { getUnitIconId, UNIT_ICON_ART } from '../utils/unitArt';

export interface GrandBattleModalProps {
  gameState: GameState;
  initialBattle: GrandBattleState;
  onFinish: (finishedBattle: GrandBattleState) => void;
  soundEnabled?: boolean;
}

/* ---------------- 2.5D 等角六角格投影常數 ---------------- */
const HEX_RX = 25;
const HEX_RY = 18; // ISO_Y_SCALE ≈ 0.72 斜俯視壓扁比例
const ELEV_STEP = 7;
const BASE_COLUMN_H = 5;
const SQRT3 = Math.sqrt(3);
const PAD_X = 48;
const PAD_Y = 58;

const WIND_ANGLE: Record<CompassDir, number> = {
  N: -90,
  NE: -45,
  E: 0,
  SE: 45,
  S: 90,
  SW: 135,
  W: 180,
  NW: -135,
};

// facing 0..5 → 2D 畫面方位角（度），與 grandBattle.ts 的 FACING_VECTORS 對應
const FACING_ANGLES_DEG = [0, -60, -120, 180, 120, 60];

function isoHexCenter(col: number, row: number): { x: number; y: number } {
  const x = HEX_RX * SQRT3 * (col + 0.5 * (row & 1)) + PAD_X;
  const y = HEX_RY * 1.5 * row + PAD_Y;
  return { x, y };
}

function isoHexVerts(cx: number, cy: number, rx = HEX_RX - 0.4, ry = HEX_RY - 0.4): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const rad = ((60 * i - 30) * Math.PI) / 180;
    pts.push({
      x: cx + rx * Math.cos(rad),
      y: cy + ry * Math.sin(rad),
    });
  }
  return pts;
}

function ptsStr(pts: Array<{ x: number; y: number }>): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function sideQuad(
  topA: { x: number; y: number },
  topB: { x: number; y: number },
  depth: number
): string {
  return ptsStr([
    topA,
    topB,
    { x: topB.x, y: topB.y + depth },
    { x: topA.x, y: topA.y + depth },
  ]);
}

const TERRAIN_TOP_FILL: Record<GrandTerrain, string> = {
  plains: 'url(#gb-plains)',
  hill: 'url(#gb-hill)',
  highland: 'url(#gb-highland)',
  forest: 'url(#gb-forest)',
  marsh: '#4a6050',
  river: 'url(#gb-river)',
  ford: '#588c9f',
  bridge: '#9d7c4e',
  moat: 'url(#gb-moat)',
  wall: 'url(#gb-stone)',
  gate: '#7e5938',
  tower: 'url(#gb-stone-dark)',
  granary: '#8d7850',
  keep: 'url(#gb-courtyard)',
  courtyard: 'url(#gb-courtyard)',
  ocean: 'url(#gb-ocean)',
  shoal: 'url(#gb-shoal)',
  reef: '#2e3f4e',
  island: 'url(#gb-hill)',
  beach: '#cbb37a',
};

const TERRAIN_SIDE_COLORS: Record<GrandTerrain, [string, string, string]> = {
  plains: ['#556b39', '#45572d', '#374723'],
  hill: ['#736e3e', '#5d5932', '#494626'],
  highland: ['#826d42', '#6a5834', '#544528'],
  forest: ['#2e4d28', '#243d1f', '#1b2f17'],
  marsh: ['#37483d', '#2b3930', '#212c25'],
  river: ['#215175', '#1a415e', '#14334a'],
  ford: ['#3d6b7d', '#315766', '#264450'],
  bridge: ['#705633', '#5c4629', '#4a3820'],
  moat: ['#173d59', '#123147', '#0d2536'],
  wall: ['#5e5a55', '#4c4844', '#3b3733'],
  gate: ['#634329', '#50351f', '#3d2817'],
  tower: ['#4d4842', '#3c3833', '#2e2b27'],
  granary: ['#6e5c3e', '#594a31', '#463a26'],
  keep: ['#7a6c50', '#635740', '#4f4532'],
  courtyard: ['#7a6e54', '#635943', '#4f4735'],
  ocean: ['#143856', '#0f2d45', '#0b2234'],
  shoal: ['#2f637d', '#254f63', '#1c3c4c'],
  reef: ['#22303b', '#1a252e', '#131c23'],
  island: ['#61703e', '#4d5931', '#3b4525'],
  beach: ['#9e8859', '#826f48', '#695939'],
};

const MORALE_COLORS: Record<ReturnType<typeof getMoraleTier>, string> = {
  high: '#73e29a',
  normal: '#e3d0a0',
  shaken: '#f5c767',
  critical: '#f28b5b',
  routed: '#e05757',
};

interface BattleFx {
  id: string;
  fromX?: number;
  fromY?: number;
  toX: number;
  toY: number;
  text: string;
  color: string;
  kind: 'projectile' | 'fire' | 'text';
}

type ZoomMode = 'fit' | '100' | '130';

export const GrandBattleModal: React.FC<GrandBattleModalProps> = ({
  gameState,
  initialBattle,
  onFinish,
  soundEnabled = true,
}) => {
  const [battle, setBattle] = useState<GrandBattleState>(initialBattle);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(() => {
    const first = Object.values(initialBattle.units).find(
      (u) => u.factionId === gameState.playerFactionId && u.soldiers > 0 && !u.escaped
    );
    return first?.id ?? null;
  });
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const [activeTactic, setActiveTactic] = useState<GrandTacticId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [fxList, setFxList] = useState<BattleFx[]>([]);
  const fxTimerRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      fxTimerRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const pushFx = (fx: Omit<BattleFx, 'id'>) => {
    const id = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setFxList((prev) => [...prev.slice(-10), { ...fx, id }]);
    const timer = window.setTimeout(() => {
      setFxList((prev) => prev.filter((item) => item.id !== id));
    }, 900);
    fxTimerRef.current.push(timer);
  };

  const playerFactionId = gameState.playerFactionId;
  const isPlayerTurn = battle.phase === 'ongoing' && battle.activeFactionId === playerFactionId;
  const selectedUnit = selectedUnitId ? battle.units[selectedUnitId] : undefined;
  const naval = isNavalMode(battle.mode);
  const playerStrat = battle.strategist[playerFactionId];

  const reachable = useMemo(() => {
    if (!isPlayerTurn || !selectedUnit || selectedUnit.factionId !== playerFactionId || activeTactic) {
      return new Map<string, number>();
    }
    return getGrandReachableHexes(battle, selectedUnit.id);
  }, [battle, isPlayerTurn, selectedUnit, playerFactionId, activeTactic]);

  const attackable = useMemo(() => {
    if (!isPlayerTurn || !selectedUnit || selectedUnit.factionId !== playerFactionId || activeTactic) {
      return { unitIds: new Set<string>(), structKeys: new Set<string>() };
    }
    const t = getGrandAttackableTargets(battle, selectedUnit.id);
    return {
      unitIds: new Set(t.unitIds),
      structKeys: new Set(t.structureCoords.map((p) => hexKey(p.col, p.row))),
    };
  }, [battle, isPlayerTurn, selectedUnit, playerFactionId, activeTactic]);

  const unitByCoord = useMemo(() => {
    const m = new Map<string, GrandUnit>();
    for (const u of Object.values(battle.units)) {
      if (u.soldiers > 0 && !u.escaped) {
        m.set(hexKey(u.col, u.row), u);
      }
    }
    return m;
  }, [battle.units]);

  const hoverPreview = useMemo(() => {
    if (!isPlayerTurn || !selectedUnit || !hoveredUnitId || activeTactic) return null;
    if (!attackable.unitIds.has(hoveredUnitId)) return null;
    const calc = calculateGrandDamage(battle, selectedUnit.id, hoveredUnitId, {
      deterministicMid: true,
    });
    if (!calc) return null;
    return { targetId: hoveredUnitId, ...calc.result };
  }, [battle, isPlayerTurn, selectedUnit, hoveredUnitId, attackable.unitIds, activeTactic]);

  const svgWidth = Math.ceil(HEX_RX * SQRT3 * (GRAND_COLS + 0.6) + PAD_X * 1.4);
  const svgHeight = Math.ceil(HEX_RY * 1.5 * GRAND_ROWS + PAD_Y * 1.7);

  const activeCounts = useMemo(() => {
    let atk = 0;
    let def = 0;
    for (const u of Object.values(battle.units)) {
      if (u.soldiers <= 0 || u.escaped) continue;
      if (u.factionId === battle.attackerFactionId) atk++;
      else def++;
    }
    return { atk, def };
  }, [battle.units, battle.attackerFactionId]);

  const factionColor = (fid: string) =>
    gameState.factions[fid]?.color ?? (fid === battle.attackerFactionId ? '#4ea3f1' : '#e05d4e');

  const checkOutcomeSfx = (next: GrandBattleState, prevPhase: GrandBattleState['phase']) => {
    if (prevPhase === 'ongoing' && next.phase !== 'ongoing') {
      playSfx(next.winnerFactionId === playerFactionId ? 'battle_victory' : 'battle_defeat', soundEnabled);
    }
  };

  const handleCellClick = (cell: GrandCell) => {
    if (!isPlayerTurn) return;
    const key = hexKey(cell.col, cell.row);
    const occupant = unitByCoord.get(key);
    const dstPt = isoHexCenter(cell.col, cell.row);
    const dstY = dstPt.y - cell.elevation * ELEV_STEP;

    // 1. 施展奇謀目標選擇模式
    if (activeTactic) {
      const def = GRAND_TACTICS[activeTactic];
      const payload =
        def.targetType === 'cell'
          ? { col: cell.col, row: cell.row }
          : { unitId: occupant?.id };
      const res = executeGrandTactic(battle, playerFactionId, activeTactic, payload);
      if (!res.ok) {
        setNotice(res.error ?? '無法對此目標施展奇謀。');
        return;
      }
      playSfx(
        activeTactic === 'fire_attack' || activeTactic === 'fire_ship'
          ? 'battle_fire'
          : 'click',
        soundEnabled
      );
      pushFx({
        toX: dstPt.x,
        toY: dstY - 12,
        text: res.countered ? '看破！' : def.name,
        color: res.countered ? '#ff9985' : '#ffe27a',
        kind: activeTactic === 'fire_attack' || activeTactic === 'fire_ship' ? 'fire' : 'text',
      });
      checkOutcomeSfx(res.battle, battle.phase);
      setBattle(res.battle);
      setActiveTactic(null);
      setNotice(res.countered ? `「${def.name}」遭敵軍軍師看破！` : `已施展【${def.name}】！`);
      return;
    }

    // 2. 攻擊敵方部隊
    if (occupant && occupant.factionId !== playerFactionId) {
      if (selectedUnit && attackable.unitIds.has(occupant.id)) {
        const res = attackGrandUnit(battle, selectedUnit.id, occupant.id);
        if (res.ok) {
          const srcCell = battle.cells[selectedUnit.row]?.[selectedUnit.col];
          const srcPt = isoHexCenter(selectedUnit.col, selectedUnit.row);
          const srcY = srcPt.y - (srcCell?.elevation ?? 0) * ELEV_STEP;
          const isRanged = selectedUnit.category === 'archer' || selectedUnit.category === 'siege';
          const isCharge = selectedUnit.category === 'cavalry' && selectedUnit.movedHexes >= 3;
          playSfx(
            isCharge ? 'battle_charge' : isRanged ? 'battle_ranged' : 'battle_attack',
            soundEnabled
          );
          if (res.breakdown) {
            pushFx({
              fromX: srcPt.x,
              fromY: srcY - 10,
              toX: dstPt.x,
              toY: dstY - 14,
              text: `${res.breakdown.facingMult > 1 ? `${res.breakdown.facingLabel} ` : ''}-${res.breakdown.damage}`,
              color: res.breakdown.facingMult >= 1.5 ? '#ff7d61' : '#ffe385',
              kind: 'projectile',
            });
          }
          checkOutcomeSfx(res.battle, battle.phase);
          setBattle(res.battle);
          setNotice(null);
        } else {
          setNotice(res.error ?? null);
        }
        return;
      }
      playSfx('click', soundEnabled);
      setSelectedUnitId(occupant.id);
      return;
    }

    // 3. 選取我方部隊
    if (occupant && occupant.factionId === playerFactionId) {
      playSfx('click', soundEnabled);
      setSelectedUnitId(occupant.id);
      setNotice(null);
      return;
    }

    // 4. 攻打城防結構
    if (selectedUnit && attackable.structKeys.has(key)) {
      const res = attackGrandStructure(battle, selectedUnit.id, cell.col, cell.row);
      if (res.ok) {
        const afterCell = res.battle.cells[cell.row]?.[cell.col];
        const srcCell = battle.cells[selectedUnit.row]?.[selectedUnit.col];
        const srcPt = isoHexCenter(selectedUnit.col, selectedUnit.row);
        const srcY = srcPt.y - (srcCell?.elevation ?? 0) * ELEV_STEP;
        playSfx(afterCell?.breached ? 'battle_breach' : 'battle_siege', soundEnabled);
        pushFx({
          fromX: srcPt.x,
          fromY: srcY - 10,
          toX: dstPt.x,
          toY: dstY - 14,
          text: afterCell?.breached ? '攻破！' : '轟擊',
          color: afterCell?.breached ? '#ffaa5e' : '#ffd88a',
          kind: 'projectile',
        });
        setBattle(res.battle);
        setNotice(null);
      } else {
        setNotice(res.error ?? null);
      }
      return;
    }

    // 5. 移動到可達格
    if (selectedUnit && reachable.has(key)) {
      const res = moveGrandUnit(battle, selectedUnit.id, cell.col, cell.row);
      if (res.ok) {
        playSfx('battle_move', soundEnabled);
        checkOutcomeSfx(res.battle, battle.phase);
        setBattle(res.battle);
        setNotice(null);
      } else {
        setNotice(res.error ?? null);
      }
    }
  };

  const handleEndTurn = () => {
    if (!isPlayerTurn) return;
    setActiveTactic(null);
    playSfx('turn', soundEnabled);
    let next = endGrandSideTurn(battle);
    if (next.phase === 'ongoing' && next.activeFactionId !== playerFactionId) {
      next = runGrandAiTurn(next, next.activeFactionId);
    }
    checkOutcomeSfx(next, battle.phase);
    setBattle(next);
    setNotice(null);
  };

  const handleAutoFinish = () => {
    let cur = battle;
    let safety = 0;
    while (cur.phase === 'ongoing' && safety < 50) {
      cur = runGrandAiTurn(cur, cur.activeFactionId);
      safety++;
    }
    setActiveTactic(null);
    checkOutcomeSfx(cur, battle.phase);
    setBattle(cur);
  };

  const handleTacticClick = (id: GrandTacticId) => {
    if (!isPlayerTurn) return;
    const def = GRAND_TACTICS[id];
    if (def.targetType === 'wind') {
      const nextDir = COMPASS_DIRS[(COMPASS_DIRS.indexOf(battle.windDir) + 2) % 8];
      const res = executeGrandTactic(battle, playerFactionId, id, { windDir: nextDir });
      if (res.ok) {
        playSfx('click', soundEnabled);
        setBattle(res.battle);
        setNotice(`風向已轉為【${COMPASS_LABELS[nextDir]}風】！`);
      } else {
        setNotice(res.error ?? null);
      }
      return;
    }
    playSfx('click', soundEnabled);
    setActiveTactic((cur) => (cur === id ? null : id));
    setNotice(`請點擊目標以施展【${def.name}】`);
  };

  const availableTactics = Object.values(GRAND_TACTICS).filter((t) => naval || !t.navalOnly);
  const progressPct = Math.min(100, (battle.round / battle.maxRounds) * 100);
  const turn4Pct = (4 / battle.maxRounds) * 100;
  const upcomingReinf = battle.reinforcements.filter((r) => r.arriveRound > battle.round);

  const selectedGeneral = selectedUnit?.generalId
    ? gameState.generals[selectedUnit.generalId]
    : undefined;

  const svgStyle: React.CSSProperties =
    zoomMode === 'fit'
      ? { width: '100%', height: '100%', maxHeight: '100%', userSelect: 'none' }
      : {
          width: zoomMode === '130' ? Math.round(svgWidth * 1.3) : svgWidth,
          height: zoomMode === '130' ? Math.round(svgHeight * 1.3) : svgHeight,
          userSelect: 'none',
          flexShrink: 0,
        };

  /* ---- 繪製 2.5D 地形物件與城防建築 ---- */
  const renderCellProps = (cell: GrandCell, cx: number, cy: number) => {
    if (cell.breached) {
      return (
        <g pointerEvents="none">
          <ellipse cx={cx - 4} cy={cy + 2} rx={6} ry={3.5} fill="#5c5348" opacity={0.9} />
          <ellipse cx={cx + 5} cy={cy + 1} rx={5} ry={3} fill="#463e35" opacity={0.9} />
          <ellipse cx={cx + 1} cy={cy - 2} rx={4} ry={2.4} fill="#72685b" opacity={0.85} />
        </g>
      );
    }
    const damaged = cell.structureMaxHp > 0 && cell.structureHp < cell.structureMaxHp * 0.55;
    switch (cell.terrain) {
      case 'forest':
        return (
          <g pointerEvents="none">
            <ellipse cx={cx - 7} cy={cy + 2} rx={6} ry={3} fill="rgba(0,0,0,0.3)" />
            <polygon points={`${cx - 7},${cy - 12} ${cx - 13},${cy + 1} ${cx - 1},${cy + 1}`} fill="#274f25" />
            <ellipse cx={cx + 7} cy={cy + 3} rx={6} ry={3} fill="rgba(0,0,0,0.3)" />
            <polygon points={`${cx + 7},${cy - 11} ${cx + 1},${cy + 2} ${cx + 13},${cy + 2}`} fill="#2f5e2c" />
            <ellipse cx={cx} cy={cy + 5} rx={7} ry={3.5} fill="rgba(0,0,0,0.35)" />
            <polygon points={`${cx},${cy - 16} ${cx - 8},${cy + 3} ${cx + 8},${cy + 3}`} fill="#3b7435" />
            <polygon points={`${cx},${cy - 16} ${cx - 1},${cy + 3} ${cx + 8},${cy + 3}`} fill="rgba(0,0,0,0.18)" />
          </g>
        );
      case 'highland':
        return (
          <g pointerEvents="none">
            <polygon
              points={`${cx},${cy - 10} ${cx - 14},${cy + 4} ${cx + 14},${cy + 4}`}
              fill="#b59d65"
              stroke="#6b5831"
              strokeWidth={0.7}
            />
            <polygon points={`${cx},${cy - 10} ${cx + 1},${cy + 4} ${cx + 14},${cy + 4}`} fill="rgba(0,0,0,0.22)" />
          </g>
        );
      case 'ocean':
      case 'shoal':
      case 'river':
      case 'moat':
        return (
          <g pointerEvents="none" opacity={0.42}>
            <path
              d={`M ${cx - 11} ${cy - 3} Q ${cx - 6} ${cy - 6} ${cx - 1} ${cy - 3}`}
              fill="none"
              stroke="#cbeeff"
              strokeWidth={1.1}
              strokeLinecap="round"
            />
            <path
              d={`M ${cx + 1} ${cy + 4} Q ${cx + 6} ${cy + 1} ${cx + 11} ${cy + 4}`}
              fill="none"
              stroke="#cbeeff"
              strokeWidth={1.0}
              strokeLinecap="round"
            />
          </g>
        );
      case 'reef':
        return (
          <g pointerEvents="none">
            <ellipse cx={cx} cy={cy + 1} rx={12} ry={6.5} fill="none" stroke="rgba(225,245,255,0.55)" strokeWidth={1.2} />
            <polygon points={`${cx - 3},${cy - 9} ${cx - 10},${cy + 3} ${cx + 4},${cy + 3}`} fill="#3b464f" />
            <polygon points={`${cx + 5},${cy - 6} ${cx - 1},${cy + 4} ${cx + 10},${cy + 4}`} fill="#273138" />
          </g>
        );
      case 'bridge':
        return (
          <g pointerEvents="none">
            <rect x={cx - 14} y={cy - 6} width={28} height={12} rx={2} fill="#9c7946" stroke="#4f3a1f" strokeWidth={1} />
            <line x1={cx - 7} y1={cy - 6} x2={cx - 7} y2={cy + 6} stroke="#5d4525" strokeWidth={1} />
            <line x1={cx} y1={cy - 6} x2={cx} y2={cy + 6} stroke="#5d4525" strokeWidth={1} />
            <line x1={cx + 7} y1={cy - 6} x2={cx + 7} y2={cy + 6} stroke="#5d4525" strokeWidth={1} />
          </g>
        );
      case 'wall':
        return (
          <g pointerEvents="none">
            {/* 城垛垛口 */}
            {[-12, -4, 4, 12].map((dx) => (
              <rect
                key={dx}
                x={cx + dx - 2.6}
                y={cy - 9}
                width={5.2}
                height={5}
                fill={damaged ? '#5a4e46' : '#8e887f'}
                stroke="#3a352f"
                strokeWidth={0.6}
              />
            ))}
            {damaged && (
              <path
                d={`M ${cx - 6} ${cy - 4} L ${cx - 1} ${cy + 2} L ${cx + 5} ${cy - 1}`}
                fill="none"
                stroke="#2b211a"
                strokeWidth={1.3}
              />
            )}
          </g>
        );
      case 'gate':
        return (
          <g pointerEvents="none">
            <rect x={cx - 13} y={cy - 13} width={26} height={16} rx={2} fill="#7e7568" stroke="#332b22" strokeWidth={1} />
            <path d={`M ${cx - 6} ${cy + 3} L ${cx - 6} ${cy - 5} Q ${cx} ${cy - 11} ${cx + 6} ${cy - 5} L ${cx + 6} ${cy + 3} Z`} fill="#2d1e12" />
            <line x1={cx} y1={cy - 8} x2={cx} y2={cy + 3} stroke="#6b4a2b" strokeWidth={1.1} />
            <polygon points={`${cx - 16},${cy - 12} ${cx},${cy - 22} ${cx + 16},${cy - 12}`} fill="#5b3b28" stroke="#2c1c12" strokeWidth={0.8} />
          </g>
        );
      case 'tower':
        return (
          <g pointerEvents="none">
            <rect x={cx - 9} y={cy - 22} width={18} height={24} fill="#6e6860" stroke="#2e2a25" strokeWidth={0.9} />
            <rect x={cx + 1} y={cy - 22} width={8} height={24} fill="rgba(0,0,0,0.22)" />
            <polygon points={`${cx - 13},${cy - 21} ${cx},${cy - 32} ${cx + 13},${cy - 21}`} fill="#3b3330" stroke="#1f1916" strokeWidth={0.9} />
            <line x1={cx} y1={cy - 32} x2={cx} y2={cy - 40} stroke="#d4b36a" strokeWidth={1.2} />
            <polygon points={`${cx},${cy - 40} ${cx + 9},${cy - 37} ${cx},${cy - 34}`} fill={factionColor(cell.ownerFactionId ?? battle.defenderFactionId)} />
          </g>
        );
      case 'granary':
        return (
          <g pointerEvents="none">
            <rect x={cx - 11} y={cy - 10} width={22} height={13} fill="#9c7944" stroke="#47331a" strokeWidth={0.8} />
            <polygon points={`${cx - 14},${cy - 9} ${cx},${cy - 19} ${cx + 14},${cy - 9}`} fill="#c9a14e" stroke="#5c4318" strokeWidth={0.8} />
            <ellipse cx={cx - 9} cy={cy + 4} rx={4} ry={2.8} fill="#d9c392" stroke="#6e5c3b" strokeWidth={0.5} />
            <ellipse cx={cx - 4} cy={cy + 5} rx={3.6} ry={2.4} fill="#cbb381" stroke="#6e5c3b" strokeWidth={0.5} />
          </g>
        );
      case 'keep':
        return (
          <g pointerEvents="none">
            {/* 兩層金色飛簷主城本丸 */}
            <rect x={cx - 13} y={cy - 13} width={26} height={17} fill="#a84336" stroke="#3d1712" strokeWidth={0.9} />
            <polygon points={`${cx - 17},${cy - 12} ${cx},${cy - 23} ${cx + 17},${cy - 12}`} fill="url(#gb-keep-roof)" stroke="#5c3e10" strokeWidth={0.9} />
            <rect x={cx - 8} y={cy - 26} width={16} height={10} fill="#b54b3c" stroke="#3d1712" strokeWidth={0.8} />
            <polygon points={`${cx - 12},${cy - 25} ${cx},${cy - 35} ${cx + 12},${cy - 25}`} fill="url(#gb-keep-roof)" stroke="#5c3e10" strokeWidth={0.9} />
            <line x1={cx} y1={cy - 35} x2={cx} y2={cy - 44} stroke="#ffe38a" strokeWidth={1.3} />
            <polygon points={`${cx},${cy - 44} ${cx + 11},${cy - 40.5} ${cx},${cy - 37}`} fill="#e04338" />
          </g>
        );
      default:
        return null;
    }
  };

  /* ---- 繪製部隊精繪立牌與底座 ---- */
  const renderUnitToken = (unit: GrandUnit, cx: number, cy: number, isSelected: boolean, isAtkUnit: boolean) => {
    const iconId = getUnitIconId(unit.unitType);
    const spriteUrl = UNIT_ICON_ART[iconId];
    const fColor = factionColor(unit.factionId);
    const moraleColor = MORALE_COLORS[getMoraleTier(unit.morale)];
    const angleRad = (FACING_ANGLES_DEG[unit.facing] * Math.PI) / 180;
    const fx = cx + Math.cos(angleRad) * 16;
    const fy = cy + 2 + Math.sin(angleRad) * 10;

    return (
      <g
        pointerEvents="none"
        opacity={unit.acted ? 0.72 : 1}
        style={{ transition: 'opacity 0.2s ease' }}
      >
        {/* 2.5D 地面投影 */}
        <ellipse cx={cx} cy={cy + 6} rx={16} ry={9.5} fill="rgba(0,0,0,0.48)" />
        {/* 勢力色立體底座 */}
        <ellipse cx={cx} cy={cy + 4} rx={14.5} ry={8.5} fill={fColor} stroke={isSelected ? '#fff08a' : unit.isCommander ? '#ffd86b' : '#1b140d'} strokeWidth={isSelected ? 2.8 : unit.isCommander ? 2.2 : 1.4} />
        <ellipse cx={cx} cy={cy + 2} rx={12.5} ry={7} fill="rgba(255,255,255,0.14)" />
        {/* 朝向箭頭 */}
        <circle cx={fx} cy={fy} r={2.8} fill="#ffe985" stroke="#1b140d" strokeWidth={0.9} />
        {/* 精繪方案 C 兵種圖示 */}
        <image
          href={spriteUrl}
          x={cx - 19}
          y={cy - 31}
          width={38}
          height={38}
          preserveAspectRatio="xMidYMid meet"
          pointerEvents="none"
          style={{
            filter: isAtkUnit
              ? 'drop-shadow(0 0 5px rgba(255,90,70,0.9))'
              : 'drop-shadow(0 3px 3px rgba(0,0,0,0.55))',
          }}
        />
        {/* 士氣色條 */}
        <rect x={cx - 13} y={cy - 34} width={26} height={3.6} rx={1.8} fill="#140f0a" stroke="rgba(255,255,255,0.22)" strokeWidth={0.5} />
        <rect
          x={cx - 12.5}
          y={cy - 33.4}
          width={Math.max(1.5, (25 * Math.min(100, unit.morale)) / 100)}
          height={2.4}
          rx={1.2}
          fill={moraleColor}
        />
        {/* 兵力標籤膠囊 */}
        <rect x={cx - 14} y={cy + 5} width={28} height={10} rx={4} fill="rgba(16,12,8,0.88)" stroke={fColor} strokeWidth={0.9} />
        <text
          x={cx}
          y={cy + 12.5}
          textAnchor="middle"
          fontSize={7.8}
          fontWeight={800}
          fill="#fff6df"
        >
          {unit.soldiers >= 1000 ? `${(unit.soldiers / 1000).toFixed(1)}千` : unit.soldiers}
        </text>
        {/* 狀態小徽章 */}
        {(unit.routed || unit.confusedTurns > 0 || unit.synergyBuff) && (
          <g>
            <rect
              x={cx + 9}
              y={cy - 28}
              width={13}
              height={11}
              rx={3}
              fill={unit.routed ? '#c93c3c' : unit.confusedTurns > 0 ? '#d98a36' : '#359c5b'}
            />
            <text x={cx + 15.5} y={cy - 19.5} textAnchor="middle" fontSize={7.5} fontWeight={800} fill="#fff">
              {unit.routed ? '潰' : unit.confusedTurns > 0 ? '混' : '連'}
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div
      className="modal-backdrop"
      style={{
        zIndex: 1000,
        padding: 8,
        background: 'rgba(8,6,4,0.93)',
      }}
    >
      <div
        style={{
          width: 'min(1480px, 99vw)',
          height: 'min(920px, 98vh)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 12,
          overflow: 'hidden',
          background: '#16110b',
          border: '1px solid rgba(201,162,82,0.62)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.88)',
          color: '#f5e6c8',
        }}
      >
        {/* 頂部：回合、援軍時間軸、風向羅盤、縮放 */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
            padding: '8px 14px',
            background: 'linear-gradient(180deg, #2d2114 0%, #1d150c 100%)',
            borderBottom: '1px solid rgba(201,162,82,0.35)',
          }}
        >
          <div style={{ minWidth: 200 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#f3d48c' }}>
              {GRAND_MODE_LABELS[battle.mode]}
              {battle.cityName ? `・${battle.cityName} Lv.${battle.cityScale}` : ''}
              {battle.lockedEngagementId && (
                <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 4, background: '#8a3a2f', color: '#ffe3a8' }}>
                  延續對峙戰場
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: '#cbb58c' }}>
              第 <strong>{battle.round}</strong> / {battle.maxRounds} 回合 ・{' '}
              {isPlayerTurn ? '我方行動' : '敵軍行動'} ・ 場上 {activeCounts.atk}/{GRAND_MAX_ACTIVE_PER_SIDE} vs {activeCounts.def}/{GRAND_MAX_ACTIVE_PER_SIDE}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 210 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#c4b18d', marginBottom: 3 }}>
              <span>R1 開戰</span>
              <span style={{ color: '#ffd97d' }}>
                R4 援軍（待進場 {upcomingReinf.length} 部曲）
              </span>
              <span>R{battle.maxRounds} 對峙上限</span>
            </div>
            <div style={{ position: 'relative', height: 8, borderRadius: 999, background: '#3b2e1e' }}>
              <div
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: 'linear-gradient(90deg, #c9a252 0%, #f2cf78 100%)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: `${turn4Pct}%`,
                  top: -2,
                  width: 3,
                  height: 12,
                  background: '#ffd97d',
                  borderRadius: 2,
                }}
              />
            </div>
          </div>

          {naval && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 8,
                background: 'rgba(63,126,156,0.22)',
                border: '1px solid rgba(114,185,219,0.48)',
                fontSize: 12,
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  transform: `rotate(${WIND_ANGLE[battle.windDir]}deg)`,
                  fontSize: 15,
                  color: '#8bd8ff',
                }}
              >
                ➔
              </span>
              <span>
                {COMPASS_LABELS[battle.windDir]}風（R{battle.windShiftRound} 轉向）
              </span>
            </div>
          )}

          {/* 縮放切換 */}
          <div style={{ display: 'flex', gap: 3 }}>
            {(['fit', '100', '130'] as ZoomMode[]).map((z) => (
              <button
                key={z}
                onClick={() => setZoomMode(z)}
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  borderRadius: 5,
                  cursor: 'pointer',
                  background: zoomMode === z ? '#c9a252' : 'rgba(255,255,255,0.07)',
                  color: zoomMode === z ? '#18120c' : '#d8c5a0',
                  border: '1px solid rgba(201,162,82,0.3)',
                  fontWeight: zoomMode === z ? 800 : 500,
                }}
              >
                {z === 'fit' ? '適合' : `${z}%`}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn-secondary"
              style={{ padding: '5px 10px', fontSize: 12 }}
              disabled={battle.phase !== 'ongoing'}
              onClick={handleAutoFinish}
            >
              ⚡ 委託 AI 打完
            </button>
            <button
              className="btn-primary"
              style={{ padding: '5px 12px', fontSize: 12 }}
              disabled={!isPlayerTurn}
              onClick={handleEndTurn}
            >
              結束回合
            </button>
          </div>
        </div>

        {/* 中央：2.5D 等角立體戰場 + 右側情報欄 */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          <div
            style={{
              flex: 1,
              overflow: 'auto',
              display: 'flex',
              alignItems: zoomMode === 'fit' ? 'center' : 'flex-start',
              justifyContent: zoomMode === 'fit' ? 'center' : 'flex-start',
              background: 'radial-gradient(circle at 35% 25%, #34291d 0%, #15100b 70%, #0b0805 100%)',
              position: 'relative',
            }}
          >
            <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} style={svgStyle}>
              <defs>
                <linearGradient id="gb-plains" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#8ba55f" />
                  <stop offset="100%" stopColor="#657c45" />
                </linearGradient>
                <linearGradient id="gb-hill" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#a7a063" />
                  <stop offset="100%" stopColor="#7f7a46" />
                </linearGradient>
                <linearGradient id="gb-highland" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#be9f65" />
                  <stop offset="100%" stopColor="#8c7244" />
                </linearGradient>
                <linearGradient id="gb-forest" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#4f7c43" />
                  <stop offset="100%" stopColor="#32552d" />
                </linearGradient>
                <linearGradient id="gb-ocean" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#276391" />
                  <stop offset="100%" stopColor="#163f61" />
                </linearGradient>
                <linearGradient id="gb-shoal" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#4f99b8" />
                  <stop offset="100%" stopColor="#35728d" />
                </linearGradient>
                <linearGradient id="gb-river" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#3a80b0" />
                  <stop offset="100%" stopColor="#255a82" />
                </linearGradient>
                <linearGradient id="gb-moat" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#2b6b94" />
                  <stop offset="100%" stopColor="#1a4766" />
                </linearGradient>
                <linearGradient id="gb-stone" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#908b82" />
                  <stop offset="100%" stopColor="#65605a" />
                </linearGradient>
                <linearGradient id="gb-stone-dark" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#746e66" />
                  <stop offset="100%" stopColor="#524d47" />
                </linearGradient>
                <linearGradient id="gb-courtyard" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#b09f7c" />
                  <stop offset="100%" stopColor="#897a5d" />
                </linearGradient>
                <linearGradient id="gb-keep-roof" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f2ca6b" />
                  <stop offset="100%" stopColor="#b88425" />
                </linearGradient>
              </defs>

              {/* 依 row 由後往前繪製（Painter's Algorithm），確保 2.5D 遮擋自然 */}
              {battle.cells.map((row) =>
                row.map((cell) => {
                  const base = isoHexCenter(cell.col, cell.row);
                  const key = hexKey(cell.col, cell.row);
                  const isReach = reachable.has(key);
                  const isAtkStruct = attackable.structKeys.has(key);
                  const unit = unitByCoord.get(key);
                  const isAtkUnit = Boolean(unit && attackable.unitIds.has(unit.id));
                  const isSelected = Boolean(unit && unit.id === selectedUnitId);

                  const elev = cell.elevation;
                  const cy = base.y - elev * ELEV_STEP;
                  const colDepth = Math.max(3, BASE_COLUMN_H + (elev + 1) * ELEV_STEP);
                  const verts = isoHexVerts(base.x, cy);
                  const sideColors = TERRAIN_SIDE_COLORS[cell.terrain];

                  const stroke = isSelected
                    ? '#ffe985'
                    : isAtkUnit || isAtkStruct
                      ? '#ff6b57'
                      : isReach
                        ? '#73c7ff'
                        : activeTactic
                          ? 'rgba(255,210,115,0.45)'
                          : 'rgba(255,245,220,0.16)';
                  const strokeWidth = isSelected || isAtkUnit || isAtkStruct ? 2.4 : isReach ? 1.9 : 0.7;

                  return (
                    <g
                      key={key}
                      style={{ cursor: 'pointer' }}
                      onClick={() => handleCellClick(cell)}
                      onMouseEnter={() => setHoveredUnitId(unit?.id ?? null)}
                      onMouseLeave={() => setHoveredUnitId((cur) => (cur === unit?.id ? null : cur))}
                    >
                      {/* 六角柱前側三面（2.5D 立體側牆） */}
                      <polygon points={sideQuad(verts[2], verts[3], colDepth)} fill={sideColors[0]} />
                      <polygon points={sideQuad(verts[1], verts[2], colDepth)} fill={sideColors[1]} />
                      <polygon points={sideQuad(verts[0], verts[1], colDepth)} fill={sideColors[2]} />

                      {/* 頂面 */}
                      <polygon
                        points={ptsStr(verts)}
                        fill={cell.breached ? '#70634e' : TERRAIN_TOP_FILL[cell.terrain]}
                        stroke={stroke}
                        strokeWidth={strokeWidth}
                      />

                      {/* 可移動／可攻擊高光覆層 */}
                      {isReach && (
                        <polygon
                          points={ptsStr(isoHexVerts(base.x, cy, HEX_RX - 3, HEX_RY - 2.2))}
                          fill="rgba(90,195,255,0.28)"
                          stroke="rgba(165,225,255,0.65)"
                          strokeWidth={0.9}
                          pointerEvents="none"
                        />
                      )}
                      {(isAtkUnit || isAtkStruct) && (
                        <polygon
                          points={ptsStr(isoHexVerts(base.x, cy, HEX_RX - 3, HEX_RY - 2.2))}
                          fill="rgba(255,95,70,0.34)"
                          stroke="rgba(255,155,130,0.75)"
                          strokeWidth={1.1}
                          pointerEvents="none"
                        />
                      )}

                      {/* 2.5D 地形與建築細節 */}
                      {renderCellProps(cell, base.x, cy)}

                      {/* 城防 HP 條 */}
                      {cell.structureMaxHp > 0 && !cell.breached && (
                        <g pointerEvents="none">
                          <rect x={base.x - 13} y={cy - (cell.terrain === 'tower' ? 35 : 16)} width={26} height={3.8} rx={1.8} fill="#1b140d" />
                          <rect
                            x={base.x - 12.5}
                            y={cy - (cell.terrain === 'tower' ? 34.4 : 15.4)}
                            width={Math.max(2, (25 * cell.structureHp) / cell.structureMaxHp)}
                            height={2.6}
                            rx={1.2}
                            fill={cell.structureHp < cell.structureMaxHp * 0.4 ? '#f26a5a' : '#f0c869'}
                          />
                        </g>
                      )}

                      {/* 火焰燃燒特效 */}
                      {cell.fireTurns > 0 && (
                        <g pointerEvents="none">
                          <path
                            d={`M ${base.x - 8} ${cy + 2} Q ${base.x - 10} ${cy - 10} ${base.x - 2} ${cy - 16} Q ${base.x + 2} ${cy - 7} ${base.x + 6} ${cy - 14} Q ${base.x + 12} ${cy - 4} ${base.x + 8} ${cy + 3} Z`}
                            fill="rgba(255,115,28,0.88)"
                          />
                          <path
                            d={`M ${base.x - 4} ${cy + 2} Q ${base.x - 3} ${cy - 6} ${base.x + 1} ${cy - 11} Q ${base.x + 6} ${cy - 4} ${base.x + 4} ${cy + 2} Z`}
                            fill="rgba(255,232,102,0.92)"
                          />
                        </g>
                      )}

                      {/* 部隊精繪立牌 */}
                      {unit && renderUnitToken(unit, base.x, cy, isSelected, isAtkUnit)}
                    </g>
                  );
                })
              )}

              {/* 彈道線與傷害飄字特效 */}
              {fxList.map((fx) => (
                <g key={fx.id} pointerEvents="none">
                  {fx.kind === 'projectile' && fx.fromX !== undefined && fx.fromY !== undefined && (
                    <path
                      d={`M ${fx.fromX} ${fx.fromY} Q ${(fx.fromX + fx.toX) / 2} ${Math.min(fx.fromY, fx.toY) - 34} ${fx.toX} ${fx.toY}`}
                      fill="none"
                      stroke="#ffe491"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      opacity={0.92}
                    />
                  )}
                  <text
                    x={fx.toX}
                    y={fx.toY - 22}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={900}
                    fill={fx.color}
                    stroke="#140c06"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {fx.text}
                  </text>
                </g>
              ))}
            </svg>

            {/* 懸停攻擊預覽膠囊 */}
            {hoverPreview && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 12,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '6px 14px',
                  borderRadius: 999,
                  background: 'rgba(28,16,10,0.94)',
                  border: '1px solid rgba(255,140,100,0.75)',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#ffe2c2',
                  pointerEvents: 'none',
                  boxShadow: '0 6px 20px rgba(0,0,0,0.6)',
                }}
              >
                預計折損 ~<strong style={{ color: '#ff8a6b' }}>{hoverPreview.damage}</strong> ｜{' '}
                {hoverPreview.facingLabel} ×{hoverPreview.facingMult.toFixed(2)} ｜ 相剋 ×{hoverPreview.counterMult.toFixed(2)} ｜ 士氣 -{hoverPreview.moraleHit}
              </div>
            )}

            {notice && !hoverPreview && (
              <div
                style={{
                  position: 'absolute',
                  top: 10,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '5px 14px',
                  borderRadius: 999,
                  background: 'rgba(30,22,12,0.92)',
                  border: '1px solid rgba(255,217,125,0.6)',
                  fontSize: 12,
                  color: '#ffe399',
                  pointerEvents: 'none',
                }}
              >
                {notice}
              </div>
            )}

            {(battle.fatedPairs?.length ?? 0) > 0 && !notice && (
              <div
                style={{
                  position: 'absolute',
                  top: 10,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '4px 12px',
                  borderRadius: 999,
                  background: 'linear-gradient(90deg, rgba(130,30,24,0.9) 0%, rgba(155,105,30,0.9) 100%)',
                  border: '1px solid #ffd87a',
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#fff1cc',
                  pointerEvents: 'none',
                }}
              >
                ⚔ 宿命對決：{battle.fatedPairs!.map((p) => `${p.genAName}⇄${p.genBName}（${p.label}）`).slice(0, 2).join(' ｜ ')}
              </div>
            )}
          </div>

          {/* 右側：部隊情報（含武將頭像）與戰況日誌 */}
          <div
            style={{
              width: 288,
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              background: '#1c150e',
              borderLeft: '1px solid rgba(201,162,82,0.32)',
              padding: 10,
              gap: 10,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                background: 'rgba(255,255,255,0.035)',
                border: '1px solid rgba(201,162,82,0.3)',
                fontSize: 12,
                lineHeight: 1.6,
              }}
            >
              {selectedUnit ? (
                <>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                    {selectedGeneral?.portraitUrl ? (
                      <img
                        src={selectedGeneral.portraitUrl}
                        alt={selectedUnit.generalName}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          objectFit: 'cover',
                          border: `2px solid ${factionColor(selectedUnit.factionId)}`,
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <img
                        src={UNIT_ICON_ART[getUnitIconId(selectedUnit.unitType)]}
                        alt={selectedUnit.name}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          objectFit: 'contain',
                          background: 'rgba(0,0,0,0.3)',
                          border: `2px solid ${factionColor(selectedUnit.factionId)}`,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#f3d48c' }}>
                        {selectedUnit.isCommander ? '👑 ' : ''}
                        {selectedUnit.generalName}
                      </div>
                      <div style={{ fontSize: 11, color: '#c4b18d' }}>
                        {selectedUnit.name}（適性 {selectedUnit.aptitude}）
                      </div>
                    </div>
                  </div>
                  <div>
                    兵力：<strong>{selectedUnit.soldiers.toLocaleString()}</strong> / {selectedUnit.maxSoldiers.toLocaleString()}
                    {selectedUnit.wounded > 0 && (
                      <span style={{ color: '#e6b27e' }}>（傷兵 {selectedUnit.wounded}）</span>
                    )}
                  </div>
                  <div>
                    士氣：
                    <strong style={{ color: MORALE_COLORS[getMoraleTier(selectedUnit.morale)] }}>
                      {selectedUnit.morale}（{MORALE_TIER_LABELS[getMoraleTier(selectedUnit.morale)]}）
                    </strong>
                  </div>
                  <div>
                    統 {selectedUnit.leadership}・武 {selectedUnit.combat}・智 {selectedUnit.intellect}
                  </div>
                  <div>
                    AP：{getGrandEffectiveAp(selectedUnit).toFixed(1)} / {selectedUnit.maxAp} ・{' '}
                    {selectedUnit.acted ? '已行動' : '可攻擊'}
                  </div>
                  {selectedUnit.confusedTurns > 0 && (
                    <div style={{ color: '#f5b067', fontWeight: 700 }}>混亂中（無法行動／反擊）</div>
                  )}
                  {selectedUnit.synergies.length > 0 && (
                    <div style={{ color: '#8be09e', fontSize: 11 }}>
                      羈絆：{selectedUnit.synergies.join('、')}
                    </div>
                  )}
                  {(selectedUnit.acquiredTraits?.length ?? 0) > 0 && (
                    <div style={{ color: '#ffd97d', fontSize: 11 }}>
                      實戰特性：{selectedUnit.acquiredTraits!.map((t) => ACQUIRED_TRAIT_META[t].name).join('・')}
                    </div>
                  )}
                  {isPlayerTurn && selectedUnit.factionId === playerFactionId && !selectedUnit.acted && !selectedUnit.routed && (() => {
                    const pair = battle.fatedPairs?.find((p) => {
                      const enemyId =
                        p.attackerUnitId === selectedUnit.id
                          ? p.defenderUnitId
                          : p.defenderUnitId === selectedUnit.id
                            ? p.attackerUnitId
                            : null;
                      if (!enemyId) return false;
                      const eu = battle.units[enemyId];
                      return eu && eu.soldiers > 0 && !eu.escaped && hexDistance(selectedUnit, eu) <= 1;
                    });
                    if (!pair) return null;
                    const enemyId = pair.attackerUnitId === selectedUnit.id ? pair.defenderUnitId : pair.attackerUnitId;
                    const enemyUnit = battle.units[enemyId];
                    if (!enemyUnit) return null;
                    return (
                      <button
                        className="btn-primary"
                        style={{ marginTop: 6, width: '100%', padding: '5px 8px', fontSize: 12, background: 'linear-gradient(90deg, #a83226 0%, #d49635 100%)' }}
                        onClick={() => {
                          const res = executeFatedDuel(battle, selectedUnit.id, enemyId);
                          if (!res.ok) {
                            setNotice(res.error ?? '無法發起宿命單挑');
                            return;
                          }
                          playSfx('battle_duel', soundEnabled);
                          const dstPt = isoHexCenter(enemyUnit.col, enemyUnit.row);
                          pushFx({
                            toX: dstPt.x,
                            toY: dstPt.y - 24,
                            text: `${res.winnerName} 勝！`,
                            color: '#ffe27a',
                            kind: 'text',
                          });
                          checkOutcomeSfx(res.battle, battle.phase);
                          setBattle(res.battle);
                          setNotice(`【宿命單挑】${res.winnerName} 擊退 ${res.loserName}！`);
                        }}
                      >
                        ⚔️ 宿命單挑：{enemyUnit.generalName}
                      </button>
                    );
                  })()}
                </>
              ) : (
                <div style={{ color: '#9c8a6c' }}>點擊棋盤上的部隊查看狀態，懸停敵軍可預覽傷害。</div>
              )}
            </div>

            <div style={{ fontSize: 11, color: '#c4b18d', display: 'flex', justifyContent: 'space-between' }}>
              <span>攻損：死 {battle.stats.attackerKIA} / 傷 {battle.stats.attackerWounded}</span>
              <span>守損：死 {battle.stats.defenderKIA} / 傷 {battle.stats.defenderWounded}</span>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', fontSize: 11, lineHeight: 1.55, color: '#d8c5a0' }}>
              <div style={{ fontWeight: 700, color: '#f3d48c', marginBottom: 4 }}>戰報紀錄</div>
              {battle.log.map((l, i) => (
                <div
                  key={`${i}_${l.slice(0, 8)}`}
                  style={{
                    padding: '3px 0',
                    borderBottom: '1px solid rgba(255,255,255,0.05)',
                  }}
                >
                  {l}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 底部：軍師 CP 條與奇謀列 */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: '#22190f',
            borderTop: '1px solid rgba(201,162,82,0.35)',
          }}
        >
          <div style={{ minWidth: 165, fontSize: 12 }}>
            <div style={{ color: '#f3d48c', fontWeight: 800 }}>
              軍師：{playerStrat?.name ?? '無隨軍軍師'}
            </div>
            <div style={{ fontSize: 11, color: '#cbb58c' }}>
              CP <strong style={{ color: '#8bd8ff' }}>{playerStrat?.cp ?? 0}</strong> / {playerStrat?.maxCp ?? 0}
              （+{playerStrat?.cpRegen ?? 0}/R）・看破 {playerStrat?.counterChance ?? 0}%
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flex: 1 }}>
            {availableTactics.map((t) => {
              const disabled =
                !isPlayerTurn ||
                (playerStrat?.cp ?? 0) < t.cost ||
                (playerStrat?.intellect ?? 0) < t.minInt;
              const selected = activeTactic === t.id;
              return (
                <button
                  key={t.id}
                  disabled={disabled}
                  title={t.description}
                  onClick={() => handleTacticClick(t.id)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.45 : 1,
                    background: selected
                      ? '#c9a252'
                      : t.navalOnly
                        ? 'rgba(63,126,156,0.28)'
                        : 'rgba(255,255,255,0.07)',
                    color: selected ? '#18120c' : '#f5e6c8',
                    border: selected ? '1px solid #ffe494' : '1px solid rgba(201,162,82,0.35)',
                  }}
                >
                  {t.name} ({t.cost})
                </button>
              );
            })}
            {activeTactic && (
              <button
                className="btn-ghost"
                style={{ fontSize: 11, padding: '4px 8px' }}
                onClick={() => {
                  setActiveTactic(null);
                  setNotice(null);
                }}
              >
                取消奇謀
              </button>
            )}
          </div>
        </div>

        {/* 戰後結算覆蓋層 */}
        {battle.phase !== 'ongoing' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(12,9,6,0.82)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 20,
            }}
          >
            <div
              style={{
                width: 'min(460px, 90vw)',
                padding: 24,
                borderRadius: 12,
                textAlign: 'center',
                background: 'linear-gradient(180deg, #2b2013 0%, #17120c 100%)',
                border: '1px solid #d9b45f',
                boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
              }}
            >
              <h2 style={{ margin: '0 0 8px', color: '#f3d48c', fontSize: 22 }}>
                {battle.phase === 'stalemate'
                  ? '對峙休兵'
                  : battle.winnerFactionId === playerFactionId
                    ? '我軍凱旋大勝！'
                    : '戰敗潰退'}
              </h2>
              <p style={{ color: '#e2cfa8', fontSize: 13, margin: '0 0 14px' }}>{battle.endReason}</p>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                  marginBottom: 18,
                  fontSize: 12,
                  color: '#d8c5a0',
                }}
              >
                <div>攻方陣亡：{battle.stats.attackerKIA}</div>
                <div>守方陣亡：{battle.stats.defenderKIA}</div>
                <div>攻方傷兵：{battle.stats.attackerWounded}</div>
                <div>守方傷兵：{battle.stats.defenderWounded}</div>
              </div>
              <button className="btn-primary" onClick={() => onFinish(battle)}>
                確認並返回大地圖
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
