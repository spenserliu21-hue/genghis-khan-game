import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  getMoraleTier,
  GRAND_COLS,
  GRAND_ROWS,
  isNavalMode,
  type GrandBattleState,
  type GrandCell,
  type GrandTacticId,
  type GrandTerrain,
  type GrandUnit,
} from '../engine/grandBattle';
import { getNeighbors, hexKey } from '../utils/hex';
import { getUnitIconId, UNIT_ICON_ART } from '../utils/unitArt';
import {
  BATTLEFIELD_TEXTURES,
  GOLDEN_HOUR_SIDE_COLORS,
  TERRAIN_TO_TEXTURE,
  type BattlefieldTextureId,
} from '../utils/battlefieldArt';

export interface BattleFx3D {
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

export interface CameraPresetRequest {
  mode: 'overview' | 'closeup' | 'rotate_left' | 'rotate_right';
  nonce: number;
}

interface GrandBattleCanvas3DProps {
  battle: GrandBattleState;
  playerFactionId: string;
  selectedUnitId: string | null;
  reachable: Map<string, number>;
  attackableUnits: Set<string>;
  attackableStructs: Set<string>;
  activeTactic: GrandTacticId | null;
  factionColor: (factionId: string) => string;
  fxList: BattleFx3D[];
  cameraPresetRequest?: CameraPresetRequest | null;
  onCellClick: (cell: GrandCell) => void;
  onHoverUnitChange: (unitId: string | null) => void;
}

/* ---------------- 3D pointy-top 六角格座標常數 ---------------- */
const HEX_R = 1.0;
const SQRT3 = Math.sqrt(3);
const BOARD_W = GRAND_COLS * SQRT3 * HEX_R;
const BOARD_D = GRAND_ROWS * 1.5 * HEX_R;
const BOARD_CX = ((GRAND_COLS - 1 + 0.5) * SQRT3 * HEX_R) / 2;
const BOARD_CZ = ((GRAND_ROWS - 1) * 1.5 * HEX_R) / 2;
const BASE_FLOOR_Y = -0.82;

const FACING_ANGLES_RAD: Record<GrandUnit['facing'], number> = {
  0: 0, // E
  1: -Math.PI / 3, // NE
  2: (-2 * Math.PI) / 3, // NW
  3: Math.PI, // W
  4: (2 * Math.PI) / 3, // SW
  5: Math.PI / 3, // SE
};

const MORALE_HEX: Record<ReturnType<typeof getMoraleTier>, string> = {
  high: '#73e29a',
  normal: '#e3d0a0',
  shaken: '#f5c767',
  critical: '#f28b5b',
  routed: '#e05757',
};

function hexToWorld(col: number, row: number): { x: number; z: number } {
  const x = HEX_R * SQRT3 * (col + 0.5 * (row & 1)) - BOARD_CX;
  const z = HEX_R * 1.5 * row - BOARD_CZ;
  return { x, z };
}

/** 確定性偽亂數（讓每格樹木／民居／岩塊長相不同但穩定不閃爍） */
function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function getTerrainSurfaceY(terrain: GrandTerrain, elevation: number, breached: boolean): number {
  if (breached) return 0.14;
  switch (terrain) {
    case 'ocean':
      return -0.34;
    case 'shoal':
    case 'river':
    case 'moat':
    case 'ford':
      return -0.22;
    case 'reef':
      return -0.18;
    case 'bridge':
      return -0.05;
    case 'hill':
    case 'island':
      return Math.max(0.4, 0.34 + elevation * 0.2);
    case 'highland':
      return Math.max(0.86, 0.68 + elevation * 0.24);
    case 'wall':
    case 'gate':
      return 0.22;
    case 'tower':
      return 0.24;
    case 'keep':
      return 0.26;
    case 'granary':
    case 'courtyard':
      return 0.18;
    default:
      return elevation * 0.22;
  }
}

function isFortCell(cell: GrandCell | undefined): boolean {
  if (!cell || cell.breached) return false;
  return cell.terrain === 'wall' || cell.terrain === 'gate' || cell.terrain === 'tower';
}

function createPointyHexTopGeometry(
  radius: number,
  worldX: number,
  worldZ: number,
  uvScale = 6.8
): THREE.BufferGeometry {
  const shapePts: THREE.Vector3[] = [new THREE.Vector3(0, 0, 0)];
  const uvs: number[] = [worldX / uvScale, worldZ / uvScale];
  for (let i = 0; i <= 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const vx = radius * Math.cos(angle);
    const vz = radius * Math.sin(angle);
    shapePts.push(new THREE.Vector3(vx, 0, vz));
    uvs.push((worldX + vx) / uvScale, (worldZ + vz) / uvScale);
  }
  const positions: number[] = [];
  const uvArr: number[] = [];
  for (let i = 1; i <= 6; i++) {
    const p0 = shapePts[0];
    const p1 = shapePts[i + 1];
    const p2 = shapePts[i];
    positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    uvArr.push(
      uvs[0],
      uvs[1],
      uvs[(i + 1) * 2],
      uvs[(i + 1) * 2 + 1],
      uvs[i * 2],
      uvs[i * 2 + 1]
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.computeVertexNormals();
  return geo;
}

function createHexBorderGeometry(radius: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(new THREE.Vector3(radius * Math.cos(angle), 0, radius * Math.sin(angle)));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createHexRingMeshGeometry(innerR: number, outerR: number): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a0 = (Math.PI / 180) * (60 * i - 30);
    const a1 = (Math.PI / 180) * (60 * ((i + 1) % 6) - 30);
    const ix0 = innerR * Math.cos(a0);
    const iz0 = innerR * Math.sin(a0);
    const ox0 = outerR * Math.cos(a0);
    const oz0 = outerR * Math.sin(a0);
    const ix1 = innerR * Math.cos(a1);
    const iz1 = innerR * Math.sin(a1);
    const ox1 = outerR * Math.cos(a1);
    const oz1 = outerR * Math.sin(a1);
    positions.push(ix0, 0, iz0, ox1, 0, oz1, ox0, 0, oz0);
    positions.push(ix0, 0, iz0, ix1, 0, iz1, ox1, 0, oz1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 晴朗日光黃金時刻天空穹頂漸層紋理 */
function createSkyDomeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#3e73ab');
  grad.addColorStop(0.26, '#7baed4');
  grad.addColorStop(0.45, '#d5e3e8');
  grad.addColorStop(0.52, '#f5d9a1');
  grad.addColorStop(0.58, '#c7b886');
  grad.addColorStop(1.0, '#6d7042');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // 左上方柔和暖金太陽光暈
  const sunGlow = ctx.createRadialGradient(135, 228, 6, 135, 228, 130);
  sunGlow.addColorStop(0.0, 'rgba(255, 248, 212, 0.92)');
  sunGlow.addColorStop(0.25, 'rgba(255, 228, 158, 0.42)');
  sunGlow.addColorStop(1.0, 'rgba(255, 220, 140, 0.0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 100, 300, 260);

  // 淡薄高空雲帶
  ctx.fillStyle = 'rgba(255, 248, 232, 0.24)';
  for (let i = 0; i < 12; i++) {
    const cx = hash01(i * 3.1) * 512;
    const cy = 155 + hash01(i * 7.7) * 90;
    const rx = 45 + hash01(i * 5.3) * 65;
    const ry = 8 + hash01(i * 2.9) * 12;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 遠景草原／海洋大尺度漸層紋理，消除重複拼接感 */
function createVistaTexture(naval: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  if (naval) {
    const grad = ctx.createRadialGradient(512, 512, 80, 512, 512, 560);
    grad.addColorStop(0.0, '#3e84a3');
    grad.addColorStop(0.55, '#2b6b8f');
    grad.addColorStop(1.0, '#225375');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 420; i++) {
      const x = hash01(i * 1.7) * 1024;
      const y = hash01(i * 2.3) * 1024;
      ctx.fillStyle = 'rgba(215, 244, 255, 0.08)';
      ctx.beginPath();
      ctx.ellipse(x, y, 16 + hash01(i * 4.1) * 32, 3, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = '#758246';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 180; i++) {
      const x = hash01(i * 1.9) * 1024;
      const y = hash01(i * 3.7) * 1024;
      const rad = 45 + hash01(i * 5.1) * 130;
      const palette = [
        'rgba(108, 128, 62, 0.34)',
        'rgba(156, 142, 76, 0.30)',
        'rgba(82, 104, 52, 0.28)',
        'rgba(176, 152, 92, 0.24)',
        'rgba(62, 82, 42, 0.22)',
      ];
      ctx.fillStyle = palette[i % palette.length];
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 瘦身精巧名牌（將名＋兵力＋士氣條＋狀態章），大幅減少多軍相鄰重疊 */
function createUnitBadgeTexture(
  generalName: string,
  soldiers: number,
  morale: number,
  factionColor: string,
  statusChar: string | null,
  isCommander: boolean
): THREE.CanvasTexture {
  const w = 192;
  const h = 54;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 11);
  ctx.fillStyle = 'rgba(18, 13, 8, 0.88)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = isCommander ? '#ffd86b' : factionColor;
  ctx.stroke();

  // 左側勢力色條
  ctx.fillStyle = factionColor;
  ctx.beginPath();
  ctx.roundRect(8, 9, 7, h - 18, 3);
  ctx.fill();

  const shortName = generalName.length > 3 ? generalName.slice(0, 3) : generalName;
  const troopText = soldiers >= 1000 ? `${(soldiers / 1000).toFixed(1)}千` : `${soldiers}`;

  ctx.font = '800 20px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
  ctx.fillStyle = '#fff5dc';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(shortName, 20, 22);

  ctx.font = '700 17px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
  ctx.fillStyle = '#ffd980';
  ctx.textAlign = 'right';
  ctx.fillText(troopText, w - 13, 22);

  // 士氣細條
  const barX = 20;
  const barY = 36;
  const barW = statusChar ? w - 58 : w - 33;
  const barH = 7;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 3.5);
  ctx.fill();

  const pct = Math.max(0.04, Math.min(1, morale / 100));
  ctx.fillStyle = MORALE_HEX[getMoraleTier(morale)];
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW * pct, barH, 3.5);
  ctx.fill();

  if (statusChar) {
    const bx = w - 31;
    const by = 32;
    ctx.fillStyle = statusChar === '潰' ? '#c93c3c' : statusChar === '混' ? '#d98a36' : '#359c5b';
    ctx.beginPath();
    ctx.roundRect(bx, by, 20, 15, 4);
    ctx.fill();
    ctx.font = '800 11px "Microsoft JhengHei", sans-serif';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusChar, bx + 10, by + 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFloatingTextTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '900 32px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(12, 8, 4, 0.92)';
  ctx.strokeText(text, 128, 32);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStructHpTexture(ratio: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 18;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(18, 13, 8, 0.90)';
  ctx.beginPath();
  ctx.roundRect(2, 2, 124, 14, 6);
  ctx.fill();
  ctx.fillStyle = ratio < 0.4 ? '#f26a5a' : '#f0c869';
  ctx.beginPath();
  ctx.roundRect(5, 5, Math.max(4, 118 * Math.min(1, Math.max(0, ratio))), 8, 3.5);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function disposeGroup(group: THREE.Group, preserveTextures?: Set<THREE.Texture>): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.LineLoop | THREE.Sprite;
    if ((mesh as THREE.Mesh).geometry) {
      const geo = (mesh as THREE.Mesh).geometry;
      if (!geo.userData?.shared) geo.dispose();
    }
    const mat = (mesh as THREE.Mesh).material;
    if (!mat) return;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      if (m.userData?.shared) continue;
      const tex = (m as THREE.SpriteMaterial).map;
      if (tex && !tex.userData?.shared && (!preserveTextures || !preserveTextures.has(tex))) {
        tex.dispose();
      }
      m.dispose();
    }
  });
  group.clear();
}

export const GrandBattleCanvas3D: React.FC<GrandBattleCanvas3DProps> = ({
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
  const containerRef = useRef<HTMLDivElement | null>(null);

  const callbacksRef = useRef({ onCellClick, onHoverUnitChange, factionColor });
  callbacksRef.current = { onCellClick, onHoverUnitChange, factionColor };

  const battleRef = useRef(battle);
  battleRef.current = battle;

  const rebuildStaticRef = useRef<(() => void) | null>(null);
  const rebuildDynamicRef = useRef<(() => void) | null>(null);

  const sceneStateRef = useRef<{
    scene: THREE.Scene;
    vistaGroup: THREE.Group;
    staticGroup: THREE.Group;
    highlightGroup: THREE.Group;
    fortGroup: THREE.Group;
    unitGroup: THREE.Group;
    fxGroup: THREE.Group;
    pickables: THREE.Object3D[];
    staticPickables: THREE.Object3D[];
    texTerrain: Map<BattlefieldTextureId, THREE.Texture>;
    texUnits: Map<string, THREE.Texture>;
    allSharedTex: Set<THREE.Texture>;
    unitPosAnim: Map<
      string,
      { fromX: number; fromY: number; fromZ: number; toX: number; toY: number; toZ: number; startedAt: number }
    >;
    unitNodeMap: Map<string, THREE.Group>;
    flameCones: THREE.Mesh[];
    flags: THREE.Mesh[];
    pulseRings: THREE.Mesh[];
    hoverMesh: THREE.LineLoop;
    sharedGeos: THREE.BufferGeometry[];
    hexBorderGeo: THREE.BufferGeometry;
    reachRingGeo: THREE.BufferGeometry;
    selectRingGeo: THREE.BufferGeometry;
    targetX: number;
    targetZ: number;
    yaw: number;
    pitch: number;
    dist: number;
    overviewDist: number;
    camera: THREE.PerspectiveCamera;
    fxCreated: Map<string, { group: THREE.Group; fx: BattleFx3D }>;
  } | null>(null);

  const dynamicPropsRef = useRef({
    battle,
    playerFactionId,
    selectedUnitId,
    reachable,
    attackableUnits,
    attackableStructs,
    activeTactic,
    fxList,
  });
  dynamicPropsRef.current = {
    battle,
    playerFactionId,
    selectedUnitId,
    reachable,
    attackableUnits,
    attackableStructs,
    activeTactic,
    fxList,
  };

  // 初始化 Three.js WebGL 場景（只建立一次）
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#8cb5d4');
    scene.fog = new THREE.FogExp2('#cfc5a4', 0.0072);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 220);

    // 日光黃金時刻光照（晴朗明亮、陰影通透不發黑）
    const hemi = new THREE.HemisphereLight('#dceeff', '#877249', 1.05);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff0c8', 1.75);
    sun.position.set(-26, 32, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 96;
    sun.shadow.camera.left = -28;
    sun.shadow.camera.right = 28;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const fill = new THREE.DirectionalLight('#a8d4ff', 0.45);
    fill.position.set(24, 15, -20);
    scene.add(fill);

    // 天空穹頂球
    const skyTex = createSkyDomeTexture();
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(130, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    scene.add(skyDome);

    const vistaGroup = new THREE.Group();
    const staticGroup = new THREE.Group();
    const highlightGroup = new THREE.Group();
    const fortGroup = new THREE.Group();
    const unitGroup = new THREE.Group();
    const fxGroup = new THREE.Group();
    scene.add(vistaGroup, staticGroup, highlightGroup, fortGroup, unitGroup, fxGroup);

    const hexBorderGeo = createHexBorderGeometry(HEX_R * 0.992);
    hexBorderGeo.userData.shared = true;
    const reachRingGeo = createHexRingMeshGeometry(HEX_R * 0.72, HEX_R * 0.93);
    reachRingGeo.userData.shared = true;
    const selectRingGeo = createHexRingMeshGeometry(HEX_R * 0.78, HEX_R * 0.98);
    selectRingGeo.userData.shared = true;

    const hoverMat = new THREE.LineBasicMaterial({
      color: '#fff4c8',
      transparent: true,
      opacity: 0.92,
    });
    const hoverMesh = new THREE.LineLoop(hexBorderGeo, hoverMat);
    hoverMesh.visible = false;
    hoverMesh.renderOrder = 10;
    scene.add(hoverMesh);

    const calcOverviewDist = (w: number, h: number) => {
      const aspect = Math.max(0.8, w / Math.max(1, h));
      const boardW = BOARD_W + 2.4;
      const boardD = BOARD_D + 3.0;
      const vFov = (40 * Math.PI) / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      const dForW = boardW / 2 / Math.tan(hFov / 2);
      const dForD = (boardD * 0.85) / 2 / Math.tan(vFov / 2);
      return Math.max(22, Math.min(48, Math.max(dForW, dForD) * 1.02));
    };
    const overviewDist = calcOverviewDist(width, height);

    const texTerrain = new Map<BattlefieldTextureId, THREE.Texture>();
    const texUnits = new Map<string, THREE.Texture>();
    const allSharedTex = new Set<THREE.Texture>([skyTex]);

    const st = {
      scene,
      vistaGroup,
      staticGroup,
      highlightGroup,
      fortGroup,
      unitGroup,
      fxGroup,
      pickables: [] as THREE.Object3D[],
      staticPickables: [] as THREE.Object3D[],
      texTerrain,
      texUnits,
      allSharedTex,
      unitPosAnim: new Map<
        string,
        { fromX: number; fromY: number; fromZ: number; toX: number; toY: number; toZ: number; startedAt: number }
      >(),
      unitNodeMap: new Map<string, THREE.Group>(),
      flameCones: [] as THREE.Mesh[],
      flags: [] as THREE.Mesh[],
      pulseRings: [] as THREE.Mesh[],
      hoverMesh,
      sharedGeos: [hexBorderGeo, reachRingGeo, selectRingGeo],
      hexBorderGeo,
      reachRingGeo,
      selectRingGeo,
      targetX: 0,
      targetZ: 0,
      yaw: 0,
      pitch: 0.78, // ~45° 更具史詩縱深的 3D 斜俯角（看得到天空與遠山！）
      dist: overviewDist,
      overviewDist,
      camera,
      fxCreated: new Map<string, { group: THREE.Group; fx: BattleFx3D }>(),
    };
    sceneStateRef.current = st;

    const updateCamera = () => {
      st.pitch = Math.max(0.32, Math.min(1.26, st.pitch));
      st.dist = Math.max(8.5, Math.min(54, st.dist));
      st.targetX = Math.max(-18, Math.min(18, st.targetX));
      st.targetZ = Math.max(-12, Math.min(12, st.targetZ));
      const horiz = st.dist * Math.cos(st.pitch);
      camera.position.set(
        st.targetX + Math.sin(st.yaw) * horiz,
        st.dist * Math.sin(st.pitch),
        st.targetZ + Math.cos(st.yaw) * horiz
      );
      camera.lookAt(st.targetX, 0.35, st.targetZ);
    };
    updateCamera();

    // 建立遠景起伏地貌（棋盤外圍自然延伸至地平線）
    const naval = isNavalMode(battleRef.current.mode);
    const vistaTex = createVistaTexture(naval);
    vistaTex.userData.shared = true;
    allSharedTex.add(vistaTex);

    const vistaGeo = new THREE.PlaneGeometry(185, 185, 56, 56);
    vistaGeo.rotateX(-Math.PI / 2);
    const pos = vistaGeo.attributes.position as THREE.BufferAttribute;
    const halfW = BOARD_W * 0.5 + 0.5;
    const halfD = BOARD_D * 0.5 + 0.5;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const outX = Math.max(0, Math.abs(vx) - halfW);
      const outZ = Math.max(0, Math.abs(vz) - halfD);
      const edgeDist = Math.hypot(outX, outZ);
      if (edgeDist <= 0.1) {
        pos.setY(i, BASE_FLOOR_Y - 0.12);
      } else if (naval) {
        // 海戰遠處平坦海面＋極遠海岬剪影
        const islandBump =
          edgeDist > 26
            ? Math.max(0, Math.sin(vx * 0.08) * Math.cos(vz * 0.07)) * (edgeDist - 26) * 0.38
            : 0;
        pos.setY(i, -0.45 + islandBump);
      } else {
        // 陸戰外圍緩坡草原丘陵＋遠方連綿山脊
        const t = Math.min(1, edgeDist / 16);
        const smooth = t * t * (3 - 2 * t);
        const rolling =
          Math.sin(vx * 0.085 + 1.2) * Math.cos(vz * 0.08) * 1.9 +
          Math.sin(vx * 0.19 - vz * 0.15) * 0.85;
        const mountain =
          edgeDist > 22
            ? Math.pow((edgeDist - 22) / 38, 1.45) *
              (7.5 + Math.sin(Math.atan2(vz, vx) * 9.0) * 3.8 + Math.cos(vx * 0.11) * 2.2)
            : 0;
        pos.setY(i, -0.18 + smooth * (0.45 + Math.max(-0.4, rolling) + mountain));
      }
    }
    vistaGeo.computeVertexNormals();
    const vistaMat = new THREE.MeshStandardMaterial({
      map: vistaTex,
      roughness: naval ? 0.32 : 0.94,
      metalness: naval ? 0.18 : 0.02,
    });
    const vistaMesh = new THREE.Mesh(vistaGeo, vistaMat);
    vistaMesh.receiveShadow = true;
    vistaGroup.add(vistaMesh);

    // 貼圖載入（12 地形 + 12 部隊戰棋雕像）
    const loader = new THREE.TextureLoader();
    let mounted = true;

    for (const [id, url] of Object.entries(BATTLEFIELD_TEXTURES) as Array<
      [BattlefieldTextureId, string]
    >) {
      loader.load(url, (tex) => {
        if (!mounted) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        tex.userData.shared = true;
        texTerrain.set(id, tex);
        allSharedTex.add(tex);
        if (mounted) {
          rebuildStaticRef.current?.();
          rebuildDynamicRef.current?.();
        }
      });
    }

    for (const [iconId, url] of Object.entries(UNIT_ICON_ART)) {
      loader.load(url, (tex) => {
        if (!mounted) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.userData.shared = true;
        texUnits.set(iconId, tex);
        allSharedTex.add(tex);
        if (mounted) rebuildDynamicRef.current?.();
      });
    }

    // Raycaster & 互動控制
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragMode: 'none' | 'pan' | 'orbit' = 'none';
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let dragMoved = false;
    let lastHoverUnit: string | null = null;

    const getPickHit = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(st.pickables, false);
      return hits[0] ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) dragMode = 'orbit';
      else if (e.button === 0) dragMode = 'pan';
      else return;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
      dragMoved = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragMode !== 'none') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) dragMoved = true;
        if (dragMode === 'orbit') {
          st.yaw -= dx * 0.0065;
          st.pitch += dy * 0.0055;
        } else {
          const panScale = st.dist * 0.0014;
          const cosY = Math.cos(st.yaw);
          const sinY = Math.sin(st.yaw);
          st.targetX += (-dx * cosY - dy * sinY) * panScale;
          st.targetZ += (dx * sinY - dy * cosY) * panScale;
        }
        updateCamera();
        return;
      }

      const hit = getPickHit(e.clientX, e.clientY);
      if (hit) {
        const { col, row, unitId } = hit.object.userData as {
          col?: number;
          row?: number;
          unitId?: string;
        };
        if (typeof col === 'number' && typeof row === 'number') {
          const cell = battleRef.current.cells[row]?.[col];
          if (cell) {
            const w = hexToWorld(col, row);
            const sy = getTerrainSurfaceY(cell.terrain, cell.elevation, Boolean(cell.breached));
            hoverMesh.position.set(w.x, sy + 0.055, w.z);
            hoverMesh.visible = true;
          }
        }
        const nextHoverUnit = unitId ?? null;
        if (nextHoverUnit !== lastHoverUnit) {
          lastHoverUnit = nextHoverUnit;
          callbacksRef.current.onHoverUnitChange(nextHoverUnit);
        }
      } else {
        hoverMesh.visible = false;
        if (lastHoverUnit !== null) {
          lastHoverUnit = null;
          callbacksRef.current.onHoverUnitChange(null);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragMode === 'pan' && !dragMoved) {
        const hit = getPickHit(e.clientX, e.clientY);
        if (hit) {
          const { col, row } = hit.object.userData as { col?: number; row?: number };
          if (typeof col === 'number' && typeof row === 'number') {
            const cell = battleRef.current.cells[row]?.[col];
            if (cell) callbacksRef.current.onCellClick(cell);
          }
        }
      }
      dragMode = 'none';
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      st.dist *= e.deltaY > 0 ? 1.09 : 0.92;
      updateCamera();
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'q' || e.key === 'Q') {
        st.yaw += 0.22;
        updateCamera();
      } else if (e.key === 'e' || e.key === 'E') {
        st.yaw -= 0.22;
        updateCamera();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);

    const ro = new ResizeObserver(() => {
      const nw = Math.max(320, container.clientWidth);
      const nh = Math.max(240, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      st.overviewDist = calcOverviewDist(nw, nh);
    });
    ro.observe(container);

    // 動畫迴圈
    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const now = performance.now();
      const t = now * 0.001;

      for (const [uid, anim] of st.unitPosAnim.entries()) {
        const node = st.unitNodeMap.get(uid);
        if (!node) {
          st.unitPosAnim.delete(uid);
          continue;
        }
        const p = Math.min(1, (now - anim.startedAt) / 260);
        const eased = 1 - Math.pow(1 - p, 3);
        const hop = Math.sin(p * Math.PI) * 0.32;
        node.position.set(
          anim.fromX + (anim.toX - anim.fromX) * eased,
          anim.fromY + (anim.toY - anim.fromY) * eased + hop,
          anim.fromZ + (anim.toZ - anim.fromZ) * eased
        );
        if (p >= 1) st.unitPosAnim.delete(uid);
      }

      for (let i = 0; i < st.flags.length; i++) {
        st.flags[i].rotation.y = Math.sin(t * 3.5 + i * 1.1) * 0.18;
      }

      for (let i = 0; i < st.flameCones.length; i++) {
        const f = st.flameCones[i];
        f.scale.set(1, 0.88 + Math.sin(t * 11 + i * 2.1) * 0.18, 1);
      }

      const pulse = 0.55 + Math.sin(t * 4.5) * 0.25;
      for (const r of st.pulseRings) {
        (r.material as THREE.MeshBasicMaterial).opacity = pulse;
      }

      for (const [id, entry] of st.fxCreated.entries()) {
        const age = (now - entry.fx.createdAt) / 900;
        if (age >= 1) {
          disposeGroup(entry.group, st.allSharedTex);
          st.fxGroup.remove(entry.group);
          st.fxCreated.delete(id);
          continue;
        }
        const proj = entry.group.getObjectByName('proj');
        if (proj && typeof entry.fx.fromCol === 'number' && typeof entry.fx.fromRow === 'number') {
          const fromW = hexToWorld(entry.fx.fromCol, entry.fx.fromRow);
          const toW = hexToWorld(entry.fx.toCol, entry.fx.toRow);
          const p = Math.min(1, age * 1.9);
          proj.position.set(
            fromW.x + (toW.x - fromW.x) * p,
            1.4 + Math.sin(p * Math.PI) * 2.8,
            fromW.z + (toW.z - fromW.z) * p
          );
          proj.visible = p < 1;
        }
        const txt = entry.group.getObjectByName('txt');
        if (txt) {
          const toW = hexToWorld(entry.fx.toCol, entry.fx.toRow);
          txt.position.set(toW.x, 2.7 + age * 1.3, toW.z);
          ((txt as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - age * age);
        }
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      mounted = false;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);

      disposeGroup(vistaGroup, allSharedTex);
      disposeGroup(staticGroup, allSharedTex);
      disposeGroup(highlightGroup, allSharedTex);
      disposeGroup(fortGroup, allSharedTex);
      disposeGroup(unitGroup, allSharedTex);
      disposeGroup(fxGroup, allSharedTex);
      skyDome.geometry.dispose();
      (skyDome.material as THREE.Material).dispose();
      for (const tex of allSharedTex) tex.dispose();
      for (const geo of st.sharedGeos) geo.dispose();
      hoverMat.dispose();
      renderer.dispose();
      sceneStateRef.current = null;
    };
  }, []);

  // 鏡頭預設操作鈕
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st || !cameraPresetRequest) return;
    if (cameraPresetRequest.mode === 'overview') {
      st.targetX = 0;
      st.targetZ = 0;
      st.yaw = 0;
      st.pitch = 0.78;
      st.dist = st.overviewDist;
    } else if (cameraPresetRequest.mode === 'closeup') {
      const u = selectedUnitId ? battle.units[selectedUnitId] : undefined;
      if (u) {
        const w = hexToWorld(u.col, u.row);
        st.targetX = w.x;
        st.targetZ = w.z;
      }
      st.pitch = 0.56;
      st.dist = 13.5;
    } else if (cameraPresetRequest.mode === 'rotate_left') {
      st.yaw += 0.45;
    } else if (cameraPresetRequest.mode === 'rotate_right') {
      st.yaw -= 0.45;
    }
    const horiz = st.dist * Math.cos(st.pitch);
    st.camera.position.set(
      st.targetX + Math.sin(st.yaw) * horiz,
      st.dist * Math.sin(st.pitch),
      st.targetZ + Math.cos(st.yaw) * horiz
    );
    st.camera.lookAt(st.targetX, 0.35, st.targetZ);
  }, [cameraPresetRequest, selectedUnitId, battle.units]);

  // 靜態圖層：六角地表（大尺度色溫微調破除重複紋）＋多樣化真 3D 樹木／高地岩塊
  useEffect(() => {
    const rebuildStatic = () => {
      const st = sceneStateRef.current;
      if (!st) return;
      const curBattle = battleRef.current;

      disposeGroup(st.staticGroup, st.allSharedTex);
      st.staticPickables = [];

      const borderMat = new THREE.LineBasicMaterial({
        color: '#fff4d6',
        transparent: true,
        opacity: 0.17,
      });

      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4128', roughness: 0.92 });
      const pineMats = [
        new THREE.MeshStandardMaterial({ color: '#3b6432', roughness: 0.88 }),
        new THREE.MeshStandardMaterial({ color: '#477339', roughness: 0.88 }),
        new THREE.MeshStandardMaterial({ color: '#567f3c', roughness: 0.88 }),
      ];
      const oakMats = [
        new THREE.MeshStandardMaterial({ color: '#64853b', roughness: 0.86 }),
        new THREE.MeshStandardMaterial({ color: '#7a9442', roughness: 0.86 }),
        new THREE.MeshStandardMaterial({ color: '#8f9c46', roughness: 0.86 }),
      ];
      const rockTex = st.texTerrain.get('highland');
      const rockMat = new THREE.MeshStandardMaterial({
        map: rockTex ?? undefined,
        color: '#d4c3a1',
        roughness: 0.92,
      });
      const seaRockMat = new THREE.MeshStandardMaterial({ color: '#596975', roughness: 0.88 });

      for (const row of curBattle.cells) {
        for (const cell of row) {
          const w = hexToWorld(cell.col, cell.row);
          const topY = getTerrainSurfaceY(cell.terrain, cell.elevation, false);
          const colH = Math.max(0.24, topY - BASE_FLOOR_Y);
          const sideColor = GOLDEN_HOUR_SIDE_COLORS[cell.terrain][1];
          const texId = TERRAIN_TO_TEXTURE[cell.terrain];
          const tex = st.texTerrain.get(texId);

          // 側柱
          const sideMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(HEX_R * 0.996, HEX_R * 1.01, colH, 6),
            new THREE.MeshStandardMaterial({ color: sideColor, roughness: 0.9, metalness: 0.04 })
          );
          sideMesh.position.set(w.x, BASE_FLOOR_Y + colH / 2 - 0.008, w.z);
          sideMesh.receiveShadow = true;
          sideMesh.castShadow = topY > 0.3;
          st.staticGroup.add(sideMesh);

          // 頂面（大尺度 UV + 平滑色溫雜訊，打破草原小格重複斜紋）
          const isWater =
            cell.terrain === 'ocean' ||
            cell.terrain === 'shoal' ||
            cell.terrain === 'river' ||
            cell.terrain === 'moat' ||
            cell.terrain === 'ford';
          const tintColor = new THREE.Color('#ffffff');
          if (cell.terrain === 'plains' || cell.terrain === 'hill' || cell.terrain === 'island') {
            const wave =
              Math.sin(cell.col * 0.48 + cell.row * 0.31) * 0.5 +
              Math.cos(cell.col * 0.27 - cell.row * 0.54) * 0.5;
            if (wave > 0.25) tintColor.set('#f5e5b8'); // 麥金暖草地
            else if (wave < -0.25) tintColor.set('#d8e6c5'); // 翠綠涼草地
            else tintColor.set('#e9ead2');
          }
          const topMesh = new THREE.Mesh(
            createPointyHexTopGeometry(HEX_R * 0.994, w.x, w.z, 6.8),
            new THREE.MeshStandardMaterial({
              map: tex ?? undefined,
              color: tex ? tintColor : GOLDEN_HOUR_SIDE_COLORS[cell.terrain][0],
              roughness: isWater ? 0.25 : 0.88,
              metalness: isWater ? 0.24 : 0.02,
            })
          );
          topMesh.position.set(w.x, topY, w.z);
          topMesh.receiveShadow = true;
          topMesh.userData = { col: cell.col, row: cell.row };
          st.staticGroup.add(topMesh);
          st.staticPickables.push(topMesh);

          // 極細淡金格線
          const border = new THREE.LineLoop(st.hexBorderGeo, borderMat);
          border.position.set(w.x, topY + 0.016, w.z);
          st.staticGroup.add(border);

          // 確定性真 3D 樹林（每格 4–6 棵高低錯落針葉／闊葉樹）
          if (cell.terrain === 'forest') {
            const baseSeed = cell.col * 73 + cell.row * 139;
            const treeCount = 4 + (Math.abs(cell.col + cell.row * 3) % 3);
            for (let t = 0; t < treeCount; t++) {
              const s = baseSeed + t * 19.3;
              const angle = hash01(s) * Math.PI * 2;
              const rad = 0.14 + hash01(s + 1.1) * 0.52;
              const tx = w.x + Math.cos(angle) * rad;
              const tz = w.z + Math.sin(angle) * rad;
              const hScale = 0.72 + hash01(s + 2.3) * 0.65;
              const isPine = hash01(s + 3.7) > 0.38;

              const trunk = new THREE.Mesh(
                new THREE.CylinderGeometry(0.055 * hScale, 0.08 * hScale, 0.55 * hScale, 6),
                trunkMat
              );
              trunk.position.set(tx, topY + 0.27 * hScale, tz);
              trunk.castShadow = true;
              st.staticGroup.add(trunk);

              if (isPine) {
                const mat = pineMats[t % pineMats.length];
                const c1 = new THREE.Mesh(
                  new THREE.ConeGeometry(0.32 * hScale, 0.62 * hScale, 7),
                  mat
                );
                c1.position.set(tx, topY + 0.62 * hScale, tz);
                c1.castShadow = true;
                st.staticGroup.add(c1);

                const c2 = new THREE.Mesh(
                  new THREE.ConeGeometry(0.24 * hScale, 0.55 * hScale, 7),
                  mat
                );
                c2.position.set(tx, topY + 0.94 * hScale, tz);
                c2.castShadow = true;
                st.staticGroup.add(c2);
              } else {
                const mat = oakMats[t % oakMats.length];
                const crown = new THREE.Mesh(
                  new THREE.DodecahedronGeometry(0.31 * hScale, 0),
                  mat
                );
                crown.scale.set(1.05, 0.85, 1.05);
                crown.position.set(tx, topY + 0.68 * hScale, tz);
                crown.rotation.y = hash01(s + 4.9) * Math.PI;
                crown.castShadow = true;
                st.staticGroup.add(crown);
              }
            }
          }

          // 真 3D 層狀岩脊（高地／暗礁）
          if (cell.terrain === 'highland' || cell.terrain === 'reef') {
            const isReef = cell.terrain === 'reef';
            const rMat = isReef ? seaRockMat : rockMat;
            const sBase = cell.col * 41 + cell.row * 89;
            const count = isReef ? 3 : 4;
            for (let k = 0; k < count; k++) {
              const s = sBase + k * 13.7;
              const rx = w.x + (hash01(s) - 0.5) * 0.72;
              const rz = w.z + (hash01(s + 1.5) - 0.5) * 0.72;
              const sy = (isReef ? 0.3 : 0.42) + hash01(s + 2.8) * (isReef ? 0.35 : 0.55);
              const rock = new THREE.Mesh(
                new THREE.DodecahedronGeometry(isReef ? 0.34 : 0.42, 0),
                rMat
              );
              rock.scale.set(1.2, sy, 0.95);
              rock.position.set(rx, topY + sy * 0.22, rz);
              rock.rotation.set(
                (hash01(s + 3.1) - 0.5) * 0.4,
                hash01(s + 4.2) * Math.PI,
                (hash01(s + 5.3) - 0.5) * 0.4
              );
              rock.castShadow = true;
              rock.receiveShadow = true;
              st.staticGroup.add(rock);
            }
          }
        }
      }
      st.pickables = [...st.staticPickables];
    };

    rebuildStaticRef.current = rebuildStatic;
    rebuildStatic();
  }, [battle.seed, battle.mode]);

  // 動態圖層：高亮環、真 3D 連續城牆／城防／城內讓位聚落、方案 C 多兵士 3D 軍陣
  useEffect(() => {
    const rebuildDynamic = () => {
      const st = sceneStateRef.current;
      if (!st) return;
      const {
        battle: curBattle,
        selectedUnitId: curSelId,
        reachable: curReach,
        attackableUnits: curAtkUnits,
        attackableStructs: curAtkStructs,
      } = dynamicPropsRef.current;

      const prevNodePositions = new Map<string, { x: number; y: number; z: number }>();
      for (const [uid, node] of st.unitNodeMap.entries()) {
        prevNodePositions.set(uid, { x: node.position.x, y: node.position.y, z: node.position.z });
      }

      disposeGroup(st.highlightGroup, st.allSharedTex);
      disposeGroup(st.fortGroup, st.allSharedTex);
      disposeGroup(st.unitGroup, st.allSharedTex);
      st.pickables = [...st.staticPickables];
      st.flameCones = [];
      st.flags = [];
      st.pulseRings = [];
      st.unitNodeMap.clear();

      // 共用建築材質
      const stoneTex = st.texTerrain.get('stone');
      const stoneMat = new THREE.MeshStandardMaterial({
        map: stoneTex ?? undefined,
        color: '#dfd0b4',
        roughness: 0.86,
      });
      const stoneDmgMat = new THREE.MeshStandardMaterial({
        map: stoneTex ?? undefined,
        color: '#8f7d68',
        roughness: 0.96,
      });
      const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4728', roughness: 0.88 });
      const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#3b2818', roughness: 0.92 });
      const roofTerracotta = new THREE.MeshStandardMaterial({ color: '#a34c2c', roughness: 0.78 });
      const roofSlate = new THREE.MeshStandardMaterial({ color: '#414c54', roughness: 0.72 });
      const roofGold = new THREE.MeshStandardMaterial({
        color: '#cf952d',
        roughness: 0.42,
        metalness: 0.25,
      });
      const plasterMat = new THREE.MeshStandardMaterial({ color: '#d9c8a6', roughness: 0.9 });
      const crimsonTimber = new THREE.MeshStandardMaterial({ color: '#8f2e24', roughness: 0.8 });
      const poleMat = new THREE.MeshStandardMaterial({
        color: '#e6c473',
        metalness: 0.6,
        roughness: 0.35,
      });

      const unitByCoord = new Map<string, GrandUnit>();
      for (const u of Object.values(curBattle.units)) {
        if (u.soldiers > 0 && !u.escaped) unitByCoord.set(hexKey(u.col, u.row), u);
      }

      const addConnectingWallSegments = (
        cell: GrandCell,
        w: { x: number; z: number },
        topY: number,
        wallMat: THREE.MeshStandardMaterial
      ) => {
        const neighbors = getNeighbors(cell.col, cell.row, GRAND_COLS, GRAND_ROWS);
        for (const nb of neighbors) {
          const nCell = curBattle.cells[nb.row]?.[nb.col];
          if (!isFortCell(nCell)) continue;
          const nw = hexToWorld(nb.col, nb.row);
          const dx = nw.x - w.x;
          const dz = nw.z - w.z;
          const dist = Math.hypot(dx, dz);
          const segLen = dist * 0.56;
          const angle = Math.atan2(dx, dz);

          const seg = new THREE.Group();
          seg.position.set(w.x, topY, w.z);
          seg.rotation.y = angle;

          // 連續石牆主體
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.64, 1.08, segLen), wallMat);
          body.position.set(0, 0.54, segLen * 0.5);
          body.castShadow = true;
          body.receiveShadow = true;
          seg.add(body);

          // 內側木質走道板
          const walk = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, segLen), woodMat);
          walk.position.set(0, 1.1, segLen * 0.5);
          seg.add(walk);

          // 兩側立體石垛口
          for (const side of [-0.25, 0.25]) {
            for (const f of [0.35, 0.78]) {
              const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.26), wallMat);
              merlon.position.set(side, 1.21, segLen * f);
              merlon.castShadow = true;
              seg.add(merlon);
            }
          }

          st.fortGroup.add(seg);
        }
      };

      for (const row of curBattle.cells) {
        for (const cell of row) {
          const w = hexToWorld(cell.col, cell.row);
          const key = hexKey(cell.col, cell.row);
          const topY = getTerrainSurfaceY(cell.terrain, cell.elevation, Boolean(cell.breached));
          const occupant = unitByCoord.get(key);
          const isSelected = Boolean(occupant && occupant.id === curSelId);
          const isAtkUnit = Boolean(occupant && curAtkUnits.has(occupant.id));
          const isAtkStruct = curAtkStructs.has(key);
          const isReach = curReach.has(key);

          // 1. 戰術高亮環
          if (isReach) {
            const rm = new THREE.Mesh(
              st.reachRingGeo,
              new THREE.MeshBasicMaterial({
                color: '#5bc6ff',
                transparent: true,
                opacity: 0.58,
                side: THREE.DoubleSide,
                depthWrite: false,
              })
            );
            rm.position.set(w.x, topY + 0.032, w.z);
            rm.renderOrder = 6;
            st.highlightGroup.add(rm);
          }
          if (isAtkUnit || isAtkStruct) {
            const am = new THREE.Mesh(
              st.selectRingGeo,
              new THREE.MeshBasicMaterial({
                color: '#ff5e4d',
                transparent: true,
                opacity: 0.75,
                side: THREE.DoubleSide,
                depthWrite: false,
              })
            );
            am.position.set(w.x, topY + 0.038, w.z);
            am.renderOrder = 7;
            st.highlightGroup.add(am);
            st.pulseRings.push(am);
          }
          if (isSelected) {
            const sm = new THREE.Mesh(
              st.selectRingGeo,
              new THREE.MeshBasicMaterial({
                color: '#ffe985',
                transparent: true,
                opacity: 0.94,
                side: THREE.DoubleSide,
                depthWrite: false,
              })
            );
            sm.position.set(w.x, topY + 0.044, w.z);
            sm.renderOrder = 8;
            st.highlightGroup.add(sm);
            st.pulseRings.push(sm);
          }

          const damaged =
            cell.structureMaxHp > 0 && cell.structureHp < cell.structureMaxHp * 0.55;
          const wallMat = damaged ? stoneDmgMat : stoneMat;

          // 2. 城防建築（全真 3D 連續立體建模）
          if (cell.breached) {
            // 3D 斷垣瓦礫堆
            const sBase = cell.col * 31 + cell.row * 57;
            for (let k = 0; k < 6; k++) {
              const s = sBase + k * 7.3;
              const blk = new THREE.Mesh(
                new THREE.BoxGeometry(0.32 + hash01(s) * 0.34, 0.18 + hash01(s + 1) * 0.32, 0.28 + hash01(s + 2) * 0.28),
                k % 3 === 0 ? darkWoodMat : stoneDmgMat
              );
              blk.position.set(
                w.x + (hash01(s + 3) - 0.5) * 0.95,
                topY + 0.12,
                w.z + (hash01(s + 4) - 0.5) * 0.95
              );
              blk.rotation.set(hash01(s + 5) * 0.5, hash01(s + 6) * Math.PI, hash01(s + 7) * 0.5);
              blk.castShadow = true;
              blk.receiveShadow = true;
              st.fortGroup.add(blk);
            }
          } else if (cell.terrain === 'wall') {
            addConnectingWallSegments(cell, w, topY, wallMat);
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 1.12, 8), wallMat);
            hub.position.set(w.x, topY + 0.56, w.z);
            hub.castShadow = true;
            hub.receiveShadow = true;
            st.fortGroup.add(hub);
          } else if (cell.terrain === 'gate') {
            addConnectingWallSegments(cell, w, topY, wallMat);
            const gGroup = new THREE.Group();
            gGroup.position.set(w.x, topY, w.z);
            const gateBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.48, 0.92), wallMat);
            gateBase.position.y = 0.74;
            gateBase.castShadow = true;
            gateBase.receiveShadow = true;
            gGroup.add(gateBase);

            const door = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.88, 0.98), darkWoodMat);
            door.position.y = 0.44;
            gGroup.add(door);

            const upperHall = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.48, 0.78), crimsonTimber);
            upperHall.position.y = 1.72;
            upperHall.castShadow = true;
            gGroup.add(upperHall);

            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.96, 0.58, 4), roofTerracotta);
            roof.position.y = 2.24;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(1.15, 1, 0.9);
            roof.castShadow = true;
            gGroup.add(roof);
            st.fortGroup.add(gGroup);
          } else if (cell.terrain === 'tower') {
            addConnectingWallSegments(cell, w, topY, wallMat);
            const tGroup = new THREE.Group();
            tGroup.position.set(w.x, topY, w.z);

            const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.02, 2.25, 1.02), wallMat);
            shaft.position.y = 1.125;
            shaft.castShadow = true;
            shaft.receiveShadow = true;
            tGroup.add(shaft);

            const hoard = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.36, 1.22), woodMat);
            hoard.position.y = 2.38;
            hoard.castShadow = true;
            tGroup.add(hoard);

            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.98, 0.86, 4), roofSlate);
            roof.position.y = 2.98;
            roof.rotation.y = Math.PI / 4;
            roof.castShadow = true;
            tGroup.add(roof);

            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.88, 6), poleMat);
            pole.position.y = 3.72;
            tGroup.add(pole);

            const fCol = callbacksRef.current.factionColor(
              cell.ownerFactionId ?? curBattle.defenderFactionId
            );
            const flagGeo = new THREE.BoxGeometry(0.62, 0.34, 0.04);
            flagGeo.translate(0.31, 0, 0);
            const flag = new THREE.Mesh(
              flagGeo,
              new THREE.MeshStandardMaterial({ color: fCol, roughness: 0.6 })
            );
            flag.position.y = 3.98;
            tGroup.add(flag);
            st.flags.push(flag);
            st.fortGroup.add(tGroup);
          } else if (cell.terrain === 'keep') {
            const kGroup = new THREE.Group();
            kGroup.position.set(w.x, topY, w.z);

            const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.56, 1.52), stoneMat);
            plinth.position.y = 0.28;
            plinth.castShadow = true;
            plinth.receiveShadow = true;
            kGroup.add(plinth);

            const hall1 = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.72, 1.24), crimsonTimber);
            hall1.position.y = 0.92;
            hall1.castShadow = true;
            kGroup.add(hall1);

            const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.24, 0.56, 4), roofGold);
            roof1.position.y = 1.52;
            roof1.rotation.y = Math.PI / 4;
            roof1.castShadow = true;
            kGroup.add(roof1);

            const hall2 = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.56, 0.78), crimsonTimber);
            hall2.position.y = 1.88;
            hall2.castShadow = true;
            kGroup.add(hall2);

            const roof2 = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.62, 4), roofGold);
            roof2.position.y = 2.42;
            roof2.rotation.y = Math.PI / 4;
            roof2.castShadow = true;
            kGroup.add(roof2);

            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.05, 6), poleMat);
            pole.position.y = 3.15;
            kGroup.add(pole);

            const fCol = callbacksRef.current.factionColor(
              cell.ownerFactionId ?? curBattle.defenderFactionId
            );
            const flagGeo = new THREE.BoxGeometry(0.76, 0.42, 0.04);
            flagGeo.translate(0.38, 0, 0);
            const flag = new THREE.Mesh(
              flagGeo,
              new THREE.MeshStandardMaterial({ color: fCol, roughness: 0.55 })
            );
            flag.position.y = 3.45;
            kGroup.add(flag);
            st.flags.push(flag);
            st.fortGroup.add(kGroup);
          } else if (cell.terrain === 'granary' && !occupant) {
            const grGroup = new THREE.Group();
            grGroup.position.set(w.x, topY, w.z);
            const body = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.58, 0.72), plasterMat);
            body.position.y = 0.29;
            body.castShadow = true;
            body.receiveShadow = true;
            grGroup.add(body);
            const roof = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.46, 4), roofTerracotta);
            roof.position.y = 0.8;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(1.18, 1, 0.84);
            roof.castShadow = true;
            grGroup.add(roof);
            // 麻布糧袋
            const sackMat = new THREE.MeshStandardMaterial({ color: '#cbb17d', roughness: 0.95 });
            for (const sx of [-0.62, -0.48]) {
              const sack = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), sackMat);
              sack.scale.set(1.2, 0.75, 1.0);
              sack.position.set(sx, 0.09, 0.22);
              grGroup.add(sack);
            }
            st.fortGroup.add(grGroup);
          } else if (cell.terrain === 'bridge') {
            const bGroup = new THREE.Group();
            bGroup.position.set(w.x, topY, w.z);
            const deck = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 0.92), woodMat);
            deck.position.y = 0.12;
            deck.receiveShadow = true;
            bGroup.add(deck);
            for (const rz of [-0.4, 0.4]) {
              const rail = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 0.07), darkWoodMat);
              rail.position.set(0, 0.28, rz);
              bGroup.add(rail);
            }
            st.fortGroup.add(bGroup);
          } else if (cell.terrain === 'courtyard' && !occupant) {
            // 城內空地自動生成低矮 3D 中世紀民居瓦房（部隊踩上去自動讓開隱藏）
            const sBase = cell.col * 53 + cell.row * 97;
            if (hash01(sBase) > 0.28) {
              const count = hash01(sBase + 1.4) > 0.45 ? 2 : 1;
              for (let hIdx = 0; hIdx < count; hIdx++) {
                const s = sBase + hIdx * 17.1;
                const house = new THREE.Group();
                const hw = 0.46 + hash01(s + 2) * 0.26;
                const hd = 0.36 + hash01(s + 3) * 0.2;
                const hh = 0.32 + hash01(s + 4) * 0.2;
                const baseBox = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), plasterMat);
                baseBox.position.y = hh / 2;
                baseBox.castShadow = true;
                baseBox.receiveShadow = true;
                house.add(baseBox);

                const roof = new THREE.Mesh(
                  new THREE.ConeGeometry(Math.max(hw, hd) * 0.78, 0.32, 4),
                  (cell.col + cell.row + hIdx) % 3 === 0 ? roofSlate : roofTerracotta
                );
                roof.position.y = hh + 0.15;
                roof.rotation.y = Math.PI / 4;
                roof.castShadow = true;
                house.add(roof);

                const ox = count === 1 ? (hash01(s + 5) - 0.5) * 0.4 : hIdx === 0 ? -0.38 : 0.36;
                const oz = count === 1 ? (hash01(s + 6) - 0.5) * 0.4 : hIdx === 0 ? -0.28 : 0.26;
                house.position.set(w.x + ox, topY, w.z + oz);
                house.rotation.y = hash01(s + 7) * 0.6 - 0.3;
                st.fortGroup.add(house);
              }
            }
          }

          // 3. 城防血條：滿血隱藏！僅在受損或被列為可攻擊目標時顯示
          if (
            cell.structureMaxHp > 0 &&
            !cell.breached &&
            (cell.structureHp < cell.structureMaxHp || isAtkStruct)
          ) {
            const hpTex = createStructHpTexture(cell.structureHp / cell.structureMaxHp);
            const hpSp = new THREE.Sprite(
              new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthTest: false })
            );
            hpSp.scale.set(1.22, 0.17, 1);
            hpSp.position.set(
              w.x,
              topY + (cell.terrain === 'keep' ? 3.05 : cell.terrain === 'tower' ? 3.25 : 1.75),
              w.z
            );
            hpSp.renderOrder = 19;
            st.fortGroup.add(hpSp);
          }

          // 4. 火焰燃燒特效
          if (cell.fireTurns > 0) {
            const cone = new THREE.Mesh(
              new THREE.ConeGeometry(0.4, 1.3, 8),
              new THREE.MeshBasicMaterial({ color: '#ff8a24', transparent: true, opacity: 0.85 })
            );
            cone.position.set(w.x, topY + 0.65, w.z);
            cone.renderOrder = 15;
            st.fortGroup.add(cone);
            st.flameCones.push(cone);
          }
        }
      }

      // 5. 方案 C 多兵士 3D 軍陣編隊
      for (const u of Object.values(curBattle.units)) {
        if (u.soldiers <= 0 || u.escaped) continue;
        const cell = curBattle.cells[u.row]?.[u.col];
        const w = hexToWorld(u.col, u.row);
        const topY = cell ? getTerrainSurfaceY(cell.terrain, cell.elevation, Boolean(cell.breached)) : 0;
        const fColor = callbacksRef.current.factionColor(u.factionId);
        const isSel = u.id === curSelId;
        const isAtk = curAtkUnits.has(u.id);
        const ratio = u.soldiers / Math.max(1, u.maxSoldiers);
        const squadCount =
          ratio > 0.75 ? 5 : ratio > 0.5 ? 4 : ratio > 0.25 ? 3 : ratio > 0.1 ? 2 : 1;

        const group = new THREE.Group();
        group.position.set(w.x, topY, w.z);

        // 軍陣底座盤
        const baseMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.84, 0.92, 0.13, 24),
          new THREE.MeshStandardMaterial({
            color: fColor,
            roughness: 0.42,
            metalness: 0.2,
          })
        );
        baseMesh.position.y = 0.065;
        baseMesh.castShadow = true;
        baseMesh.receiveShadow = true;
        baseMesh.userData = { col: u.col, row: u.row, unitId: u.id };
        group.add(baseMesh);
        st.pickables.push(baseMesh);

        const ringColor = isAtk ? '#ff5e4d' : isSel || u.isCommander ? '#ffe073' : '#e6d8bd';
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.88, 0.05, 8, 28),
          new THREE.MeshStandardMaterial({
            color: ringColor,
            emissive: isAtk ? '#a82218' : isSel ? '#8c6b12' : '#000000',
            emissiveIntensity: isAtk || isSel ? 0.65 : 0,
            roughness: 0.28,
            metalness: 0.55,
          })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.14;
        group.add(ring);

        // 朝向金色箭頭
        const dirAngle = FACING_ANGLES_RAD[u.facing];
        const arrow = new THREE.Mesh(
          new THREE.ConeGeometry(0.13, 0.28, 6),
          new THREE.MeshStandardMaterial({ color: '#ffe385', emissive: '#59420a', roughness: 0.3 })
        );
        arrow.position.set(Math.cos(dirAngle) * 1.0, 0.18, Math.sin(dirAngle) * 1.0);
        arrow.rotation.z = -Math.PI / 2;
        arrow.rotation.y = -dirAngle;
        group.add(arrow);

        // 依朝向建立 1–5 人楔形／方陣偏移
        const fx = Math.cos(dirAngle);
        const fz = Math.sin(dirAngle);
        const rx = -fz;
        const rz = fx;
        const formationOffsets: Array<{ x: number; z: number; scale: number; order: number }> = [
          { x: fx * 0.16, z: fz * 0.16, scale: 1.62, order: 16 }, // 領軍主將
          { x: -fx * 0.26 + rx * 0.38, z: -fz * 0.26 + rz * 0.38, scale: 1.08, order: 14 },
          { x: -fx * 0.26 - rx * 0.38, z: -fz * 0.26 - rz * 0.38, scale: 1.08, order: 14 },
          { x: -fx * 0.44 + rx * 0.18, z: -fz * 0.44 + rz * 0.18, scale: 1.02, order: 13 },
          { x: -fx * 0.44 - rx * 0.18, z: -fz * 0.44 - rz * 0.18, scale: 1.02, order: 13 },
        ];

        const iconId = getUnitIconId(u.unitType);
        const unitTex = st.texUnits.get(iconId);
        if (unitTex) {
          const spriteMat = new THREE.SpriteMaterial({
            map: unitTex,
            transparent: true,
            alphaTest: 0.08,
            opacity: u.acted ? 0.72 : 1.0,
          });
          for (let i = 0; i < squadCount; i++) {
            const slot = formationOffsets[i];
            const sp = new THREE.Sprite(spriteMat);
            sp.scale.set(slot.scale, slot.scale, 1);
            sp.position.set(slot.x, slot.scale * 0.5 + 0.08, slot.z);
            sp.renderOrder = slot.order;
            group.add(sp);
          }
        } else {
          const fallback = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.42, 1.3, 12),
            new THREE.MeshStandardMaterial({ color: fColor, roughness: 0.45 })
          );
          fallback.position.y = 0.75;
          fallback.castShadow = true;
          group.add(fallback);
        }

        // 軍陣後方勢力色 3D 飄動戰旗
        const uPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.85, 6), poleMat);
        uPole.position.set(-fx * 0.46, 0.96, -fz * 0.46);
        group.add(uPole);

        const uFlagGeo = new THREE.BoxGeometry(0.56, 0.34, 0.03);
        uFlagGeo.translate(0.28, 0, 0);
        const uFlag = new THREE.Mesh(
          uFlagGeo,
          new THREE.MeshStandardMaterial({ color: fColor, roughness: 0.55 })
        );
        uFlag.position.set(-fx * 0.46, 1.72, -fz * 0.46);
        group.add(uFlag);
        st.flags.push(uFlag);

        // 透明碰撞圓柱（點選雕像本體即可選取或攻擊）
        const hitCyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.88, 0.88, 2.05, 12),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
        );
        hitCyl.position.y = 1.02;
        hitCyl.userData = { col: u.col, row: u.row, unitId: u.id };
        group.add(hitCyl);
        st.pickables.push(hitCyl);

        // 瘦身浮動名牌（奇偶列微幅錯高防重疊）
        const statusChar = u.routed ? '潰' : u.confusedTurns > 0 ? '混' : u.synergyBuff ? '連' : null;
        const badgeTex = createUnitBadgeTexture(
          u.generalName,
          u.soldiers,
          u.morale,
          fColor,
          statusChar,
          u.isCommander
        );
        const badge = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: badgeTex,
            transparent: true,
            depthTest: false,
          })
        );
        badge.scale.set(1.68, 0.47, 1);
        badge.position.set(0, (u.row & 1) === 0 ? 2.12 : 2.34, 0);
        badge.renderOrder = 22;
        group.add(badge);

        const prev = prevNodePositions.get(u.id);
        if (prev && (Math.abs(prev.x - w.x) > 0.08 || Math.abs(prev.z - w.z) > 0.08)) {
          group.position.set(prev.x, prev.y, prev.z);
          st.unitPosAnim.set(u.id, {
            fromX: prev.x,
            fromY: prev.y,
            fromZ: prev.z,
            toX: w.x,
            toY: topY,
            toZ: w.z,
            startedAt: performance.now(),
          });
        }

        st.unitGroup.add(group);
        st.unitNodeMap.set(u.id, group);
      }
    };

    rebuildDynamicRef.current = rebuildDynamic;
    rebuildDynamic();
  }, [battle, selectedUnitId, reachable, attackableUnits, attackableStructs, activeTactic, playerFactionId]);

  // 3D 拋物線特效／浮動傷害字
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;
    for (const fx of fxList) {
      if (st.fxCreated.has(fx.id)) continue;
      const g = new THREE.Group();
      if (fx.kind === 'projectile' && typeof fx.fromCol === 'number' && typeof fx.fromRow === 'number') {
        const proj = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 10, 10),
          new THREE.MeshBasicMaterial({ color: '#ffd97d' })
        );
        proj.name = 'proj';
        const fromW = hexToWorld(fx.fromCol, fx.fromRow);
        proj.position.set(fromW.x, 1.4, fromW.z);
        proj.renderOrder = 25;
        g.add(proj);
      }
      const txtTex = createFloatingTextTexture(fx.text, fx.color);
      const txt = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: txtTex, transparent: true, depthTest: false })
      );
      txt.name = 'txt';
      txt.scale.set(2.8, 0.7, 1);
      const toW = hexToWorld(fx.toCol, fx.toRow);
      txt.position.set(toW.x, 2.7, toW.z);
      txt.renderOrder = 30;
      g.add(txt);
      st.fxGroup.add(g);
      st.fxCreated.set(fx.id, { group: g, fx });
    }
  }, [fxList]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        cursor: 'grab',
      }}
    />
  );
};
