import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { IMPROVEMENT_ART } from '../../data/assets';
import { IMPROVEMENT_LABELS } from '../../data/cultures';
import {
  IMPROVEMENT_BOARD_BASE_SIZE,
  IMPROVEMENT_BOARD_SELECTED_ZOOM,
  IMPROVEMENT_GROUND_LIFT,
  buildImprovementBoardCanvas,
  getImprovementBoardCenterY,
  getImprovementBoardSize,
  getImprovementBoardTextureKey,
  getImprovementGroundY,
  isImprovementSelected,
} from '../../utils/improvementBoard';
import type { ImprovementArtType } from '../../utils/improvementBoard';

// 與 cityBoard.test.ts 同一做法：用 import.meta.glob 驗證貼圖檔確實在磁碟上。
const artFiles = import.meta.glob('/public/assets/improvements/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const NINE_TYPES: ImprovementArtType[] = [
  'farm',
  'pasture',
  'village',
  'market',
  'academy',
  'caravanserai',
  'irrigation_canal',
  'horse_breeding',
  'citadel',
];

describe('3D improvement board（設施圖設施本體）', () => {
  it('provides a board image for all 9 improvements', () => {
    expect(Object.keys(IMPROVEMENT_ART)).toHaveLength(9);
    const keys = Object.keys(artFiles);
    expect(keys).toHaveLength(9);
    for (const type of NINE_TYPES) {
      expect(IMPROVEMENT_ART[type]).toBe(`/assets/improvements/${type}.webp`);
      expect(
        keys.some((k) => k.endsWith(`/improvements/${type}.webp`)),
        `${type} 缺少看板圖 /assets/improvements/${type}.webp`,
      ).toBe(true);
      expect(IMPROVEMENT_LABELS[type]).toBeTruthy();
    }
  });

  it('enlarges the whole board 2.5x when its hex is selected, and restores on deselect', () => {
    expect(IMPROVEMENT_BOARD_SELECTED_ZOOM).toBe(2.5);
    expect(getImprovementBoardSize(false)).toBeCloseTo(IMPROVEMENT_BOARD_BASE_SIZE, 9);
    expect(getImprovementBoardSize(true)).toBeCloseTo(
      IMPROVEMENT_BOARD_BASE_SIZE * IMPROVEMENT_BOARD_SELECTED_ZOOM,
      9,
    );
    expect(getImprovementBoardSize(true)).toBeGreaterThan(getImprovementBoardSize(false));
  });

  it('lifts the board centre above the ground', () => {
    // 彈出立牌的中心高度：立牌底邊離地，中心在半邊長之上
    const size = getImprovementBoardSize(false);
    expect(getImprovementBoardCenterY(size)).toBeCloseTo(size / 2 + 0.35, 9);
    const big = getImprovementBoardSize(true);
    expect(getImprovementBoardCenterY(big)).toBeGreaterThan(getImprovementBoardCenterY(size));
  });

  it('lays the unselected improvement flat on the ground, same footprint as the board', () => {
    // 無縫修正（2026-12-21）：未選取的設施不再是朝向鏡頭的立牌，
    // 而是平貼地面的一張圖（與地同一平面），寬度與立牌底邊相同；
    // 離地高度只夠浮在地形起伏之上、不被吃掉邊緣。
    expect(IMPROVEMENT_GROUND_LIFT).toBeGreaterThan(0);
    expect(IMPROVEMENT_GROUND_LIFT).toBeLessThan(0.2);
    expect(getImprovementGroundY(1.5)).toBeCloseTo(1.5 + IMPROVEMENT_GROUND_LIFT, 9);
    expect(getImprovementGroundY(0)).toBeCloseTo(IMPROVEMENT_GROUND_LIFT, 9);
  });

  it('selects an improvement only when the selected hex is that improvement hex', () => {
    expect(isImprovementSelected('5,7', 5, 7)).toBe(true);
    expect(isImprovementSelected('5,7', 5, 8)).toBe(false);
    expect(isImprovementSelected('5,7', 6, 7)).toBe(false);
    expect(isImprovementSelected(null, 5, 7)).toBe(false);
  });

  it('keys the board texture by improvement type and owner colour', () => {
    expect(getImprovementBoardTextureKey('farm', '#c98a2c')).toBe('farm|#c98a2c');
    expect(getImprovementBoardTextureKey('farm', '#123456')).not.toBe(
      getImprovementBoardTextureKey('farm', '#c98a2c'),
    );
    expect(getImprovementBoardTextureKey('market', '#c98a2c')).not.toBe(
      getImprovementBoardTextureKey('farm', '#c98a2c'),
    );
  });

  it('does not throw in a non-browser (node) environment: board canvas is null', () => {
    expect(buildImprovementBoardCanvas(null, '#c98a2c', '農田')).toBeNull();
  });

  it('never raycasts the board: picking only intersects the terrain mesh', () => {
    // ThreeMapCanvas 的 getRaycastHit 只對 terrainMesh 做
    // raycaster.intersectObject(terrainMesh, false)，設施看板 Sprite
    // 從不列入拾取目標；這裡驗證該機制本身：即使看板擋在鏡頭與
    // 地形之間，對 terrainMesh 的拾取結果也不會包含看板。
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 10, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const terrain = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.MeshBasicMaterial(),
    );
    terrain.rotation.x = -Math.PI / 2;
    scene.add(terrain);
    const board = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.Texture(), transparent: true }),
    );
    board.scale.set(5.5, 5.5, 1);
    board.position.set(0, 3, 0);
    scene.add(board);
    scene.updateMatrixWorld(true);

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hits = raycaster.intersectObject(terrain, false);
    expect(hits).toHaveLength(1);
    expect(hits[0].object).toBe(terrain);
  });
});
