import React, { useState } from 'react';
import { Crown, FolderOpen, Play, Shield } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import { CITY_SEEDS, FACTION_SEEDS } from '../data/eurasiaMap';

interface TitleScreenProps {
  hasSavedGames: boolean;
  onStartNewGame: (factionId: string) => void;
  onOpenLoadModal: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSavedGames,
  onStartNewGame,
  onOpenLoadModal,
}) => {
  const [selectedFactionId, setSelectedFactionId] = useState<string>('mongol');

  return (
    <div className="title-screen">
      <div className="title-hero">
        <span className="title-badge">PHASE 1 MVP ｜ 100 × 50 歐亞大陸六角格大戰略</span>
        <h1>蒼狼紀元：歐亞霸業</h1>
        <p>
          西元 1206 年春，鐵木真於斡難河畔登基稱汗，而西方歐陸、中亞花剌子模、河西西夏、中原金宋亦群雄並起。
          派遣工作隊修築道路、開墾農牧村落、築造新都市，在橫跨歐亞的六角格大地圖上奠定帝國版圖。
        </p>
      </div>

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
              <div className="faction-card-top">
                <div className="faction-name-row">
                  <span
                    className="faction-dot"
                    style={{ backgroundColor: faction.color }}
                  />
                  <strong>{faction.name}</strong>
                </div>
                <span className="culture-pill">{culture.shortName}文化圈</span>
              </div>

              <div className="faction-meta">
                <span>
                  <Crown size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                  君主：{faction.rulerName}
                </span>
                <span>
                  <Shield size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                  初始都市：{cities.join('、')}
                </span>
              </div>

              <p className="faction-desc">{faction.description}</p>
              <div style={{ fontSize: 11.5, color: '#d7c3a0' }}>
                文化特長：{culture.strengths}
              </div>
            </button>
          );
        })}
      </div>

      <div className="title-actions">
        <button
          type="button"
          className="btn btn-primary btn-start"
          onClick={() => onStartNewGame(selectedFactionId)}
        >
          <Play size={17} />
          以「{FACTION_SEEDS.find((f) => f.id === selectedFactionId)?.name}」展開霸業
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
