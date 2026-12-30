import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getMoraleTier,
  GRAND_COLS,
  GRAND_ROWS,
  type GrandBattleState,
  type GrandCell,
  type GrandTacticId,
  type GrandTerrain,
  type GrandUnit,
} from '../engine/grandBattle';
import { hexKey } from '../utils/hex';
import { getUnitIconId, UNIT_ICON_ART } from '../utils/unitArt';
import { BATTLEFIELD_PROPS, getBattlefieldSceneUrl } from '../utils/battlefieldArt';

export interface BattleFx25D {
  id: string;
  fromCol?: number;
  fromRow?: number;
  toCol: number;
  toRow: number;
  text: string;
  color: string;
  kind: 'projectile' | 'fire' | 'text';
  createdAt: number;
}

export interface BoardCameraRequest {
  mode: 'overview' | 'focus' | 'zoom_150';
  nonce: number;
}

interface GrandBattleBoard25DProps {
  battle: GrandBattleState;
  playerFactionId: string;
  selectedUnitId: string | null;
  reachable: Map<string, number>;
  attackableUnits: Set<string>;
  attackableStructs: Set<string>;
  activeTactic: GrandTacticId | null;
  factionColor: (factionId: string) => string;
  fxList: BattleFx25D[];
  cameraPresetRequest?: BoardCameraRequest | null;
  onCellClick: (cell: GrandCell) => void;
  onHoverUnitChange: (unitId: string | null) => void;
}

/* ---------------- 1600×900 電影級大圖與 21×15 六角格網座標 ---------------- */
const SCENE_W = 1600;
const SCENE_H = 900;
const HEX_RX = 42;
const HEX_RY = 34;
const SQRT3 = Math.sqrt(3);

// 計算使 21×15 格網精準置中於 1600×900 的起始偏移
const GRID_MIN_X = -HEX_RX;
const GRID_MAX_X = HEX_RX * SQRT3 * (GRAND_COLS - 0.5) + HEX_RX;
const GRID_MIN_Y = -HEX_RY;
const GRID_MAX_Y = HEX_RY * 1.5 * (GRAND_ROWS - 1) + HEX_RY;
const OFFSET_X = (SCENE_W - (GRID_MAX_X - GRID_MIN_X)) / 2 - GRID_MIN_X;
const OFFSET_Y = (SCENE_H - (GRID_MAX_Y - GRID_MIN_Y)) / 2 - GRID_MIN_Y;

const FACING_ANGLES_RAD: Record<GrandUnit['facing'], number> = {
  0: 0, // E
  1: -Math.PI / 3, // NE
  2: (-2 * Math.PI) / 3, // NW
  3: Math.PI, // W
  4: (2 * Math.PI) / 3, // SW
  5: Math.PI / 3, // SE
};

const TERRAIN_LABELS: Record<GrandTerrain, string> = {
  plains: '平原',
  hill: '丘陵（防+12%）',
  highland: '高地（居高優勢）',
  forest: '樹林（防+18%）',
  marsh: '濕地沼澤（降速）',
  river: '河道（水軍）',
  ford: '淺灘渡口',
  bridge: '渡橋',
  moat: '護城河',
  wall: '城牆（防+30%）',
  gate: '城門',
  tower: '箭塔',
  granary: '軍糧倉',
  keep: '主城本丸',
  courtyard: '城內校場',
  ocean: '海域（水軍）',
  shoal: '淺水灘',
  reef: '暗礁',
  island: '海島',
  beach: '沙灘',
};

const MORALE_COLORS: Record<ReturnType<typeof getMoraleTier>, string> = {
  high: '#73e29a',
  normal: '#e3d0a0',
  shaken: '#f5c767',
  critical: '#f28b5b',
  routed: '#e05757',
};

function hexCenter(col: number, row: number): { x: number; y: number } {
  return {
    x: OFFSET_X + HEX_RX * SQRT3 * (col + 0.5 * (row & 1)),
    y: OFFSET_Y + HEX_RY * 1.5 * row,
  };
}

function hexPoints(cx: number, cy: number, rx = HEX_RX - 0.5, ry = HEX_RY - 0.5): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + rx * Math.cos(a)).toFixed(1)},${(cy + ry * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export const GrandBattleBoard25D: React.FC<GrandBattleBoard25DProps> = ({
  battle,
  playerFactionId,
  selectedUnitId,
  reachable,
  attackableUnits,
  attackableStructs,
  activeTactic,
  factionColor,
  fxList,
  cameraPresetRequest,
  onCellClick,
  onHoverUnitChange,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverCellKey, setHoverCellKey] = useState<string | null>(null);
  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; ox: number; oy: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    ox: 0,
    oy: 0,
  });

  const sceneUrl = getBattlefieldSceneUrl(battle.mode, battle.cityScale);

  const unitByCoord = useMemo(() => {
    const m = new Map<string, GrandUnit>();
    for (const u of Object.values(battle.units)) {
      if (u.soldiers > 0 && !u.escaped) m.set(hexKey(u.col, u.row), u);
    }
    return m;
  }, [battle.units]);

  const livingUnits = useMemo(
    () =>
      Object.values(battle.units)
        .filter((u) => u.soldiers > 0 && !u.escaped)
        .sort((a, b) => a.row - b.row || a.col - b.col),
    [battle.units]
  );

  // 鏡頭預設切換
  useEffect(() => {
    if (!cameraPresetRequest) return;
    if (cameraPresetRequest.mode === 'overview') {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } else if (cameraPresetRequest.mode === 'zoom_150') {
      setZoom(1.45);
    } else if (cameraPresetRequest.mode === 'focus') {
      const u = selectedUnitId ? battle.units[selectedUnitId] : undefined;
      if (u) {
        const c = hexCenter(u.col, u.row);
        const targetZoom = 1.65;
        const wrap = wrapRef.current;
        const cw = wrap?.clientWidth ?? 1100;
        const ch = wrap?.clientHeight ?? 650;
        const dx = (0.5 - c.x / SCENE_W) * cw * targetZoom;
        const dy = (0.5 - c.y / SCENE_H) * ch * targetZoom;
        setZoom(targetZoom);
        setPan({
          x: Math.max(-cw * 0.45, Math.min(cw * 0.45, dx)),
          y: Math.max(-ch * 0.45, Math.min(ch * 0.45, dy)),
        });
      } else {
        setZoom(1.45);
      }
    }
  }, [cameraPresetRequest, selectedUnitId, battle.units]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => {
      const next = Math.max(1, Math.min(2.2, z * (e.deltaY > 0 ? 0.9 : 1.12)));
      if (next <= 1.01) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || zoom <= 1.01) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      ox: pan.x,
      oy: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 5) d.moved = true;
    const wrap = wrapRef.current;
    const maxX = (wrap?.clientWidth ?? 1100) * (zoom - 1) * 0.52;
    const maxY = (wrap?.clientHeight ?? 650) * (zoom - 1) * 0.52;
    setPan({
      x: Math.max(-maxX, Math.min(maxX, d.ox + dx)),
      y: Math.max(-maxY, Math.min(maxY, d.oy + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const hoveredCell = useMemo(() => {
    if (!hoverCellKey) return null;
    const [c, r] = hoverCellKey.split(',').map(Number);
    return battle.cells[r]?.[c] ?? null;
  }, [hoverCellKey, battle.cells]);

  return (
    <div
      ref={wrapRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        background: '#1c1812',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: zoom > 1.01 ? 'grab' : 'default',
        userSelect: 'none',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: 'center center',
          transition: dragRef.current.active ? 'none' : 'transform 0.2s ease-out',
        }}
      >
        <svg
          viewBox={`0 0 ${SCENE_W} ${SCENE_H}`}
          preserveAspectRatio="xMidYMid slice"
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            boxShadow: '0 0 60px rgba(0,0,0,0.65)',
          }}
        >
          <defs>
            <radialGradient id="gb25-vignette" cx="50%" cy="50%" r="65%">
              <stop offset="68%" stopColor="rgba(0,0,0,0)" />
              <stop offset="100%" stopColor="rgba(18,13,8,0.28)" />
            </radialGradient>
            <filter id="gb25-unit-shadow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="rgba(10,8,4,0.72)" />
            </filter>
            <filter id="gb25-atk-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="rgba(255,86,66,0.95)" />
            </filter>
          </defs>

          {/* 1. 電影級 Style 1 寫實戰場大圖底層 */}
          <image
            href={sceneUrl}
            x={0}
            y={0}
            width={SCENE_W}
            height={SCENE_H}
            preserveAspectRatio="xMidYMid slice"
          />
          <rect x={0} y={0} width={SCENE_W} height={SCENE_H} fill="url(#gb25-vignette)" pointerEvents="none" />

          {/* 2. 輕盈半透明 21×15 戰術六角格網 */}
          {battle.cells.map((row) =>
            row.map((cell) => {
              const { x: cx, y: cy } = hexCenter(cell.col, cell.row);
              const key = hexKey(cell.col, cell.row);
              const isReach = reachable.has(key);
              const isAtkStruct = attackableStructs.has(key);
              const occupant = unitByCoord.get(key);
              const isAtkUnit = Boolean(occupant && attackableUnits.has(occupant.id));
              const isSelected = Boolean(occupant && occupant.id === selectedUnitId);
              const isHover = hoverCellKey === key;

              const fill = isAtkUnit || isAtkStruct
                ? 'rgba(255, 84, 62, 0.28)'
                : isReach
                  ? 'rgba(84, 194, 255, 0.24)'
                  : isSelected
                    ? 'rgba(255, 224, 118, 0.22)'
                    : isHover
                      ? 'rgba(255, 248, 220, 0.14)'
                      : 'transparent';

              const stroke = isSelected
                ? '#ffe985'
                : isAtkUnit || isAtkStruct
                  ? '#ff6b57'
                  : isReach
                    ? 'rgba(135, 218, 255, 0.85)'
                    : isHover
                      ? 'rgba(255, 245, 200, 0.72)'
                      : activeTactic
                        ? 'rgba(255, 214, 120, 0.36)'
                        : 'rgba(255, 246, 214, 0.20)';

              const sw = isSelected || isAtkUnit || isAtkStruct ? 3.0 : isReach || isHover ? 2.0 : 0.85;

              return (
                <g
                  key={key}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    if (dragRef.current.moved) return;
                    onCellClick(cell);
                  }}
                  onMouseEnter={() => {
                    setHoverCellKey(key);
                    onHoverUnitChange(occupant?.id ?? null);
                  }}
                  onMouseLeave={() => {
                    setHoverCellKey((cur) => (cur === key ? null : cur));
                    onHoverUnitChange(null);
                  }}
                >
                  <polygon points={hexPoints(cx, cy)} fill={fill} stroke={stroke} strokeWidth={sw} />

                  {/* 破城殘垣疊層 */}
                  {cell.breached && (
                    <g pointerEvents="none">
                      <ellipse cx={cx} cy={cy + 6} rx={30} ry={16} fill="rgba(28,18,12,0.52)" />
                      <image
                        href={BATTLEFIELD_PROPS.breached_rubble}
                        x={cx - 34}
                        y={cy - 30}
                        width={68}
                        height={54}
                        preserveAspectRatio="xMidYMax meet"
                      />
                    </g>
                  )}

                  {/* 守城旗幟（箭塔與主城本丸，不遮擋建築本體） */}
                  {!cell.breached && (cell.terrain === 'tower' || cell.terrain === 'keep') && (
                    <g pointerEvents="none">
                      <line x1={cx} y1={cy - 18} x2={cx} y2={cy - 38} stroke="#f0cf7b" strokeWidth={2.0} />
                      <polygon
                        points={`${cx},${cy - 38} ${cx + 18},${cy - 32} ${cx},${cy - 26}`}
                        fill={factionColor(cell.ownerFactionId ?? battle.defenderFactionId)}
                        stroke="rgba(255,244,210,0.7)"
                        strokeWidth={0.8}
                      />
                    </g>
                  )}

                  {/* 城防血條：滿血隱藏！僅受損或可攻擊時顯示 */}
                  {cell.structureMaxHp > 0 &&
                    !cell.breached &&
                    (cell.structureHp < cell.structureMaxHp || isAtkStruct) && (
                      <g pointerEvents="none">
                        <rect
                          x={cx - 24}
                          y={cy - 24}
                          width={48}
                          height={6}
                          rx={3}
                          fill="rgba(16,11,6,0.9)"
                          stroke="rgba(255,230,165,0.45)"
                          strokeWidth={0.6}
                        />
                        <rect
                          x={cx - 23}
                          y={cy - 23}
                          width={Math.max(3, (46 * cell.structureHp) / cell.structureMaxHp)}
                          height={4}
                          rx={2}
                          fill={cell.structureHp < cell.structureMaxHp * 0.4 ? '#ff6452' : '#f2c860'}
                        />
                      </g>
                    )}

                  {/* 火焰燃燒特效 */}
                  {cell.fireTurns > 0 && (
                    <g pointerEvents="none">
                      <path
                        d={`M ${cx - 14} ${cy + 4} Q ${cx - 18} ${cy - 18} ${cx - 4} ${cy - 30} Q ${cx + 2} ${cy - 14} ${cx + 10} ${cy - 26} Q ${cx + 22} ${cy - 8} ${cx + 14} ${cy + 6} Z`}
                        fill="rgba(255,112,24,0.86)"
                      />
                      <path
                        d={`M ${cx - 7} ${cy + 4} Q ${cx - 5} ${cy - 10} ${cx + 1} ${cy - 18} Q ${cx + 9} ${cy - 8} ${cx + 6} ${cy + 4} Z`}
                        fill="rgba(255,234,112,0.92)"
                      />
                    </g>
                  )}
                </g>
              );
            })
          )}

          {/* 3. 「方案 C」多兵士 2.5D 軍陣部隊（支援平滑滑移） */}
          {livingUnits.map((u) => {
            const { x: cx, y: cy } = hexCenter(u.col, u.row);
            const iconId = getUnitIconId(u.unitType);
            const spriteUrl = UNIT_ICON_ART[iconId];
            const fColor = factionColor(u.factionId);
            const isSel = u.id === selectedUnitId;
            const isAtk = attackableUnits.has(u.id);
            const moraleColor = MORALE_COLORS[getMoraleTier(u.morale)];
            const ratio = u.soldiers / Math.max(1, u.maxSoldiers);
            const squadCount = ratio > 0.65 ? 4 : ratio > 0.35 ? 3 : ratio > 0.12 ? 2 : 1;

            const angleRad = FACING_ANGLES_RAD[u.facing];
            const fx = Math.cos(angleRad);
            const fy = Math.sin(angleRad) * 0.72;
            const rx = -Math.sin(angleRad);
            const ry = Math.cos(angleRad) * 0.72;

            // 隨行士兵隊形（主將最大居中，小兵在兩翼與後方）
            const wingOffsets = [
              { ox: -fx * 15 + rx * 20, oy: -fy * 12 + ry * 14, size: 38 },
              { ox: -fx * 15 - rx * 20, oy: -fy * 12 - ry * 14, size: 38 },
              { ox: -fx * 22, oy: -fy * 16 - 4, size: 34 },
            ];

            const shortName = u.generalName.length > 3 ? u.generalName.slice(0, 3) : u.generalName;
            const troopText = u.soldiers >= 1000 ? `${(u.soldiers / 1000).toFixed(1)}千` : `${u.soldiers}`;
            const statusChar = u.routed ? '潰' : u.confusedTurns > 0 ? '混' : u.synergyBuff ? '連' : null;
            const isPlayerUnit = u.factionId === playerFactionId;

            return (
              <g
                key={u.id}
                pointerEvents="none"
                style={{
                  transform: `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`,
                  transition: 'transform 0.28s ease-out',
                  opacity: u.acted ? 0.78 : 1,
                }}
              >
                {/* 軍陣落地軟陰影 */}
                <ellipse cx={0} cy={12} rx={30} ry={15} fill="rgba(12,10,6,0.48)" />
                {/* 勢力色立體圓盤底座 */}
                <ellipse
                  cx={0}
                  cy={9}
                  rx={26}
                  ry={13}
                  fill={fColor}
                  stroke={isSel ? '#fff08a' : isAtk ? '#ff6452' : u.isCommander ? '#ffd86b' : '#241a10'}
                  strokeWidth={isSel || isAtk ? 3.6 : u.isCommander ? 2.6 : 1.8}
                />
                <ellipse cx={0} cy={6.5} rx={22} ry={10.5} fill="rgba(255,255,255,0.16)" />

                {/* 朝向金色指示箭點 */}
                <circle
                  cx={fx * 26}
                  cy={8 + fy * 16}
                  r={4.2}
                  fill="#ffe985"
                  stroke="#1c140c"
                  strokeWidth={1.3}
                />

                {/* 隨行軍陣士兵（依兵力比例減員） */}
                {wingOffsets.slice(0, squadCount - 1).map((w, idx) => (
                  <image
                    key={idx}
                    href={spriteUrl}
                    x={w.ox - w.size / 2}
                    y={w.oy - w.size + 10}
                    width={w.size}
                    height={w.size}
                    preserveAspectRatio="xMidYMax meet"
                    opacity={0.94}
                    filter="url(#gb25-unit-shadow)"
                  />
                ))}

                {/* 居中領軍主將戰棋雕像 */}
                <image
                  href={spriteUrl}
                  x={-33}
                  y={-56}
                  width={66}
                  height={66}
                  preserveAspectRatio="xMidYMax meet"
                  filter={isAtk ? 'url(#gb25-atk-glow)' : 'url(#gb25-unit-shadow)'}
                />

                {/* 緊湊底部名牌（不擋住雕像本體） */}
                <rect
                  x={-34}
                  y={10}
                  width={68}
                  height={20}
                  rx={5}
                  fill="rgba(16,12,8,0.90)"
                  stroke={isSel ? '#ffe985' : isPlayerUnit ? fColor : '#e2775e'}
                  strokeWidth={isSel ? 1.5 : 1.1}
                />
                <text
                  x={-30}
                  y={21}
                  textAnchor="start"
                  fontSize={10.2}
                  fontWeight={800}
                  fill="#fff5dc"
                >
                  {shortName}
                </text>
                <text
                  x={30}
                  y={21}
                  textAnchor="end"
                  fontSize={9.6}
                  fontWeight={700}
                  fill="#ffd980"
                >
                  {troopText}
                </text>
                {/* 底部士氣細色條 */}
                <rect x={-31} y={25.5} width={62} height={3} rx={1.5} fill="rgba(255,255,255,0.18)" />
                <rect
                  x={-31}
                  y={25.5}
                  width={Math.max(3, (62 * Math.min(100, u.morale)) / 100)}
                  height={3}
                  rx={1.5}
                  fill={moraleColor}
                />

                {/* 狀態小章 */}
                {statusChar && (
                  <g>
                    <rect
                      x={19}
                      y={-42}
                      width={18}
                      height={16}
                      rx={4}
                      fill={u.routed ? '#c93c3c' : u.confusedTurns > 0 ? '#d98a36' : '#359c5b'}
                      stroke="#fff3d1"
                      strokeWidth={0.8}
                    />
                    <text
                      x={28}
                      y={-30.5}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={800}
                      fill="#fff"
                    >
                      {statusChar}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* 4. 拋物線投射物與浮動傷害文字 */}
          {fxList.map((fx) => {
            const dst = hexCenter(fx.toCol, fx.toRow);
            const hasFrom = typeof fx.fromCol === 'number' && typeof fx.fromRow === 'number';
            const src = hasFrom ? hexCenter(fx.fromCol!, fx.fromRow!) : null;
            return (
              <g key={fx.id} pointerEvents="none">
                {fx.kind === 'projectile' && src && (
                  <path
                    d={`M ${src.x} ${src.y - 16} Q ${(src.x + dst.x) / 2} ${Math.min(src.y, dst.y) - 82} ${dst.x} ${dst.y - 16}`}
                    fill="none"
                    stroke="#ffe996"
                    strokeWidth={3.5}
                    strokeDasharray="10 6"
                    opacity={0.94}
                  />
                )}
                <text
                  x={dst.x}
                  y={dst.y - 46}
                  textAnchor="middle"
                  fontSize={22}
                  fontWeight={900}
                  fill={fx.color}
                  stroke="#140c06"
                  strokeWidth={5}
                  paintOrder="stroke"
                >
                  {fx.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 左下角：操作提示＋即時懸停地形資訊 */}
      <div
        style={{
          position: 'absolute',
          left: 12,
          bottom: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            padding: '4px 10px',
            borderRadius: 999,
            background: 'rgba(18, 13, 8, 0.78)',
            border: '1px solid rgba(201,162,82,0.34)',
            fontSize: 11,
            color: '#e0cda3',
          }}
        >
          左鍵點選移動／攻擊・滾輪縮放（{Math.round(zoom * 100)}%）
          {zoom > 1.01 ? '・拖曳平移' : ''}
        </div>
        {hoveredCell && (
          <div
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: 'rgba(28, 20, 12, 0.88)',
              border: '1px solid rgba(235,198,108,0.52)',
              fontSize: 11,
              color: '#ffe8a8',
              fontWeight: 700,
            }}
          >
            {hoveredCell.breached ? '斷垣破口' : TERRAIN_LABELS[hoveredCell.terrain]}
            {hoveredCell.elevation > 0 ? ` · 高低+${hoveredCell.elevation}` : ''}
            {hoveredCell.structureMaxHp > 0 && !hoveredCell.breached
              ? ` · HP ${hoveredCell.structureHp}/${hoveredCell.structureMaxHp}`
              : ''}
          </div>
        )}
      </div>
    </div>
  );
};
