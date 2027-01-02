import * as THREE from 'three';

export const DIORAMA_SKIRT_BOTTOM_Y = -8.5;
export const DIORAMA_PLINTH_HEIGHT = 5.0;

export interface TerrainSkirtParams {
  worldW: number;
  worldD: number;
  segX: number;
  segZ: number;
  waterY: number;
  reliefScale: number;
  sampleWorldY: (wx: number, wz: number, reliefScale: number) => number;
  waterTintHex?: string;
  bottomY?: number;
}

const LAND_TOP_LOW = new THREE.Color('#7d6347');
const LAND_TOP_HIGH = new THREE.Color('#8d7254');
const LAND_BOTTOM = new THREE.Color('#2e2218');
const WATER_BOTTOM = new THREE.Color('#142636');
const DEFAULT_WATER_TINT = '#245c7d';

function getEdgeCount(segX: number, segZ: number): number {
  return (segX + 1) * 2 + (segZ + 1) * 2;
}

function populateSkirtVertices(
  geo: THREE.BufferGeometry,
  params: TerrainSkirtParams
): void {
  const {
    worldW,
    worldD,
    segX,
    segZ,
    waterY,
    reliefScale,
    sampleWorldY,
    waterTintHex = DEFAULT_WATER_TINT,
    bottomY = DIORAMA_SKIRT_BOTTOM_Y,
  } = params;

  const halfW = worldW * 0.5;
  const halfD = worldD * 0.5;

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const colorAttr = geo.attributes.color as THREE.BufferAttribute;

  const waterTop = new THREE.Color(waterTintHex).multiplyScalar(0.85);
  let vi = 0;

  const writeColumn = (wx: number, wz: number, nx: number, ny: number, nz: number) => {
    const rawY = sampleWorldY(wx, wz, reliefScale);
    const isWater = rawY <= waterY + 0.02;
    const topY = isWater ? waterY : rawY;
    const topCol = isWater ? waterTop : rawY > 4 ? LAND_TOP_HIGH : LAND_TOP_LOW;
    const botCol = isWater ? WATER_BOTTOM : LAND_BOTTOM;

    // Top vertex
    posAttr.setXYZ(vi, wx, topY, wz);
    normAttr.setXYZ(vi, nx, ny, nz);
    colorAttr.setXYZ(vi, topCol.r, topCol.g, topCol.b);
    vi++;

    // Bottom vertex
    posAttr.setXYZ(vi, wx, bottomY, wz);
    normAttr.setXYZ(vi, nx, ny, nz);
    colorAttr.setXYZ(vi, botCol.r, botCol.g, botCol.b);
    vi++;
  };

  // 1. South edge (z = +halfD, x: -halfW -> +halfW), outward normal (0, 0, +1)
  for (let i = 0; i <= segX; i++) {
    const wx = -halfW + (worldW * i) / segX;
    writeColumn(wx, halfD, 0, 0, 1);
  }
  // 2. North edge (z = -halfD, x: +halfW -> -halfW), outward normal (0, 0, -1)
  for (let i = 0; i <= segX; i++) {
    const wx = halfW - (worldW * i) / segX;
    writeColumn(wx, -halfD, 0, 0, -1);
  }
  // 3. East edge (x = +halfW, z: +halfD -> -halfD), outward normal (+1, 0, 0)
  for (let i = 0; i <= segZ; i++) {
    const wz = halfD - (worldD * i) / segZ;
    writeColumn(halfW, wz, 1, 0, 0);
  }
  // 4. West edge (x = -halfW, z: -halfD -> +halfD), outward normal (-1, 0, 0)
  for (let i = 0; i <= segZ; i++) {
    const wz = -halfD + (worldD * i) / segZ;
    writeColumn(-halfW, wz, -1, 0, 0);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  colorAttr.needsUpdate = true;
}

/**
 * Builds an indexed 4-sided cutaway skirt geometry connecting all outer edges
 * of the displaced terrain plane down to `bottomY`, with exact outward normals
 * and earthen/ocean vertex colors.
 */
export function buildTerrainSkirtGeometry(params: TerrainSkirtParams): THREE.BufferGeometry {
  const { segX, segZ } = params;
  const vertCols = getEdgeCount(segX, segZ);
  const vertCount = vertCols * 2;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  let baseCol = 0;
  const sideSegments = [segX, segX, segZ, segZ];
  for (const segs of sideSegments) {
    for (let i = 0; i < segs; i++) {
      const t0 = (baseCol + i) * 2;
      const b0 = t0 + 1;
      const t1 = (baseCol + i + 1) * 2;
      const b1 = t1 + 1;
      // CCW winding when viewed from outside each edge
      indices.push(t0, b0, t1);
      indices.push(t1, b0, b1);
    }
    baseCol += segs + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);

  populateSkirtVertices(geo, params);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Updates top-edge heights and vertex colors of an existing terrain skirt
 * geometry in-place when map style (reliefScale / waterTint) changes.
 */
export function updateTerrainSkirtGeometry(
  geo: THREE.BufferGeometry,
  params: TerrainSkirtParams
): void {
  populateSkirtVertices(geo, params);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

/**
 * Creates a walnut wood plinth slab topped by an antique bronze trim collar
 * that seals the underside of the 3D terrain diorama.
 */
export function createDioramaPlinth(
  worldW: number,
  worldD: number,
  bottomY = DIORAMA_SKIRT_BOTTOM_Y
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'diorama-plinth';

  const trimHeight = 0.6;
  const trimGeo = new THREE.BoxGeometry(worldW + 5.2, trimHeight, worldD + 5.2);
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#8d6e41',
    roughness: 0.45,
    metalness: 0.55,
  });
  const trimMesh = new THREE.Mesh(trimGeo, trimMat);
  trimMesh.name = 'diorama-bronze-trim';
  trimMesh.position.y = bottomY - trimHeight * 0.5;
  trimMesh.receiveShadow = true;
  trimMesh.castShadow = false;
  group.add(trimMesh);

  const plinthGeo = new THREE.BoxGeometry(worldW + 9.0, DIORAMA_PLINTH_HEIGHT, worldD + 9.0);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: '#2b1e15',
    roughness: 0.8,
    metalness: 0.08,
  });
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.name = 'diorama-walnut-base';
  plinthMesh.position.y = bottomY - trimHeight - DIORAMA_PLINTH_HEIGHT * 0.5;
  plinthMesh.receiveShadow = true;
  plinthMesh.castShadow = false;
  group.add(plinthMesh);

  return group;
}
