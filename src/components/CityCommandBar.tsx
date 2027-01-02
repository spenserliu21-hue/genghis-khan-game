import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Crown,
  GripHorizontal,
  Handshake,
  PanelLeftOpen,
  RotateCcw,
  ScrollText,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { useDraggablePanel } from '../hooks/useDraggablePanel';
import { CULTURES, UNIT_COSTS } from '../data/cultures';
import {
  calculateCityPreview,
  getCityBuildableSlotCounts,
  getCityConstructionLabel,
  getCityUpgradeRequirement,
  getCityWorkingRadius,
  getFactionMaxCaravans,
  isGeneralBusy,
} from '../engine/gameEngine';
import {
  ensureCityWarehouse,
  isPortOrRiverCity,
  MILITARY_ORDER_LABELS,
} from '../engine/militaryLogistics';
import type {
  CityConstructionTarget,
  GameState,
  InvestFocus,
  MilitaryJobKind,
  MilitaryOrderKind,
} from '../types/game';

type MenuCategory = 'city' | 'military' | 'personnel' | 'diplomacy' | 'strategy' | 'ruler';

interface CityCommandBarProps {
  state: GameState;
  cityId: string;
  onOpenSidePanel: () => void;
  onInvest: (cityId: string, focus: InvestFocus) => void;
  onStartConstruction?: (cityId: string, target: CityConstructionTarget) => void;
  onCancelConstruction?: (cityId: string) => void;
  onStartResearch?: (cityId: string) => void;
  onCancelResearch?: (cityId: string) => void;
  onOpenMarket: (cityId: string) => void;
  onRecruitWorker: (cityId: string) => void;
  onOpenCaravan: (cityId: string) => void;
  onOpenConvoy: (cityId: string) => void;
  onOpenArmyFormation?: (cityId: string) => void;
  onMilitaryOrder: (cityId: string, kind: MilitaryOrderKind) => void;
  onCancelMilitaryJob: (cityId: string, kind: MilitaryJobKind) => void;
  onSearchGenerals: (cityId: string) => void;
  onOpenRoster: (tab: 'wandering' | 'active') => void;
  onOpenDiplomacy: () => void;
  onOpenRoyalFamily: () => void;
  onOpenBanquet: (cityId: string) => void;
  onOpenTalentDiscovery: (cityId: string) => void;
  onOpenIntelligence: () => void;
  onToggleNationDelegation: () => void;
  onToggleCityDelegation: (cityId: string, val: boolean) => void;
  onUpgradeCity: (cityId: string) => void;
  onReliefCity: (cityId: string) => void;
}

/**
 * 三國志 11 風格：
 * - 左下角精簡「都市狀態小卡」（含規模／腹地半徑、6 種軍備庫存、工坊督造倒數）
 * - 畫面下方置中「都市／軍事／人事／外交／計略／君主」六大類指令列
 * - 滑鼠移至大分類上方自動向上展開子選單（亦支援點擊釘選、ESC 收起）
 */
export const CityCommandBar: React.FC<CityCommandBarProps> = ({
  state,
  cityId,
  onOpenSidePanel,
  onInvest,
  onStartConstruction,
  onCancelConstruction,
  onStartResearch,
  onCancelResearch,
  onOpenMarket,
  onRecruitWorker,
  onOpenCaravan,
  onOpenConvoy,
  onOpenArmyFormation,
  onMilitaryOrder,
  onCancelMilitaryJob,
  onSearchGenerals,
  onOpenRoster,
  onOpenDiplomacy,
  onOpenRoyalFamily,
  onOpenBanquet,
  onOpenTalentDiscovery,
  onOpenIntelligence,
  onToggleNationDelegation,
  onToggleCityDelegation,
  onUpgradeCity,
  onReliefCity,
}) => {
  const [openCat, setOpenCat] = useState<MenuCategory | null>(null);
  const [pinnedCat, setPinnedCat] = useState<MenuCategory | null>(null);
  const {
    containerRef: cardRef,
    isDragging: isCardDragging,
    hasMoved: isCardMoved,
    dragHandleProps: cardDragHandleProps,
    resetOffset: resetCardOffset,
    containerStyle: cardContainerStyle,
  } = useDraggablePanel({
    storageKey: 'gk_panel_offset_city_card',
    reclampDeps: [cityId],
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCat(null);
        setPinnedCat(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setOpenCat(null);
    setPinnedCat(null);
  }, [cityId]);

  const city = state.cities[cityId];
  const { cityGeneralCount, idleGeneralCount } = useMemo(() => {
    if (!city) return { cityGeneralCount: 0, idleGeneralCount: 0 };
    let total = 0;
    let idle = 0;
    for (const g of Object.values(state.generals)) {
      if (g.status === 'active' && g.cityId === city.id && g.factionId === city.factionId) {
        total += 1;
        if (!isGeneralBusy(state, g.id)) {
          idle += 1;
        }
      }
    }
    return { cityGeneralCount: total, idleGeneralCount: idle };
  }, [state, city]);
  if (!city || city.factionId !== state.playerFactionId) return null;

  const wh = ensureCityWarehouse(city);
  const radius = getCityWorkingRadius(city.scale);
  const isPort = isPortOrRiverCity(state, cityId);
  const gov = city.governorGeneralId ? state.generals[city.governorGeneralId] : undefined;
  const activeCat = pinnedCat ?? openCat;
  const banquetDone =
    (state.factions[state.playerFactionId]?.lastBanquetTurn ?? -1) === state.turn;
  const talentDone = state.lastTalentDiscoveryYear >= state.year;
  const buildSlots = useMemo(() => getCityBuildableSlotCounts(state, cityId), [state, cityId]);
  const cityPreview = useMemo(() => calculateCityPreview(state, cityId), [state, cityId]);
  const constructionJob = city.constructionJob ?? null;
  const researchJob = city.researchJob ?? null;
  void onInvest;
  const ownWanderingCount = Object.values(state.generals).filter(
    (g) => g.status === 'wandering' && state.cities[g.cityId]?.factionId === state.playerFactionId
  ).length;
  const factionCaravanCount = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  ).length;
  const maxCaravans = getFactionMaxCaravans(state, state.playerFactionId);

  const closeMenus = () => {
    setOpenCat(null);
    setPinnedCat(null);
  };

  const renderJobSub = (kind: MilitaryJobKind, disabledHint?: string) => {
    const job = city.militaryJobs?.[kind];
    if (job) {
      const gName = state.generals[job.generalId]?.name ?? '武將';
      return (
        <div key={kind} className="san11-submenu-job-row">
          <span>
            {MILITARY_ORDER_LABELS[kind]}（{gName}・剩 {job.remainingTurns} 回合）
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '1px 6px', fontSize: 10.5 }}
            onClick={() => {
              onCancelMilitaryJob(cityId, kind);
              closeMenus();
            }}
          >
            中止
          </button>
        </div>
      );
    }
    return (
      <button
        key={kind}
        type="button"
        className="san11-submenu-item"
        disabled={Boolean(disabledHint)}
        title={disabledHint}
        onClick={() => {
          onMilitaryOrder(cityId, kind);
          closeMenus();
        }}
      >
        <span>{MILITARY_ORDER_LABELS[kind]}</span>
        <span className="san11-submenu-meta">{disabledHint ?? '工期督造'}</span>
      </button>
    );
  };

  const categories: Array<{
    id: MenuCategory;
    label: string;
    icon: React.ReactNode;
    wide?: boolean;
    items: React.ReactNode;
  }> = [
    {
      id: 'city',
      label: '都市',
      icon: <Building2 size={14} />,
      wide: true,
      items: (
        <div className="san11-submenu-cols">
          <div className="san11-submenu-col">
            <div className="san11-submenu-section">腹地營建</div>
            {constructionJob ? (
              <div className="san11-submenu-job-row">
                <span>
                  督建：{getCityConstructionLabel(constructionJob.target)}（
                  {state.generals[constructionJob.generalId]?.name ?? '武將'}・剩 {constructionJob.remainingTurns} 回合）
                </span>
                {onCancelConstruction && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '1px 6px', fontSize: 10.5 }}
                    onClick={() => {
                      onCancelConstruction(cityId);
                      closeMenus();
                    }}
                  >
                    中止
                  </button>
                )}
              </div>
            ) : (
              (
                [
                  'farm',
                  'pasture',
                  'village',
                  'market',
                  'academy',
                  'irrigation_canal',
                  'horse_breeding',
                  'caravanserai',
                  'citadel',
                  'repair_defense',
                ] as CityConstructionTarget[]
              )
                .filter((t) => buildSlots[t]?.unlocked)
                .map((t) => {
                  const slot = buildSlots[t];
                  const disabled = slot.totalSlots <= 0;
                  const meta =
                    t === 'repair_defense'
                      ? `防 ${city.defense}/100`
                      : slot.isSpecial && slot.availableUpgrade > 0
                        ? `空${slot.availableEmpty}/升${slot.availableUpgrade}`
                        : `剩 ${slot.availableEmpty} 格`;
                  return (
                    <button
                      key={t}
                      type="button"
                      className="san11-submenu-item"
                      disabled={disabled}
                      title={disabled ? slot.lockReason : `金 ${slot.goldCost}${slot.foodCost > 0 ? ` / 糧 ${slot.foodCost}` : ''}`}
                      onClick={() => {
                        onStartConstruction?.(cityId, t);
                        closeMenus();
                      }}
                    >
                      <span>{t === 'repair_defense' ? '修繕城防' : `興建${slot.label}`}</span>
                      <span className="san11-submenu-meta">{meta}</span>
                    </button>
                  );
                })
            )}
          </div>
          <div className="san11-submenu-col">
            <div className="san11-submenu-section">都市政務</div>
            {researchJob ? (
              <div className="san11-submenu-job-row">
                <span>
                  興學研鑽（{state.generals[researchJob.generalId]?.name ?? '武將'}・剩 {researchJob.remainingTurns} 回合・+{researchJob.expectedCp}CP）
                </span>
                {onCancelResearch && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '1px 6px', fontSize: 10.5 }}
                    onClick={() => {
                      onCancelResearch(cityId);
                      closeMenus();
                    }}
                  >
                    中止
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="san11-submenu-item"
                disabled={cityPreview.nearbyAcademies === 0}
                title={cityPreview.nearbyAcademies === 0 ? '須先於腹地興建學堂方可執行' : '指派武將研鑽產出勢力文化點'}
                onClick={() => {
                  onStartResearch?.(cityId);
                  closeMenus();
                }}
              >
                <span>興學研鑽</span>
                <span className="san11-submenu-meta">
                  {cityPreview.nearbyAcademies === 0
                    ? '需先建學堂'
                    : `學堂×${cityPreview.nearbyAcademies} · 金80`}
                </span>
              </button>
            )}
            <button type="button" className="san11-submenu-item" onClick={() => { onOpenMarket(cityId); closeMenus(); }}>
              <span>商行市集與倉庫</span><span className="san11-submenu-meta">糧・軍備・特產</span>
            </button>
            <button type="button" className="san11-submenu-item" onClick={() => { onRecruitWorker(cityId); closeMenus(); }}>
              <span>編組工作隊</span>
              <span className="san11-submenu-meta">
                金{UNIT_COSTS.worker.gold}・糧{UNIT_COSTS.worker.food}
              </span>
            </button>
            <button type="button" className="san11-submenu-item" onClick={() => { onOpenCaravan(cityId); closeMenus(); }}>
              <span>商隊組隊（派遣商隊）</span>
              <span className="san11-submenu-meta">
                {factionCaravanCount}/{maxCaravans} 隊
              </span>
            </button>
            <button type="button" className="san11-submenu-item" onClick={() => { onUpgradeCity(cityId); closeMenus(); }}>
              <span>擴建都市規模</span>
              <span className="san11-submenu-meta">
                {(() => {
                  const upgradeReq = getCityUpgradeRequirement(city);
                  if (city.scale >= 5) return '已達 Lv.5';
                  if (upgradeReq.canUpgrade) return `Lv.${city.scale}→${city.scale + 1}`;
                  return `Lv.${city.scale}→${city.scale + 1} · 需${Math.round(upgradeReq.requiredPop / 10000)}萬人`;
                })()}
              </span>
            </button>
            <button type="button" className="san11-submenu-item" onClick={() => { onReliefCity(cityId); closeMenus(); }}>
              <span>賑濟安民</span><span className="san11-submenu-meta">提升民忠</span>
            </button>
            <button type="button" className="san11-submenu-item" onClick={() => { onToggleCityDelegation(cityId, !city.delegated); closeMenus(); }}>
              <span>{city.delegated ? '解除城市委任' : '委任 AI 治理此城'}</span>
              <span className="san11-submenu-meta">{city.delegated ? '委任中' : '手動'}</span>
            </button>
          </div>
        </div>
      ),
    },
    {
      id: 'military',
      label: '軍事',
      icon: <Swords size={14} />,
      items: (
        <>
          <button
            type="button"
            className={`san11-submenu-item ${city.militaryDoneThisTurn?.conscript ? 'is-done' : ''}`}
            disabled={Boolean(city.militaryDoneThisTurn?.conscript)}
            onClick={() => { onMilitaryOrder(cityId, 'conscript'); closeMenus(); }}
          >
            <span>徵兵</span>
            <span className="san11-submenu-meta">
              {city.militaryDoneThisTurn?.conscript ? '✓ 已執行' : `${wh.soldiers.toLocaleString()} 人`}
            </span>
          </button>
          <button
            type="button"
            className={`san11-submenu-item ${city.militaryDoneThisTurn?.horses ? 'is-done' : ''}`}
            disabled={Boolean(city.militaryDoneThisTurn?.horses)}
            onClick={() => { onMilitaryOrder(cityId, 'horses'); closeMenus(); }}
          >
            <span>徵馬</span>
            <span className="san11-submenu-meta">
              {city.militaryDoneThisTurn?.horses ? '✓ 已執行' : `${wh.horses.toLocaleString()} 匹`}
            </span>
          </button>
          <button
            type="button"
            className={`san11-submenu-item ${city.militaryDoneThisTurn?.elephants ? 'is-done' : ''}`}
            disabled={Boolean(city.militaryDoneThisTurn?.elephants)}
            onClick={() => { onMilitaryOrder(cityId, 'elephants'); closeMenus(); }}
          >
            <span>徵戰象</span>
            <span className="san11-submenu-meta">
              {city.militaryDoneThisTurn?.elephants ? '✓ 已執行' : `${wh.elephants.toLocaleString()} 頭`}
            </span>
          </button>
          <div className="san11-submenu-divider" />
          {renderJobSub('bows')}
          {renderJobSub('siegeEngines')}
          {renderJobSub('warships', !isPort ? '需港口城' : undefined)}
          <div className="san11-submenu-divider" />
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenConvoy(cityId); closeMenus(); }}>
            <span>輜重輸送</span><span className="san11-submenu-meta">運兵／軍備／補給線</span>
          </button>
          <button
            type="button"
            className="san11-submenu-item"
            onClick={() => {
              if (onOpenArmyFormation) onOpenArmyFormation(cityId);
              else onOpenSidePanel();
              closeMenus();
            }}
          >
            <span>編組出征（一軍六部）</span><span className="san11-submenu-meta">1帥＋軍師＋4部</span>
          </button>
        </>
      ),
    },
    {
      id: 'personnel',
      label: '人事',
      icon: <Users size={14} />,
      items: (
        <>
          <button
            type="button"
            className={`san11-submenu-item ${city.searchedThisTurn ? 'is-done' : ''}`}
            disabled={Boolean(city.searchedThisTurn)}
            onClick={() => { onSearchGenerals(cityId); closeMenus(); }}
          >
            <span>尋訪人才</span>
            <span className="san11-submenu-meta">{city.searchedThisTurn ? '✓ 已執行' : '含低機率尋寶'}</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenRoster('wandering'); closeMenus(); }}>
            <span>登用在野</span>
            <span className="san11-submenu-meta">可登庸 {ownWanderingCount} 人</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenRoster('active'); closeMenus(); }}>
            <span>賞賜／調動／任免</span><span className="san11-submenu-meta">武將總覽</span>
          </button>
        </>
      ),
    },
    {
      id: 'diplomacy',
      label: '外交',
      icon: <Handshake size={14} />,
      items: (
        <>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenDiplomacy(); closeMenus(); }}>
            <span>親善／同盟／貿易／停戰</span><span className="san11-submenu-meta">外交視窗</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenDiplomacy(); closeMenus(); }}>
            <span>勸降附庸／聯姻／宣戰</span><span className="san11-submenu-meta">外交視窗</span>
          </button>
        </>
      ),
    },
    {
      id: 'strategy',
      label: '計略',
      icon: <ScrollText size={14} />,
      items: (
        <>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenDiplomacy(); closeMenus(); }}>
            <span>離間／內應／切斷商路</span><span className="san11-submenu-meta">計略視窗</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenDiplomacy(); closeMenus(); }}>
            <span>造謠煽動／反間計</span><span className="san11-submenu-meta">計略視窗</span>
          </button>
        </>
      ),
    },
    {
      id: 'ruler',
      label: '君主',
      icon: <Crown size={14} />,
      items: (
        <>
          <button
            type="button"
            className={`san11-submenu-item ${banquetDone ? 'is-done' : ''}`}
            disabled={banquetDone}
            onClick={() => { onOpenBanquet(cityId); closeMenus(); }}
          >
            <span>互動宴會廳</span>
            <span className="san11-submenu-meta">{banquetDone ? '✓ 已執行' : '每回合 1 次'}</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenRoyalFamily(); closeMenus(); }}>
            <span>王室後宮與子嗣</span><span className="san11-submenu-meta">後宮／公主</span>
          </button>
          <button
            type="button"
            className={`san11-submenu-item ${talentDone ? 'is-done' : ''}`}
            disabled={talentDone}
            onClick={() => { onOpenTalentDiscovery(cityId); closeMenus(); }}
          >
            <span>年度舉賢</span>
            <span className="san11-submenu-meta">{talentDone ? '✓ 已執行' : '本年可用'}</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onToggleNationDelegation(); closeMenus(); }}>
            <span>{state.nationDelegated ? '解除全國委任' : '全國委任 AI'}</span><span className="san11-submenu-meta">內政外交</span>
          </button>
          <button type="button" className="san11-submenu-item" onClick={() => { onOpenIntelligence(); closeMenus(); }}>
            <span>情報總覽</span><span className="san11-submenu-meta">全盤報表</span>
          </button>
        </>
      ),
    },
  ];

  const activeJobs = Object.values(city.militaryJobs ?? {}).filter(Boolean);

  return (
    <>
      {/* 左下精簡都市狀態小卡 */}
      <div
        ref={cardRef}
        className={`san11-city-card${isCardDragging ? ' is-dragging' : ''}`}
        style={cardContainerStyle}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div
          className="san11-city-card-header"
          title="按住拖曳移動城市資料視窗"
          {...cardDragHandleProps}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            <GripHorizontal size={13} className="panel-drag-grip" />
            <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <strong style={{ fontSize: 15, color: '#f5d996' }}>
                {city.name} Lv.{city.scale}
              </strong>
              <span style={{ fontSize: 11, color: '#d8c298', marginLeft: 6 }}>
                {CULTURES[city.culture]?.shortName}・腹地{radius}格
                {isPort ? '・港' : ''}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {isCardMoved && (
              <button
                type="button"
                className="panel-reset-btn"
                data-no-drag="true"
                title="恢復預設位置"
                onClick={(e) => {
                  e.stopPropagation();
                  resetCardOffset();
                }}
              >
                <RotateCcw size={11} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              data-no-drag="true"
              onClick={onOpenSidePanel}
              title="開啟完整都市側欄（含招募與詳情）"
              style={{ padding: '2px 7px', fontSize: 11 }}
            >
              <PanelLeftOpen size={12} /> 詳情
            </button>
          </div>
        </div>
        <div className="san11-city-stats">
          <span>人口 {city.population.toLocaleString()}</span>
          <span>民忠 {city.loyalty}</span>
          <span>城防 {city.defense}</span>
          {cityPreview.roadConnectedSpecialties && cityPreview.roadConnectedSpecialties.length > 0 && (
            <span style={{ color: '#f3d485' }}>
              路連特產 {cityPreview.roadConnectedSpecialties.length}
            </span>
          )}
        </div>
        <div className="san11-city-warehouse">
          <span>兵 {wh.soldiers.toLocaleString()}</span>
          <span>馬 {wh.horses.toLocaleString()}</span>
          <span>象 {wh.elephants}</span>
          <span>弓 {wh.bows.toLocaleString()}</span>
          <span>械 {wh.siegeEngines}</span>
          <span>艦 {wh.warships}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#bfa985', marginTop: 3 }}>
          <span title={`駐城現役武將 ${cityGeneralCount} 人（閒置 ${idleGeneralCount} 人）`}>
            太守：{gov?.name ?? '未任'} · 武將 {cityGeneralCount}
          </span>
          {(activeJobs.length > 0 || constructionJob || researchJob) && (
            <span style={{ color: '#ffd97d' }}>
              <Sparkles size={10} style={{ verticalAlign: 'middle' }} />{' '}
              {[
                constructionJob
                  ? `${getCityConstructionLabel(constructionJob.target)}(${constructionJob.remainingTurns})`
                  : null,
                researchJob ? `研鑽(${researchJob.remainingTurns})` : null,
                ...activeJobs.map((j) => `${MILITARY_ORDER_LABELS[j!.kind]}(${j!.remainingTurns})`),
              ]
                .filter(Boolean)
                .join(' ')}
            </span>
          )}
        </div>
      </div>

      {/* 底部置中：三國志 11 六大類指令列 */}
      <div
        className="san11-command-bar"
        onMouseLeave={() => {
          if (!pinnedCat) setOpenCat(null);
        }}
      >
        {categories.map((cat) => {
          const isOpen = activeCat === cat.id;
          return (
            <div
              key={cat.id}
              className="san11-cmd-slot"
              onMouseEnter={() => {
                if (!pinnedCat) setOpenCat(cat.id);
              }}
            >
              {isOpen && (
                <div className={`san11-submenu${cat.wide ? ' is-two-col' : ''}`}>{cat.items}</div>
              )}
              <button
                type="button"
                className={`san11-cmd-btn ${isOpen ? 'is-active' : ''}`}
                onClick={() => {
                  setPinnedCat((cur) => (cur === cat.id ? null : cat.id));
                  setOpenCat(cat.id);
                }}
              >
                {cat.icon}
                <span>{cat.label}</span>
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
};
