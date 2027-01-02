import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DIORAMA_PLINTH_HEIGHT,
  DIORAMA_SKIRT_BOTTOM_Y,
  buildTerrainSkirtGeometry,
  createDioramaPlinth,
  updateTerrainSkirtGeometry,
} from '../utils/dioramaBorder';
import { clampCameraTarget, computeCameraPanBounds } from '../utils/mapCameraBounds';

const WORLD_W = 568.8889;
const WORLD_D = 320.0;
const WATER_Y = 0.04;

describe('computeCameraPanBounds', () => {
  it('tightens south bound below old 0.44 * WORLD_D at normal play distance', () => {
    const bounds = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 95,
      pitch: 0.96,
      yaw: 0,
      fovDeg: 44,
      aspect: 16 / 9,
      lookAtY: 0.8,
    });

    expect(bounds.maxZ).toBeLessThan(WORLD_D * 0.44);
    expect(bounds.minZ).toBeLessThan(0);
    expect(bounds.minX).toBeLessThan(0);
    expect(bounds.maxX).toBeGreaterThan(0);
    // Roughly 123.5 on south edge so bottom frustum ray stays within +WORLD_D/2
    expect(bounds.maxZ).toBeGreaterThan(100);
    expect(bounds.maxZ).toBeLessThan(135);
  });

  it('expands reachable bounds when zoomed in so edge hexes stay accessible', () => {
    const normal = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 95,
      pitch: 0.96,
      yaw: 0,
      fovDeg: 44,
      aspect: 16 / 9,
    });
    const zoomedIn = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 35,
      pitch: 0.96,
      yaw: 0,
      fovDeg: 44,
      aspect: 16 / 9,
    });

    expect(zoomedIn.maxZ).toBeGreaterThan(normal.maxZ);
    expect(zoomedIn.minZ).toBeLessThan(normal.minZ);
    expect(zoomedIn.maxX).toBeGreaterThan(normal.maxX);
    expect(zoomedIn.minX).toBeLessThan(normal.minX);
  });

  it('collapses bounds cleanly without NaN or inversion when zoomed far out', () => {
    const bounds = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 360,
      pitch: 0.96,
      yaw: 0,
      fovDeg: 44,
      aspect: 16 / 9,
    });

    expect(Number.isFinite(bounds.minX)).toBe(true);
    expect(Number.isFinite(bounds.maxX)).toBe(true);
    expect(Number.isFinite(bounds.minZ)).toBe(true);
    expect(Number.isFinite(bounds.maxZ)).toBe(true);
    expect(bounds.minX).toBeLessThanOrEqual(bounds.maxX);
    expect(bounds.minZ).toBeLessThanOrEqual(bounds.maxZ);
    expect(Math.abs((bounds.minX + bounds.maxX) * 0.5)).toBeLessThanOrEqual(WORLD_W * 0.125);
    expect(Math.abs((bounds.minZ + bounds.maxZ) * 0.5)).toBeLessThanOrEqual(WORLD_D * 0.125);
  });

  it('keeps south bound tight at flat pitch without yanking northern view southward', () => {
    const bounds = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 95,
      pitch: 0.56,
      yaw: 0,
      fovDeg: 44,
      aspect: 16 / 9,
    });

    expect(bounds.maxZ).toBeLessThan(WORLD_D * 0.44);
    expect(bounds.minZ).toBeLessThan(0);
  });

  it('produces mirror-symmetric X bounds under opposite yaw angles', () => {
    const posYaw = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 95,
      pitch: 0.96,
      yaw: 0.5,
      fovDeg: 44,
      aspect: 16 / 9,
    });
    const negYaw = computeCameraPanBounds({
      worldW: WORLD_W,
      worldD: WORLD_D,
      distance: 95,
      pitch: 0.96,
      yaw: -0.5,
      fovDeg: 44,
      aspect: 16 / 9,
    });

    expect(negYaw.minX).toBeCloseTo(-posYaw.maxX, 5);
    expect(negYaw.maxX).toBeCloseTo(-posYaw.minX, 5);
    expect(negYaw.minZ).toBeCloseTo(posYaw.minZ, 5);
    expect(negYaw.maxZ).toBeCloseTo(posYaw.maxZ, 5);
  });

  it('clamps targets cleanly via clampCameraTarget', () => {
    const bounds = { minX: -100, maxX: 100, minZ: -60, maxZ: 80 };
    expect(clampCameraTarget(-200, 120, bounds)).toEqual({ x: -100, z: 80 });
    expect(clampCameraTarget(25, -10, bounds)).toEqual({ x: 25, z: -10 });
  });
});

describe('dioramaBorder', () => {
  const segX = 4;
  const segZ = 3;
  // South half (wz > 0) = ocean below WATER_Y; North half (wz <= 0) = land rising with reliefScale
  const sampleWorldY = (wx: number, wz: number, reliefScale: number) =>
    wz > 0 ? -0.8 : (2.0 + Math.abs(wx) * 0.01) * reliefScale;

  it('builds exact vertex/index counts with outward normals for all 4 edges', () => {
    const geo = buildTerrainSkirtGeometry({
      worldW: 100,
      worldD: 60,
      segX,
      segZ,
      waterY: WATER_Y,
      reliefScale: 1.0,
      sampleWorldY,
      waterTintHex: '#245c7d',
    });

    const expectedCols = (segX + 1) * 2 + (segZ + 1) * 2;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const idx = geo.index!;

    expect(pos.count).toBe(expectedCols * 2);
    expect(idx.count).toBe((segX * 2 + segZ * 2) * 6);

    // First column = South edge (+Z)
    expect(norm.getX(0)).toBe(0);
    expect(norm.getY(0)).toBe(0);
    expect(norm.getZ(0)).toBe(1);

    // Start of North edge (-Z)
    const northStart = (segX + 1) * 2;
    expect(norm.getZ(northStart)).toBe(-1);

    // Start of East edge (+X)
    const eastStart = (segX + 1) * 4;
    expect(norm.getX(eastStart)).toBe(1);

    // Start of West edge (-X)
    const westStart = (segX + 1) * 4 + (segZ + 1) * 2;
    expect(norm.getX(westStart)).toBe(-1);
  });

  it('snaps ocean edge tops to WATER_Y and matches land edge tops to sampleWorldY', () => {
    const geo = buildTerrainSkirtGeometry({
      worldW: 100,
      worldD: 60,
      segX,
      segZ,
      waterY: WATER_Y,
      reliefScale: 1.0,
      sampleWorldY,
      waterTintHex: '#245c7d',
    });
    const pos = geo.attributes.position as THREE.BufferAttribute;

    // South edge (wz = +30 > 0) is ocean -> snaps to WATER_Y
    expect(pos.getY(0)).toBeCloseTo(WATER_Y, 5);
    expect(pos.getY(1)).toBeCloseTo(DIORAMA_SKIRT_BOTTOM_Y, 5);

    // North edge (wz = -30 <= 0) starts at (wx=+50, wz=-30) -> land
    const northStart = (segX + 1) * 2;
    expect(pos.getY(northStart)).toBeCloseTo(sampleWorldY(50, -30, 1.0), 5);
    expect(pos.getY(northStart + 1)).toBeCloseTo(DIORAMA_SKIRT_BOTTOM_Y, 5);
  });

  it('updates top heights and water cross-section colors in-place when style changes', () => {
    const geo = buildTerrainSkirtGeometry({
      worldW: 100,
      worldD: 60,
      segX,
      segZ,
      waterY: WATER_Y,
      reliefScale: 1.0,
      sampleWorldY,
      waterTintHex: '#1f7494',
    });
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const southRedBefore = col.getX(0);
    const northStart = (segX + 1) * 2;
    const northHeightBefore = pos.getY(northStart);

    updateTerrainSkirtGeometry(geo, {
      worldW: 100,
      worldD: 60,
      segX,
      segZ,
      waterY: WATER_Y,
      reliefScale: 1.4,
      sampleWorldY,
      waterTintHex: '#486e75',
    });

    expect(pos.getY(northStart)).toBeCloseTo(northHeightBefore * 1.4, 5);
    expect(col.getX(0)).not.toBeCloseTo(southRedBefore, 3);
  });

  it('creates bronze trim and walnut base plinth sitting entirely below WATER_Y', () => {
    const plinth = createDioramaPlinth(WORLD_W, WORLD_D, DIORAMA_SKIRT_BOTTOM_Y);
    const meshes: THREE.Mesh[] = [];
    plinth.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });

    expect(meshes.length).toBe(2);
    const trim = meshes.find((m) => m.name === 'diorama-bronze-trim');
    const walnut = meshes.find((m) => m.name === 'diorama-walnut-base');
    expect(trim).toBeDefined();
    expect(walnut).toBeDefined();

    const trimBox = new THREE.Box3().setFromObject(trim!);
    const walnutBox = new THREE.Box3().setFromObject(walnut!);
    expect(trimBox.max.y).toBeLessThan(WATER_Y);
    expect(walnutBox.max.y).toBeLessThan(WATER_Y);
    expect(walnutBox.min.y).toBeCloseTo(DIORAMA_SKIRT_BOTTOM_Y - 0.6 - DIORAMA_PLINTH_HEIGHT, 5);
  });
});
