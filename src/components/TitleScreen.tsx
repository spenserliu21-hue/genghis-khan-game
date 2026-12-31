import React, { useState } from 'react';
import { BookOpen, Clapperboard, Crown, Flag, FolderOpen, HeartPulse, Map, Play, Shield, UserPlus } from 'lucide-react';
import { CITY_BANNERS, CULTURE_BANNER_FALLBACK, MAP_STYLE_PICKER_ORDER, MAP_STYLES, RULER_PORTRAITS } from '../data/assets';
import { CONSORT_DATABASE_LIMIT } from '../data/consortDatabase';
import { CULTURES } from '../data/cultures';
import { CITY_SEEDS, FACTION_SEEDS } from '../data/eurasiaMap';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import type {
  CustomFactionDraft,
  CustomGeneralDraft,
  GrowthMode,
  LifespanMode,
  MapStyleId,
  NewGameOptions,
} from '../types/game';
import { loadCustomGenerals } from '../utils/storage';
import { ConsortDatabaseModal } from './ConsortDatabaseModal';
import { CustomCreatorModal } from './CustomCreatorModal';
import EventTheatreModal from './EventTheatreModal';

interface TitleScreenProps {
  hasSavedGames: boolean;
  onStartNewGame: (factionId: string, mapStyle: MapStyleId, options?: NewGameOptions) => void;
  onOpenLoadModal: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSavedGames,
  onStartNewGame,
  onOpenLoadModal,
}) => {
  const [selectedFactionId, setSelectedFactionId] = useState<string>('mongol');
  const [selectedMapStyle, setSelectedMapStyle] = useState<MapStyleId>('style_a');
  const [lifespanMode, setLifespanMode] = useState<LifespanMode>('historical');
  // Phase 4（王室傳承，SPEC §2.4.1）：子嗣成長模式，預設 15 歲成年。
  const [growthMode, setGrowthMode] = useState<GrowthMode>('normal');
  const [customGenerals, setCustomGenerals] = useState<CustomGeneralDraft[]>(() =>
    loadCustomGenerals()
  );
  const [creatorModalTab, setCreatorModalTab] = useState<'general' | 'faction' | null>(null);
  // Phase 3C 劇場：標題畫面事件劇場瀏覽器（不需開局即可看全部 35 則配圖）。
  const [theatreOpen, setTheatreOpen] = useState(false);
  const [consortDbOpen, setConsortDbOpen] = useState(false);

  const selectedSeed = FACTION_SEEDS.find((f) => f.id === selectedFactionId) ?? FACTION_SEEDS[0];

  const handleStartCustomFaction = (customFaction: CustomFactionDraft) => {
    setCreatorModalTab(null);
    onStartNewGame('custom_player', selectedMapStyle, {
      lifespanMode,
      growthMode,
      customGenerals,
      customFaction,
    });
  };

  return (
    <div className="title-screen">
      <div className="title-hero">
        <span className="title-badge">
          240 × 100 3D 歐亞立體全圖 ｜ {FACTION_SEEDS.length} 大勢力 · {CITY_SEEDS.length} 座名城 · {HISTORICAL_GENERALS_400.length} 位歷史武將
        </span>
        <h1>蒼狼紀元：歐亞霸業</h1>
        <p>
          西元 1206 年春，鐵木真於斡難河畔登基稱汗；東瀛鎌倉、高麗王朝、印度德里蘇丹國、西歐聯邦與東歐勢力群雄並起，
          東南亞聯盟與邊疆聯盟亦據守紅河、湄公河與伏爾加草原。
          選擇你喜歡的 3D 歐亞地圖風格，亦可自製武將、開創新勢力，展開跨文化大戰略！
        </p>
      </div>

      {/* Selected Culture Panorama Preview */}
      <div className="title-banner-preview">
        <img
          src={CITY_BANNERS[selectedSeed.culture]}
          alt={CULTURES[selectedSeed.culture].name}
          onError={(e) => {
            // 3D 文化貼圖載入失敗時回退到舊佔位橫幅
            const el = e.currentTarget as HTMLImageElement;
            const fallback = CULTURE_BANNER_FALLBACK[selectedSeed.culture];
            if (el.src !== fallback && !el.src.endsWith(fallback)) el.src = fallback;
            else el.style.display = 'none';
          }}
        />
        <div className="title-banner-scrim">
          <span>{CULTURES[selectedSeed.culture].name}</span>
          <strong>
            {selectedSeed.name} · {selectedSeed.rulerName}
          </strong>
        </div>
      </div>

      {/* Lifespan & Custom Creator Toolbar */}
      <div className="title-config-bar">
        <div className="lifespan-toggle-group">
          <HeartPulse size={15} color="#f0c067" />
          <span style={{ fontSize: 12.5, color: '#d7c3a0' }}>武將壽命：</span>
          <button
            type="button"
            className={`btn btn-sm ${lifespanMode === 'historical' ? 'btn-primary' : ''}`}
            onClick={() => setLifespanMode('historical')}
          >
            史實壽命（老化＋子嗣繼承）
          </button>
          <button
            type="button"
            className={`btn btn-sm ${lifespanMode === 'immortal' ? 'btn-primary' : ''}`}
            onClick={() => setLifespanMode('immortal')}
          >
            架空長壽
          </button>
        </div>

        <div className="lifespan-toggle-group">
          <Crown size={15} color="#f0c067" />
          <span style={{ fontSize: 12.5, color: '#d7c3a0' }}>子嗣成長：</span>
          <button
            type="button"
            className={`btn btn-sm ${growthMode === 'normal' ? 'btn-primary' : ''}`}
            onClick={() => setGrowthMode('normal')}
          >
            標準 15 歲成年
          </button>
          <button
            type="button"
            className={`btn btn-sm ${growthMode === 'fast' ? 'btn-primary' : ''}`}
            onClick={() => setGrowthMode('fast')}
          >
            快速成長 6 年
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCreatorModalTab('general')}
          >
            <UserPlus size={14} color="#f0c067" />
            自製武將工坊（{customGenerals.length}）
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCreatorModalTab('faction')}
          >
            <Flag size={14} color="#82d1a3" />
            創立新勢力開局
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setTheatreOpen(true)}
          >
            <Clapperboard size={14} color="#f0c067" />
            事件劇場（35 則）
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setConsortDbOpen(true)}
          >
            <BookOpen size={14} color="#ff9bb3" />
            后妃資料庫（{CONSORT_DATABASE_LIMIT} 位）
          </button>
        </div>
      </div>

      {/* 4-Style 3D Map Selector */}
      <section className="map-style-section">
        <div className="map-style-heading">
          <Map size={15} color="#f0c067" />
          <span>選擇 3D 歐亞大陸地圖風格（進入遊戲後仍可於右上角即時切換）</span>
        </div>
        <div className="map-style-grid">
          {MAP_STYLE_PICKER_ORDER.map((styleId) => {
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

      <div className="faction-grid faction-grid-12">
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
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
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
                  {faction.advantage && (
                    <p className="faction-desc" style={{ color: '#f0c067' }}>
                      開局優勢：{faction.advantage}
                    </p>
                  )}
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
          onClick={() =>
            onStartNewGame(selectedFactionId, selectedMapStyle, {
              lifespanMode,
              growthMode,
              customGenerals,
            })
          }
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

      {creatorModalTab && (
        <CustomCreatorModal
          initialTab={creatorModalTab}
          customGenerals={customGenerals}
          onChangeCustomGenerals={setCustomGenerals}
          onStartCustomFaction={handleStartCustomFaction}
          onClose={() => setCreatorModalTab(null)}
        />
      )}

      {theatreOpen && <EventTheatreModal onClose={() => setTheatreOpen(false)} />}
      {consortDbOpen && <ConsortDatabaseModal onClose={() => setConsortDbOpen(false)} />}
    </div>
  );
};
