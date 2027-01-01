import React, { useEffect } from 'react';
import {
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Gift,
  MapPin,
  Shield,
  Sparkles,
  Swords,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildGeneralBiography,
  REGION_TAG_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
} from '../data/generalBiographies';
import { TRAITS } from '../data/treasures';
import {
  getEffectiveGeneralStats,
  REWARD_GOLD_COST,
  WANDERING_RECRUIT_COST,
} from '../engine/gameEngine';
import { getDebutAge } from '../engine/royalFamily';
import { ACQUIRED_TRAIT_META, NEMESIS_KIND_LABELS } from '../engine/warProgression';
import type { AptitudeGrade, GameState, UnitAptitudes } from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { assetUrl } from '../utils/assetPath';

interface GeneralDetailModalProps {
  state: GameState;
  generalId: string;
  onSelectGeneral: (generalId: string) => void;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  onFocusHex: (col: number, row: number) => void;
  onRewardGold?: (generalId: string) => void;
  onRecruitWandering?: (generalId: string) => void;
  onClose: () => void;
}

const APTITUDE_LABELS: Array<{ key: keyof UnitAptitudes; label: string }> = [
  { key: 'cavalry', label: '騎兵' },
  { key: 'archery', label: '弓弩' },
  { key: 'infantry', label: '步兵' },
  { key: 'siege', label: '攻城' },
  { key: 'naval', label: '水軍' },
];

function getCurrentDuties(state: GameState, generalId: string): string[] {
  const duties: string[] = [];
  for (const c of Object.values(state.cities)) {
    if (c.governorGeneralId === generalId) duties.push(`${c.name}太守`);
    for (const job of Object.values(c.militaryJobs ?? {})) {
      if (job?.generalId === generalId) {
        duties.push(`${c.name}軍務督造（剩 ${job.remainingTurns} 回合）`);
      }
    }
  }
  for (const f of Object.values(state.factions)) {
    if (f.advisorGeneralId === generalId) duties.push(`${f.name}軍師`);
  }
  for (const u of Object.values(state.units)) {
    if (u.armyCorps) {
      if (u.armyCorps.commanderId === generalId) duties.push(`統帥【${u.name}】`);
      else if (u.armyCorps.strategistId === generalId) duties.push(`軍師【${u.name}】`);
      else if (u.armyCorps.divisions.some((d) => d.generalId === generalId)) {
        duties.push(`部將【${u.name}】`);
      }
    } else if (u.generalId === generalId) {
      duties.push(`率領【${u.name}】`);
    }
  }
  for (const cv of Object.values(state.supplyConvoys ?? {})) {
    if (cv.generalId === generalId) duties.push('護送運輸輜重隊');
  }
  return duties;
}

export const GeneralDetailModal: React.FC<GeneralDetailModalProps> = ({
  state,
  generalId,
  onSelectGeneral,
  onNavigatePrev,
  onNavigateNext,
  onFocusHex,
  onRewardGold,
  onRecruitWandering,
  onClose,
}) => {
  const general = state.generals[generalId];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && onNavigatePrev) {
        e.stopPropagation();
        onNavigatePrev();
      } else if (e.key === 'ArrowRight' && onNavigateNext) {
        e.stopPropagation();
        onNavigateNext();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, onNavigatePrev, onNavigateNext]);

  if (!general) return null;

  const eff = getEffectiveGeneralStats(state, general);
  const totalEff = eff.leadership + eff.combat + eff.intellect + eff.politics;
  const totalBase = general.leadership + general.combat + general.intellect + general.politics;
  const faction = general.factionId ? state.factions[general.factionId] : null;
  const city = state.cities[general.cityId];
  const homeCity = state.cities[general.homeCityId];
  const age = state.year - general.birthYear;
  const debutAge = getDebutAge(state);
  const debutYear = general.birthYear + debutAge;
  const bio = buildGeneralBiography(general, state);
  const duties = getCurrentDuties(state, general.id);

  const playerCityIds = new Set(
    Object.values(state.cities)
      .filter((c) => c.factionId === state.playerFactionId)
      .map((c) => c.id)
  );
  const isMineActive = general.status === 'active' && general.factionId === state.playerFactionId;
  const canRecruit = general.status === 'wandering' && playerCityIds.has(general.cityId);

  const father = general.fatherId ? state.generals[general.fatherId] : undefined;
  const children = Object.values(state.generals).filter((c) => c.fatherId === general.id);
  const rulerHarem = general.isRuler && faction ? faction.harem ?? [] : [];
  const personalSpouse = !general.isRuler ? state.generalSpouses?.[general.id] : undefined;
  const heldTreasures = (general.treasureIds ?? [])
    .map((tid) => state.treasures[tid])
    .filter(Boolean);
  const mastery = general.combatMastery;
  const nemeses = general.nemeses ?? [];
  const growth = mastery?.statGrowth;

  const statRows = [
    { label: '統率', effective: eff.leadership, bonus: eff.bonus.leadership, grown: growth?.leadership ?? 0, color: '#f0b85b' },
    { label: '武勇', effective: eff.combat, bonus: eff.bonus.combat, grown: growth?.combat ?? 0, color: '#f07c6b' },
    { label: '智略', effective: eff.intellect, bonus: eff.bonus.intellect, grown: growth?.intellect ?? 0, color: '#6ec0f5' },
    { label: '政治', effective: eff.politics, bonus: eff.bonus.politics, grown: 0, color: '#7ee0a3' },
  ];

  return (
    <div
      className="modal-backdrop general-detail-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-title">
            <BookOpen size={16} color="#f5ce72" />
            武將列傳・人物詳情
          </div>
          <div className="koei-header-right">
            {onNavigatePrev && (
              <button type="button" className="koei-seal-btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={onNavigatePrev} title="上一位（←）">
                <ChevronLeft size={13} /> 上一位
              </button>
            )}
            {onNavigateNext && (
              <button type="button" className="koei-seal-btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={onNavigateNext} title="下一位（→）">
                下一位 <ChevronRight size={13} />
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose} title="關閉（ESC）">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 左右雙欄一頁全覽 */}
        <div className="koei-split" style={{ gridTemplateColumns: '1.08fr 1fr' }}>
          {/* 左欄：頭像基本檔 + 生平 + 血緣 & 宿敵 */}
          <div className="koei-pane koei-pane-border" style={{ gap: 7 }}>
            <div className="koei-desk-card" style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start', padding: '9px 10px' }}>
              <img
                src={general.portraitUrl}
                alt={general.name}
                style={{ width: 78, height: 78, borderRadius: 6, objectFit: 'cover', border: '2px solid #c9a252', flexShrink: 0 }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                }}
              />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {general.isRuler && <Crown size={15} color="#ffd96b" />}
                  <strong style={{ fontSize: 18, color: '#f7dc92' }}>{general.name}</strong>
                  <span className="general-detail-title-tag" style={{ fontSize: 11 }}>{general.title || ROLE_LABELS[general.role]}</span>
                  <span className={`general-status-pill is-${general.status}`}>{STATUS_LABELS[general.status]}</span>
                  {general.isCustom && <span className="general-mini-pill">自建</span>}
                  {general.isRoyalChild && <span className="general-mini-pill">王室子嗣</span>}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 10px', fontSize: 11.5, color: '#d8c5a0' }}>
                  <span>
                    勢力：{faction ? (
                      <><span className="faction-dot" style={{ background: faction.color, display: 'inline-block', marginRight: 4, width: 7, height: 7 }} />{faction.name}</>
                    ) : '在野'}
                  </span>
                  <span>身分：{general.isRuler ? '君主' : ROLE_LABELS[general.role]} · {general.gender === 'female' ? '女' : '男'}</span>
                  <span>
                    生卒：{general.birthYear}–{general.deathYear}{eff.lifespanBonus > 0 ? `(+${eff.lifespanBonus})` : ''} · {general.status === 'deceased' ? '已故' : age >= 0 ? `${age}歲` : `未出生(${debutYear})`}
                  </span>
                  <span>文化：{REGION_TAG_LABELS[general.regionTag] ?? general.regionTag}</span>
                  <span>
                    所在：{city ? (
                      <button
                        type="button"
                        className="intel-link-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11.5 }}
                        onClick={() => { onFocusHex(city.col, city.row); onClose(); }}
                      >
                        <MapPin size={11} />{city.name}
                      </button>
                    ) : '—'}
                    {homeCity && homeCity.id !== city?.id ? `(${homeCity.name})` : ''}
                  </span>
                  <span>
                    職務：{general.status === 'unborn' ? (age < debutAge ? `待成年(${debutYear})` : '可尋訪') : duties.length > 0 ? duties.join('、') : general.status === 'active' ? '待命' : '—'}
                  </span>
                </div>
                {(isMineActive || canRecruit) && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    {isMineActive && !isLoyaltyExempt(general) && onRewardGold && (
                      <button type="button" className="koei-seal-btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => onRewardGold(general.id)}>
                        <Gift size={11} /> 賞金 {REWARD_GOLD_COST}
                      </button>
                    )}
                    {canRecruit && onRecruitWandering && (
                      <button type="button" className="koei-seal-btn is-gold" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => onRecruitWandering(general.id)}>
                        <UserCheck size={11} /> 登庸 {WANDERING_RECRUIT_COST}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="koei-section-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><BookOpen size={13} /> 歷史生平與背景</span>
              <span style={{ fontSize: 10, color: '#bba98b' }}>{bio.isCurated ? '精撰列傳' : '史實綜述'}</span>
            </div>
            <div className="koei-desk-card" style={{ fontSize: 12, lineHeight: 1.55, color: '#e6d8b9', padding: '7px 10px' }}>
              <p style={{ margin: 0 }}>{bio.summary}</p>
              {bio.isCurated && bio.historicalNote && (
                <div style={{ fontSize: 11, color: '#cbb58c', paddingTop: 4, borderTop: '1px solid rgba(201,162,82,0.2)' }}>
                  <strong style={{ color: '#f3d485' }}>遊戲定位：</strong>{bio.historicalNote}
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, marginTop: 'auto' }}>
              <div className="koei-desk-card" style={{ padding: '6px 8px', gap: 4 }}>
                <div className="koei-section-bar" style={{ fontSize: 11 }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Users size={11} /> 血緣家室</span></div>
                <div style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div>
                    <span style={{ color: '#bba98b' }}>父：</span>
                    {father ? (
                      <button type="button" className="general-rel-chip" style={{ fontSize: 10.5, padding: '1px 5px' }} onClick={() => onSelectGeneral(father.id)}>{father.name}</button>
                    ) : <span className="intel-muted">無記載</span>}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'center' }}>
                    <span style={{ color: '#bba98b' }}>子：</span>
                    {children.length > 0 ? children.slice(0, 6).map((ch) => (
                      <button key={ch.id} type="button" className="general-rel-chip" style={{ fontSize: 10, padding: '1px 5px' }} onClick={() => onSelectGeneral(ch.id)}>{ch.name}</button>
                    )) : <span className="intel-muted">無記載</span>}
                    {children.length > 6 && <span className="intel-muted">+{children.length - 6}</span>}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'center' }}>
                    <span style={{ color: '#bba98b' }}>{general.isRuler ? '後宮：' : '配偶：'}</span>
                    {general.isRuler ? (
                      rulerHarem.length > 0 ? rulerHarem.slice(0, 5).map((c) => (
                        <span key={c.id} className="general-rel-chip is-static" style={{ fontSize: 10, padding: '1px 5px' }}>{c.name}</span>
                      )) : <span className="intel-muted">暫無</span>
                    ) : personalSpouse ? (
                      <span className="general-rel-chip is-static" style={{ fontSize: 10, padding: '1px 5px' }}>{personalSpouse.name}</span>
                    ) : <span className="intel-muted">無記載</span>}
                  </div>
                </div>
              </div>

              <div className="koei-desk-card" style={{ padding: '6px 8px', gap: 4 }}>
                <div className="koei-section-bar" style={{ fontSize: 11 }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Flame size={11} color="#ff927a" /> 宿敵勁敵({nemeses.length})</span></div>
                {nemeses.length === 0 ? (
                  <div className="intel-muted" style={{ fontSize: 11 }}>尚無結下宿敵或勁敵。</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {nemeses.slice(0, 4).map((n, idx) => {
                      const target = state.generals[n.targetGeneralId];
                      return (
                        <div key={`${n.targetGeneralId}_${idx}`} style={{ fontSize: 10.5, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          <span className="general-nemesis-tag" style={{ fontSize: 9.5 }}>{NEMESIS_KIND_LABELS[n.kind] ?? n.kind}</span>
                          {target ? (
                            <button type="button" className="general-rel-chip" style={{ fontSize: 10, padding: '0 4px' }} onClick={() => onSelectGeneral(target.id)}>{target.name}</button>
                          ) : <strong>{n.targetGeneralId}</strong>}
                          <span style={{ color: '#bba98b' }}>{n.formedYear}年{n.reconciled ? '·釋嫌' : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 右欄：四維＋五系適性＋固有特技＋持有寶物 */}
          <div className="koei-pane" style={{ gap: 7 }}>
            <div className="koei-section-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Swords size={13} /> 能力數值與忠誠</span>
              <span style={{ fontSize: 11, color: '#f7db8e' }}>總合 {totalEff}{totalEff !== totalBase ? `(基${totalBase})` : ''}</span>
            </div>
            <div className="koei-desk-card" style={{ padding: '7px 10px', gap: 5 }}>
              {statRows.map((s) => (
                <div key={s.label} className="general-stat-row" style={{ gap: 8 }}>
                  <span className="general-stat-label" style={{ width: 32, fontSize: 11.5 }}>{s.label}</span>
                  <div className="general-stat-bar" style={{ height: 8 }}>
                    <div className="general-stat-fill" style={{ width: `${Math.min(100, s.effective)}%`, background: s.color }} />
                  </div>
                  <span className="general-stat-num" style={{ minWidth: 72, fontSize: 12 }}>
                    <strong>{s.effective}</strong>
                    {s.bonus > 0 && <em className="stat-up">+{s.bonus}寶</em>}
                    {s.grown > 0 && <em className="stat-up">+{s.grown}戰</em>}
                  </span>
                </div>
              ))}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4, borderTop: '1px solid rgba(201,162,82,0.18)', fontSize: 12 }}>
                <span style={{ color: '#bba98b' }}>忠誠度</span>
                {isLoyaltyExempt(general) ? (
                  <span style={{ color: '#f7db8e', fontSize: 11.5 }}>王室／君主（恆定 100）</span>
                ) : (
                  <strong style={{ color: general.loyalty < 80 ? '#f59c8f' : '#9be8bd' }}>
                    {general.loyalty} / 100{general.loyalty < 80 ? '（偏低）' : ''}
                  </strong>
                )}
              </div>
            </div>

            <div className="koei-section-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Shield size={13} /> 五系兵種適性</span>
              {mastery && <span style={{ fontSize: 10.5, color: '#bba98b' }}>決定勝場 {mastery.decisiveWins}</span>}
            </div>
            <div className="koei-desk-card" style={{ padding: '7px 9px', gap: 6 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
                {APTITUDE_LABELS.map(({ key, label }) => {
                  const grade: AptitudeGrade = general.aptitudes[key];
                  const exp = mastery?.exp?.[key] ?? 0;
                  return (
                    <div key={key} className="general-apt-card" style={{ padding: '4px 3px' }}>
                      <span className="general-apt-label" style={{ fontSize: 10.5 }}>{label}</span>
                      <span className={`apt-badge apt-${grade}`}>{grade}</span>
                      {exp > 0 && <span className="general-apt-exp" style={{ fontSize: 9 }}>熟{exp}</span>}
                    </div>
                  );
                })}
              </div>
              {mastery && mastery.acquiredTraits.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {mastery.acquiredTraits.map((tid) => {
                    const meta = ACQUIRED_TRAIT_META[tid];
                    if (!meta) return null;
                    return (
                      <span key={tid} className="koei-meta-pill" style={{ fontSize: 10, padding: '1px 6px' }} title={meta.description}>
                        ★ {meta.name}({meta.branch})
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="koei-section-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Sparkles size={13} /> 固有特技（{general.traits.length}）</span>
            </div>
            <div className="koei-desk-card" style={{ padding: '6px 9px', gap: 4 }}>
              {general.traits.length === 0 ? (
                <div className="intel-muted" style={{ fontSize: 11.5 }}>無特殊固有特技。</div>
              ) : (
                general.traits.map((t) => {
                  const def = TRAITS[t];
                  return (
                    <div key={t} style={{ fontSize: 11.5, display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                      <strong style={{ color: '#f5d98e' }}>{t}</strong>
                      {def && <span style={{ fontSize: 10, color: '#a8d5ff' }}>[{def.category}]</span>}
                      <span style={{ color: '#d6c6a8', fontSize: 11 }}>{def?.description ?? '特殊能力'}</span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="koei-section-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Award size={13} /> 持有寶物（{heldTreasures.length}）</span>
            </div>
            <div className="koei-desk-card" style={{ padding: '6px 9px', gap: 4 }}>
              {heldTreasures.length === 0 ? (
                <div className="intel-muted" style={{ fontSize: 11.5 }}>目前未配戴任何寶物。</div>
              ) : (
                heldTreasures.map((tr) => {
                  const bonusParts = [
                    tr.statBonus.leadership ? `統+${tr.statBonus.leadership}` : '',
                    tr.statBonus.combat ? `武+${tr.statBonus.combat}` : '',
                    tr.statBonus.intellect ? `智+${tr.statBonus.intellect}` : '',
                    tr.statBonus.politics ? `政+${tr.statBonus.politics}` : '',
                    tr.lifespanBonus ? `壽+${tr.lifespanBonus}` : '',
                  ].filter(Boolean);
                  return (
                    <div key={tr.id} style={{ fontSize: 11, display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={`grade-pill grade-${tr.grade}`}>{tr.grade}</span>
                      <strong>{tr.name}</strong>
                      <span style={{ color: '#f5d98e' }}>{bonusParts.join(' ')}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
