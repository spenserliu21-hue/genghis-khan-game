import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  attackGrandStructure,
  attackGrandUnit,
  calculateGrandDamage,
  collectGrandBattleCaptives,
  COMPASS_DIRS,
  COMPASS_LABELS,
  endGrandSideTurn,
  executeFatedDuel,
  executeGrandTactic,
  getGrandAttackableTargets,
  getGrandEffectiveAp,
  getGrandReachableHexes,
  getMoraleTier,
  GRAND_MAX_ACTIVE_PER_SIDE,
  GRAND_MODE_LABELS,
  GRAND_TACTICS,
  isNavalMode,
  MORALE_TIER_LABELS,
  moveGrandUnit,
  runGrandAiTurn,
  type CompassDir,
  type GrandBattleState,
  type GrandCaptiveChoice,
  type GrandCell,
  type GrandTacticId,
  type GrandUnit,
} from '../engine/grandBattle';
import type { GameState } from '../types/game';
import { ACQUIRED_TRAIT_META } from '../engine/warProgression';
import { hexDistance, hexKey } from '../utils/hex';
import { playSfx } from '../utils/sound';
import { getUnitIconId, UNIT_ICON_ART } from '../utils/unitArt';
import {
  GrandBattleBoard25D,
  type BattleFx25D,
  type BoardCameraRequest,
} from './GrandBattleBoard25D';

export interface GrandBattleModalProps {
  gameState: GameState;
  initialBattle: GrandBattleState;
  onFinish: (
    finishedBattle: GrandBattleState,
    captiveChoices?: Record<string, GrandCaptiveChoice>
  ) => void;
  soundEnabled?: boolean;
}

const WIND_ANGLE: Record<CompassDir, number> = {
  E: 0,
  SE: 45,
  S: 90,
  SW: 135,
  W: 180,
  NW: 225,
  N: 270,
  NE: 315,
};

const MORALE_COLORS: Record<ReturnType<typeof getMoraleTier>, string> = {
  high: '#73e29a',
  normal: '#e3d0a0',
  shaken: '#f5c767',
  critical: '#f28b5b',
  routed: '#e05757',
};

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
  const [captiveChoices, setCaptiveChoices] = useState<Record<string, GrandCaptiveChoice>>({});
  const [cameraPreset, setCameraPreset] = useState<BoardCameraRequest | null>(null);
  const [fxList, setFxList] = useState<BattleFx25D[]>([]);
  const fxTimerRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      fxTimerRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const pushFx = (fx: Omit<BattleFx25D, 'id' | 'createdAt'>) => {
    const id = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: BattleFx25D = { ...fx, id, createdAt: performance.now() };
    setFxList((prev) => [...prev.slice(-10), entry]);
    const timer = window.setTimeout(() => {
      setFxList((prev) => prev.filter((item) => item.id !== id));
    }, 950);
    fxTimerRef.current.push(timer);
  };

  const triggerCamera = (mode: BoardCameraRequest['mode']) => {
    setCameraPreset({ mode, nonce: Date.now() + Math.random() });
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

  // 當輪到敵方 AI 行動時（包含敵方先手開戰），自動推進 AI 回合避免卡死在「敵軍行動」
  useEffect(() => {
    if (battle.phase !== 'ongoing' || battle.activeFactionId === playerFactionId) return;
    const prevBattle = battle;
    const timer = window.setTimeout(() => {
      const next = runGrandAiTurn(prevBattle, prevBattle.activeFactionId);
      checkOutcomeSfx(next, prevBattle.phase);
      setBattle(next);
      setNotice(null);
    }, 380);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle, playerFactionId, soundEnabled]);

  // 切換回玩家回合時，若目前選取的部隊已無效或非我方，自動選取我方第一支存活部隊
  useEffect(() => {
    if (!isPlayerTurn) return;
    const cur = selectedUnitId ? battle.units[selectedUnitId] : undefined;
    if (cur && cur.factionId === playerFactionId && cur.soldiers > 0 && !cur.escaped) return;
    const first = Object.values(battle.units).find(
      (u) => u.factionId === playerFactionId && u.soldiers > 0 && !u.escaped
    );
    if (first) setSelectedUnitId(first.id);
  }, [isPlayerTurn, battle.units, playerFactionId, selectedUnitId]);

  const handleCellClick = (cell: GrandCell) => {
    if (!isPlayerTurn) return;
    const key = hexKey(cell.col, cell.row);
    const occupant = unitByCoord.get(key);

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
        toCol: cell.col,
        toRow: cell.row,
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
          const isRanged = selectedUnit.category === 'archer' || selectedUnit.category === 'siege';
          const isCharge = selectedUnit.category === 'cavalry' && selectedUnit.movedHexes >= 3;
          playSfx(
            isCharge ? 'battle_charge' : isRanged ? 'battle_ranged' : 'battle_attack',
            soundEnabled
          );
          if (res.breakdown) {
            pushFx({
              fromCol: selectedUnit.col,
              fromRow: selectedUnit.row,
              toCol: cell.col,
              toRow: cell.row,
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
        playSfx(afterCell?.breached ? 'battle_breach' : 'battle_siege', soundEnabled);
        pushFx({
          fromCol: selectedUnit.col,
          fromRow: selectedUnit.row,
          toCol: cell.col,
          toRow: cell.row,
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
    const next = endGrandSideTurn(battle);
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
          position: 'relative',
        }}
      >
        {/* 頂部：回合、援軍時間軸、風向羅盤、3D 鏡頭控制 */}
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
              <span style={{ color: isPlayerTurn ? '#8be09e' : '#ffd280', fontWeight: 700 }}>
                {isPlayerTurn ? '我方行動' : '敵軍行動中…'}
              </span>{' '}
              ・ 場上 {activeCounts.atk}/{GRAND_MAX_ACTIVE_PER_SIDE} vs {activeCounts.def}/{GRAND_MAX_ACTIVE_PER_SIDE}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 190 }}>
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

          {/* 戰場視角切換 */}
          <div style={{ display: 'flex', gap: 4 }}>
            {(
              [
                ['overview', '全景'],
                ['focus', '聚焦部隊'],
                ['zoom_150', '放大 145%'],
              ] as Array<[BoardCameraRequest['mode'], string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => triggerCamera(mode)}
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  borderRadius: 5,
                  cursor: 'pointer',
                  background: 'rgba(255,255,255,0.08)',
                  color: '#e6d3ad',
                  border: '1px solid rgba(201,162,82,0.34)',
                  fontWeight: 600,
                }}
              >
                {label}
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

        {/* 中央：路線 B 電影級 2.5D 高清戰場＋右側情報欄 */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          <div style={{ flex: 1, position: 'relative', minWidth: 0, overflow: 'hidden' }}>
            <GrandBattleBoard25D
              battle={battle}
              playerFactionId={playerFactionId}
              selectedUnitId={selectedUnitId}
              reachable={reachable}
              attackableUnits={attackable.unitIds}
              attackableStructs={attackable.structKeys}
              activeTactic={activeTactic}
              factionColor={factionColor}
              fxList={fxList}
              cameraPresetRequest={cameraPreset}
              onCellClick={handleCellClick}
              onHoverUnitChange={setHoveredUnitId}
            />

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

          {/* 右側：部隊情報（同時顯示武將油畫頭像與 3D 兵種戰棋圖）＋戰況日誌 */}
          <div
            style={{
              width: 296,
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
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    {selectedGeneral?.portraitUrl && (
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
                    )}
                    <img
                      src={UNIT_ICON_ART[getUnitIconId(selectedUnit.unitType)]}
                      alt={selectedUnit.name}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 8,
                        objectFit: 'contain',
                        background: 'radial-gradient(circle, rgba(92,72,44,0.45) 0%, rgba(18,13,8,0.85) 100%)',
                        border: `1.5px solid rgba(235,198,108,0.55)`,
                        flexShrink: 0,
                      }}
                    />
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
                          pushFx({
                            toCol: enemyUnit.col,
                            toRow: enemyUnit.row,
                            text: res.tied
                              ? '平手！'
                              : res.capturedGeneralId
                                ? `生擒 ${res.loserName}！`
                                : `${res.winnerName} 勝！`,
                            color: '#ffe27a',
                            kind: 'text',
                          });
                          checkOutcomeSfx(res.battle, battle.phase);
                          setBattle(res.battle);
                          setNotice(
                            res.tied
                              ? '【宿命單挑】雙方大戰數十合不分勝負，各自收兵。'
                              : res.capturedGeneralId
                                ? `【宿命單挑】${res.winnerName} 生擒 ${res.loserName}！`
                                : `【宿命單挑】${res.winnerName} 擊退 ${res.loserName}！`
                          );
                        }}
                      >
                        ⚔️ 宿命單挑：{enemyUnit.generalName}
                      </button>
                    );
                  })()}
                </>
              ) : (
                <div style={{ color: '#9c8a6c' }}>點擊 3D 棋盤上的部隊查看狀態，懸停敵軍可預覽傷害。</div>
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
        {battle.phase !== 'ongoing' && (() => {
          const victoryCaptives =
            battle.phase === 'victory' && battle.winnerFactionId === playerFactionId
              ? collectGrandBattleCaptives(battle)
              : [];
          return (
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
                  width: 'min(520px, 92vw)',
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
                    marginBottom: 14,
                    fontSize: 12,
                    color: '#d8c5a0',
                  }}
                >
                  <div>攻方陣亡：{battle.stats.attackerKIA}</div>
                  <div>守方陣亡：{battle.stats.defenderKIA}</div>
                  <div>攻方傷兵：{battle.stats.attackerWounded}</div>
                  <div>守方傷兵：{battle.stats.defenderWounded}</div>
                </div>
                {victoryCaptives.length > 0 && (
                  <div
                    style={{
                      textAlign: 'left',
                      marginBottom: 16,
                      padding: 10,
                      borderRadius: 8,
                      background: 'rgba(0,0,0,0.32)',
                      border: '1px solid rgba(201,162,82,0.3)',
                      maxHeight: 180,
                      overflowY: 'auto',
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#f3d48c', marginBottom: 6 }}>
                      戰俘處置（共 {victoryCaptives.length} 人）
                    </div>
                    {victoryCaptives.map((cap) => {
                      const current = captiveChoices[cap.generalId] ?? 'release';
                      const choices: Array<{ id: GrandCaptiveChoice; label: string }> = [
                        { id: 'recruit', label: '登庸' },
                        { id: 'ransom', label: '贖金 +300' },
                        { id: 'release', label: '釋放' },
                        { id: 'execute', label: '處決' },
                      ];
                      return (
                        <div
                          key={cap.generalId}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '4px 0',
                            borderBottom: '1px solid rgba(255,255,255,0.06)',
                          }}
                        >
                          <span style={{ fontSize: 12, color: '#f5e6c8' }}>
                            {cap.generalName}
                            <span style={{ fontSize: 10, color: '#b7a17b', marginLeft: 6 }}>
                              {cap.source === 'duel' ? '單挑生擒' : '潰滅被俘'}
                            </span>
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {choices.map((ch) => (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  setCaptiveChoices((prev) => ({
                                    ...prev,
                                    [cap.generalId]: ch.id,
                                  }))
                                }
                                style={{
                                  padding: '2px 6px',
                                  fontSize: 11,
                                  borderRadius: 4,
                                  cursor: 'pointer',
                                  border:
                                    current === ch.id
                                      ? '1px solid #ffe494'
                                      : '1px solid rgba(255,255,255,0.2)',
                                  background:
                                    current === ch.id
                                      ? ch.id === 'execute'
                                        ? '#9e2e24'
                                        : '#c9a252'
                                      : 'rgba(255,255,255,0.06)',
                                  color: current === ch.id ? '#fff' : '#d8c5a0',
                                }}
                              >
                                {ch.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button
                  className="btn-primary"
                  onClick={() => onFinish(battle, victoryCaptives.length > 0 ? captiveChoices : undefined)}
                >
                  確認並返回大地圖
                </button>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
