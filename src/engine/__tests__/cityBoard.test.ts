import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CULTURE_ART } from '../../data/assets';
import { CULTURES } from '../../data/cultures';
import {
  CITY_BOARD_BASE_SIZE,
  CITY_BOARD_SELECTED_ZOOM,
  CITY_GROUND_ART_SIZE,
  CITY_WALL_HEIGHT,
  CITY_WALL_RADIUS,
  SELECTION_RING_MARGIN,
  buildCityBoardCanvas,
  buildSelectionRingCanvas,
  getCityBoardCenterY,
  getCityBoardLabelY,
  getCityBoardSize,
  getCityBoardTextureKey,
  getSelectionRingSize,
  isCitySelected,
  shouldShowCityBoard,
} from '../../utils/cityBoard';

// 與 cultureArt.test.ts 同一做法：用 import.meta.glob 驗證貼圖檔確實在磁碟上。
const artFiles = import.meta.glob('/public/assets/cultures/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

describe('3D city board（文化圖城市本體）', () => {
  it('provides a board image for all 14 cultures', () => {
    expect(Object.keys(CULTURE_ART)).toHaveLength(14);
    const keys = Object.keys(artFiles);
    // v10：西非圈尚無專屬圖（暫用伊斯蘭圖佔位），磁碟上只有 13 張文化貼圖
    expect(keys).toHaveLength(13);
    for (const id of Object.keys(CULTURES)) {
      const expected = id === 'west_african' ? '/assets/cultures/islamic.webp' : `/assets/cultures/${id}.webp`;
      expect(CULTURE_ART[id as keyof typeof CULTURE_ART]).toBe(expected);
      if (id === 'west_african') continue;
      expect(
        keys.some((k) => k.endsWith(`/cultures/${id}.webp`)),
        `${id} 缺少看板圖 /assets/cultures/${id}.webp`,
      ).toBe(true);
    }
  });

  it('sizes the board by city level (Lv.1–5), higher level is bigger', () => {
    expect(getCityBoardSize(1, false)).toBeCloseTo(CITY_BOARD_BASE_SIZE + 0.15, 9);
    expect(getCityBoardSize(5, false)).toBeCloseTo(CITY_BOARD_BASE_SIZE + 0.75, 9);
    expect(getCityBoardSize(3, false)).toBeGreaterThan(getCityBoardSize(1, false));
    expect(getCityBoardSize(5, false)).toBeGreaterThan(getCityBoardSize(3, false));
    // 等級外的值夾限在 1–5
    expect(getCityBoardSize(0, false)).toBe(getCityBoardSize(1, false));
    expect(getCityBoardSize(9, false)).toBe(getCityBoardSize(5, false));
  });

  it('enlarges the whole board 2.5x when its hex is selected, and restores on deselect', () => {
    expect(CITY_BOARD_SELECTED_ZOOM).toBe(2.5);
    for (const scale of [1, 2, 3, 4, 5]) {
      expect(getCityBoardSize(scale, true)).toBeCloseTo(
        getCityBoardSize(scale, false) * CITY_BOARD_SELECTED_ZOOM,
        9,
      );
      expect(getCityBoardSize(scale, true)).toBeGreaterThan(getCityBoardSize(scale, false));
    }
  });

  it('shows the popup board only when its hex is selected', () => {
    expect(shouldShowCityBoard(true)).toBe(true);
    expect(shouldShowCityBoard(false)).toBe(false);
  });

  it('lifts the popup board centre and the nameplate above the enlarged board', () => {
    const small = getCityBoardSize(1, false);
    const big = getCityBoardSize(1, true);
    // 彈出立牌底邊高出城牆（離地 0.7），中心在半邊長之上
    expect(getCityBoardCenterY(small)).toBeCloseTo(small / 2 + 0.7, 9);
    expect(getCityBoardCenterY(big)).toBeGreaterThan(getCityBoardCenterY(small));
    // 名牌永遠在彈出立牌頂端之上（放大後也一樣）
    expect(getCityBoardLabelY(small)).toBeGreaterThan(getCityBoardCenterY(small) + small / 2);
    expect(getCityBoardLabelY(big)).toBeGreaterThan(getCityBoardCenterY(big) + big / 2);
  });

  it('keeps the ground art inside the wall ring', () => {
    // 地面文化圖圓盤直徑小於城牆環直徑，收在城牆內
    expect(CITY_GROUND_ART_SIZE).toBeLessThan(CITY_WALL_RADIUS * 2);
    expect(CITY_WALL_RADIUS).toBeGreaterThan(0);
    expect(CITY_WALL_HEIGHT).toBeGreaterThan(0);
  });

  it('selects a city only when the selected hex is that city hex', () => {
    expect(isCitySelected('5,7', 5, 7)).toBe(true);
    expect(isCitySelected('5,7', 5, 8)).toBe(false);
    expect(isCitySelected('5,7', 6, 7)).toBe(false);
    expect(isCitySelected(null, 5, 7)).toBe(false);
  });

  it('keys the board texture by culture and faction colour', () => {
    expect(getCityBoardTextureKey('mongol', '#c98a2c')).toBe('mongol|#c98a2c');
    expect(getCityBoardTextureKey('mongol', '#123456')).not.toBe(
      getCityBoardTextureKey('mongol', '#c98a2c'),
    );
    expect(getCityBoardTextureKey('japanese', '#c98a2c')).not.toBe(
      getCityBoardTextureKey('mongol', '#c98a2c'),
    );
  });

  it('does not throw in a non-browser (node) environment: board canvas is null', () => {
    expect(buildCityBoardCanvas(null, '#c98a2c', '哈拉和林')).toBeNull();
  });

  it('shows the selection ring only around a selected popup, hugging its edge', () => {
    // 無縫修正（2026-12-21）：邊框不再烤進看板紋理，改由獨立選取環
    // Sprite 另外掛上；環邊長＝立牌邊長＋固定餘量，剛好套住外緣。
    expect(SELECTION_RING_MARGIN).toBeGreaterThan(0);
    for (const scale of [1, 3, 5]) {
      const size = getCityBoardSize(scale, true);
      expect(getSelectionRingSize(size)).toBeCloseTo(size + SELECTION_RING_MARGIN, 9);
      expect(getSelectionRingSize(size)).toBeGreaterThan(size);
    }
  });

  it('does not throw in a non-browser (node) environment: selection ring canvas is null', () => {
    expect(buildSelectionRingCanvas('#c98a2c')).toBeNull();
  });

  it('never raycasts the board: picking only intersects the terrain mesh', () => {
    // ThreeMapCanvas 的 getRaycastHit 只對 terrainMesh 做
    // raycaster.intersectObject(terrainMesh, false)，看板 Sprite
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
    board.scale.set(6, 6, 1);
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
