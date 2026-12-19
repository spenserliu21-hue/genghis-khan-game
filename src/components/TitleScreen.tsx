import React, { useState } from 'react';
import { Crown, FolderOpen, Map, Play, Shield } from 'lucide-react';
import { CITY_BANNERS, MAP_STYLE_ORDER, MAP_STYLES, RULER_PORTRAITS } from '../data/assets';
import { CULTURES } from '../data/cultures';
import { CITY_SEEDS, FACTION_SEEDS } from '../data/eurasiaMap';
import type { MapStyleId } from '../types/game';

interface TitleScreenProps {
  hasSavedGames: boolean;
  onStartNewGame: (factionId: string, mapStyle: MapStyleId) => void;
  onOpenLoadModal: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSavedGames,
  onStartNewGame,
  onOpenLoadModal,
}) => {
  const [selectedFactionId, setSelectedFactionId] = useState<string>('mongol');
  const [selectedMapStyle, setSelectedMapStyle] = useState<MapStyleId>('style_a');
  const selectedSeed = FACTION_SEEDS.find((f) => f.id === selectedFactionId) ?? FACTION_SEEDS[0];

  return (
    <div className="title-screen">
      <div className="title-hero">
        <span className="title-badge">240 × 100 3D 歐亞立體全圖（含日本）｜ 文化貿易大戰略</span>
        <h1>蒼狼紀元：歐亞霸業</h1>
        <p>
          西元 1206 年春，鐵木真於斡難河畔登基稱汗，而西方歐陸、中亞花剌子模、河西西夏、中原金宋亦群雄並起。
          選擇你喜歡的 3D 歐亞地圖風格，沿著大河修築商道、派遣跨文化商隊並一統四方！
        </p>
      </div>

      {/* Selected Culture Panorama Preview */}
      <div className="title-banner-preview">
        <img
          src={CITY_BANNERS[selectedSeed.culture]}
          alt={CULTURES[selectedSeed.culture].name}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="title-banner-scrim">
          <span>{CULTURES[selectedSeed.culture].name}</span>
          <strong>
            {selectedSeed.name} · {selectedSeed.rulerName}
          </strong>
        </div>
      </div>

      {/* 4-Style 3D Map Selector */}
      <section className="map-style-section">
        <div className="map-style-heading">
          <Map size={15} color="#f0c067" />
          <span>選擇 3D 歐亞大陸地圖風格（進入遊戲後仍可於右上角即時切換）</span>
        </div>
        <div className="map-style-grid">
          {MAP_STYLE_ORDER.map((styleId) => {
            const def = MAP_STYLES[styleId];
            const isSelected = selectedMapStyle === styleId;
            return (
              <button
                key={styleId}
                type="button"
                className={`map-style-card ${isSelected ? 'selected' : ''}`}
                onClick={() => setSelectedMapStyle(styleId)}
              >
                <div className="map-style-thumb-wrap">
                  <img
                    className="map-style-thumb"
                    src={def.texturePath}
                    alt={def.name}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                  {isSelected && <span className="map-style-check">已選擇</span>}
                </div>
                <div className="map-style-info">
                  <strong>{def.name}</strong>
                  <span>{def.subtitle}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="faction-grid">
        {FACTION_SEEDS.map((faction) => {
          const culture = CULTURES[faction.culture];
          const cities = CITY_SEEDS.filter((c) => c.factionId === faction.id).map((c) => c.name);
          const isSelected = selectedFactionId === faction.id;

          return (
            <button
              key={faction.id}
              type="button"
              className={`faction-card ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedFactionId(faction.id)}
            >
              <div className="faction-card-row">
                <img
                  className="ruler-card-portrait"
                  src={RULER_PORTRAITS[faction.id]}
                  alt={faction.rulerName}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="faction-card-top">
                    <div className="faction-name-row">
                      <span className="faction-dot" style={{ backgroundColor: faction.color }} />
                      <strong>{faction.name}</strong>
                    </div>
                    <span className="culture-pill">{culture.shortName}</span>
                  </div>

                  <div className="faction-meta">
                    <span>
                      <Crown size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      {faction.rulerName}
                    </span>
                    <span>
                      <Shield size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      {cities.slice(0, 3).join('、')}
                      {cities.length > 3 ? ` 等${cities.length}城` : ''}
                    </span>
                  </div>

                  <p className="faction-desc">{faction.description}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="title-actions">
        <button
          type="button"
          className="btn btn-primary btn-start"
          onClick={() => onStartNewGame(selectedFactionId, selectedMapStyle)}
        >
          <Play size={17} />
          以「{selectedSeed.name}」× {MAP_STYLES[selectedMapStyle].shortName} 展開霸業
        </button>

        {hasSavedGames && (
          <button type="button" className="btn btn-start" onClick={onOpenLoadModal}>
            <FolderOpen size={17} />
            讀取存檔繼續遊玩
          </button>
        )}
      </div>
    </div>
  );
};
