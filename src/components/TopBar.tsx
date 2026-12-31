import React from 'react';
import {
  BookOpen,
  Bot,
  Building2,
  ClipboardList,
  Coins,
  Crown,
  FastForward,
  FolderOpen,
  Handshake,
  Home,
  MapPin,
  Save,
  Shield,
  Sparkles,
  Truck,
  Users,
  Volume2,
  VolumeX,
  Wheat,
} from 'lucide-react';
import { RULER_PORTRAITS } from '../data/assets';
import { CULTURES, SEASON_LABELS } from '../data/cultures';
import { getFactionSummary } from '../engine/gameEngine';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { defaultMonthForSeason, HALF_MONTH_LABELS } from '../utils/calendar';
import { getFactionCulturePoints, hasAnyAffordableCultureNode } from '../engine/cultureTree';
import type { GameState } from '../types/game';
import { FactionColorButton } from './FactionColorButton';

interface TopBarProps {
  state: GameState;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onEndTurn: () => void;
  onChangeFactionColor?: (factionId: string, color: string, accentColor?: string) => void;
  onOpenFactionCulture: () => void;
  onOpenCultureTrade: () => void;
  onOpenIntelligence: () => void;
  onOpenDiplomacy: () => void;
  onOpenRoyalFamily: () => void;
  onOpenGeneralRoster: () => void;
  onOpenTalentDiscovery: () => void;
  onOpenRoster: (mode: 'cities' | 'units' | 'caravans') => void;
  onOpenSaveLoad: () => void;
  onOpenHelp: () => void;
  onReturnTitle: () => void;
  onQuickSave: () => void;
  onToggleNationDelegation: () => void;
  onSecretSeasonClick?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  state,
  soundEnabled,
  onToggleSound,
  onEndTurn,
  onChangeFactionColor,
  onOpenFactionCulture,
  onOpenCultureTrade,
  onOpenIntelligence,
  onOpenDiplomacy,
  onOpenRoyalFamily,
  onOpenGeneralRoster,
  onOpenTalentDiscovery,
  onOpenRoster,
  onOpenSaveLoad,
  onOpenHelp,
  onReturnTitle,
  onQuickSave,
  onToggleNationDelegation,
  onSecretSeasonClick,
}) => {
  const faction = state.factions[state.playerFactionId];
  const summary = getFactionSummary(state, state.playerFactionId);
  const culture = faction ? CULTURES[faction.culture] : null;
  const portraitSrc = faction
    ? faction.rulerPortraitUrl || RULER_PORTRAITS[faction.id]
    : undefined;
  const canDiscoverTalent = state.lastTalentDiscoveryYear < state.year;
  const culturePoints = getFactionCulturePoints(state, state.playerFactionId);
  const canUnlockCulture = hasAnyAffordableCultureNode(state, state.playerFactionId);
  // Phase 4：王室角標＝待嫁公主數＋未成年王室子嗣數。
  const royalBadge =
    (faction?.princesses?.length ?? 0) +
    Object.values(state.generals).filter(
      (g) => g.isRoyalChild && g.status === 'unborn' && g.factionId === state.playerFactionId
    ).length;

  const curMonth = state.month ?? defaultMonthForSeason(state.season);
  const curHalf = state.halfMonth ?? 'early';

  return (
    <header className="top-bar">
      <div className="top-left">
        <div
          className="season-badge"
          onClick={onSecretSeasonClick}
          title={`第 ${state.turn} 回合（1 回合＝半個月 15 天）· ${state.lifespanMode === 'historical' ? '史實壽命' : '架空長壽'}`}
        >
          <span>
            {state.year}年{curMonth}月{HALF_MONTH_LABELS[curHalf]}（{SEASON_LABELS[state.season]}）
          </span>
          <span className="hide-compact" style={{ fontSize: 11, color: '#bba98b', fontWeight: 400 }}>
            第{state.turn}回合
          </span>
        </div>

        {faction && (
          <div
            className="faction-banner"
            title={`${faction.name} · 君主：${faction.rulerName}（${culture?.shortName ?? ''}）`}
          >
            {portraitSrc && (
              <img
                className="ruler-avatar"
                src={portraitSrc}
                alt={faction.rulerName}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            )}
            {onChangeFactionColor ? (
              <FactionColorButton
                factionId={faction.id}
                factionName={faction.name}
                color={faction.color}
                size={12}
                title="點擊更改我方勢力顏色"
                onChangeColor={onChangeFactionColor}
              />
            ) : (
              <span
                className="faction-dot"
                style={{ backgroundColor: faction.color, width: 10, height: 10, flexShrink: 0 }}
              />
            )}
            <strong>{faction.name}</strong>
            <span className="hide-compact" style={{ color: '#bba98b', fontSize: 12 }}>
              {faction.rulerName}
            </span>
          </div>
        )}
      </div>

      <div className="top-center">
        <div className="stat-chip" title="國庫金錢（每半月稅收，不含商隊單趟抵達收益）">
          <Coins size={14} color="#e5b95c" />
          <strong>{faction?.gold.toLocaleString() ?? 0}</strong>
          <span className="delta">+{summary.goldIncome}</span>
        </div>

        <div className="stat-chip" title="國庫糧草（9月大秋收；華南／東南亞／印度／日本5月下旬加收夏糧；平日僅牧場微產）">
          <Wheat size={14} color="#9cd177" />
          <strong>{faction?.food.toLocaleString() ?? 0}</strong>
          <span className="delta">+{summary.foodIncome}</span>
        </div>

        <div className="stat-chip hide-compact" title="支配都市與領土總人口">
          <MapPin size={13} color="#f0c067" />
          <span>{summary.cityCount}城</span>
          <span style={{ color: '#755b39' }}>|</span>
          <Users size={13} color="#a9c6e8" />
          <span>{summary.totalPopulation.toLocaleString()}</span>
        </div>

        <div className="roster-pill-group">
          <button type="button" className="btn btn-sm" onClick={() => onOpenRoster('cities')} title="開啟我方都市清單">
            <Building2 size={13} color="#f0c067" />
            <span>{summary.cityCount}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => onOpenRoster('units')} title="開啟我方部隊清單">
            <Shield size={13} color="#82d1a3" />
            <span>{summary.unitCount}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => onOpenRoster('caravans')} title="開啟我方商隊清單">
            <Truck size={13} color="#ffd670" />
            <span>{summary.caravanCount}</span>
          </button>
        </div>
      </div>

      <div className="top-right">
        <button type="button" className="btn btn-sm" onClick={onOpenIntelligence} title="情報總覽（全武將／都市／勢力／部隊／寶物可排序報表）">
          <ClipboardList size={13} color="#f5ce74" />
          情報
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenDiplomacy} title="外交：與 13 大勢力的關係、8 項外交命令">
          <Handshake size={13} color="#a8d5ff" />
          外交
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenRoyalFamily} title="王室：後宮宴飲、王室子嗣與導師、待嫁公主與一門聯姻">
          <Crown size={13} color="#f0c067" />
          王室{royalBadge > 0 ? `(${royalBadge})` : ''}
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenGeneralRoster} title={`開啟 ${HISTORICAL_GENERALS_400.length} 位歐亞武將名鑑與血緣`}>
          <Users size={13} color="#a8ccf5" />
          武將
        </button>
        <button
          type="button"
          className={`btn btn-sm ${canDiscoverTalent ? 'btn-talent-ready' : ''}`}
          onClick={onOpenTalentDiscovery}
          title={canDiscoverTalent ? '本年度尚可舉賢發掘 1 位新武將！' : '本年度已舉賢，明年春季重置'}
        >
          <Sparkles size={13} color={canDiscoverTalent ? '#ffe078' : '#9c8a6e'} />
          舉賢{canDiscoverTalent ? '(1)' : ''}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${canUnlockCulture ? 'btn-talent-ready' : ''}`}
          onClick={onOpenFactionCulture}
          title={`勢力文化典章（目前 ${culturePoints} 文化點${canUnlockCulture ? '，有可解鎖典章！' : ''}）`}
          style={
            canUnlockCulture
              ? { borderColor: 'rgba(255, 216, 107, 0.72)', color: '#ffe89c' }
              : undefined
          }
        >
          <Sparkles size={13} color={canUnlockCulture ? '#ffe078' : '#d8b468'} />
          文化 {culturePoints}
        </button>
        <button type="button" className="btn btn-sm" onClick={onOpenCultureTrade} title="商隊貿易總覽">
          <Truck size={13} color="#f0c067" />
          商隊
        </button>
        <button
          type="button"
          className={`btn btn-sm ${state.nationDelegated ? 'btn-delegated-active' : ''}`}
          onClick={onToggleNationDelegation}
          title={
            state.nationDelegated
              ? 'AI 正在接管全國，點擊立即解除委任回歸手動控制'
              : '全國委任：委託 AI 接管我方全國內政、外交與作戰'
          }
        >
          <Bot size={13} color={state.nationDelegated ? '#fff4cf' : '#9edbff'} />
          {state.nationDelegated ? '解除委任' : '委任'}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={onToggleSound}
          title={soundEnabled ? '關閉遊戲音效' : '開啟遊戲音效'}
        >
          {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        <button type="button" className="btn btn-sm btn-icon" onClick={onQuickSave} title="快速存檔至自動槽">
          <Save size={14} />
        </button>
        <button type="button" className="btn btn-sm btn-icon" onClick={onOpenSaveLoad} title="存讀檔管理">
          <FolderOpen size={14} />
        </button>
        <button type="button" className="btn btn-sm btn-icon" onClick={onOpenHelp} title="遊戲說明">
          <BookOpen size={14} />
        </button>
        <button type="button" className="btn btn-sm btn-icon" onClick={onReturnTitle} title="回到主選單">
          <Home size={14} />
        </button>
        <button
          type="button"
          className="btn btn-primary btn-next-turn"
          onClick={onEndTurn}
          title="推進半個月（15 天）"
        >
          <FastForward size={15} />
          下一回合
        </button>
      </div>
    </header>
  );
};
