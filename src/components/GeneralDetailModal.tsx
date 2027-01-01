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
import { CULTURES } from '../data/cultures';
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

  const statRows: Array<{
    label: string;
    base: number;
    effective: number;
    bonus: number;
    grown: number;
    color: string;
  }> = [
    {
      label: '統率',
      base: general.leadership,
      effective: eff.leadership,
      bonus: eff.bonus.leadership,
      grown: growth?.leadership ?? 0,
      color: '#f0b85b',
    },
    {
      label: '武勇',
      base: general.combat,
      effective: eff.combat,
      bonus: eff.bonus.combat,
      grown: growth?.combat ?? 0,
      color: '#f07c6b',
    },
    {
      label: '智略',
      base: general.intellect,
      effective: eff.intellect,
      bonus: eff.bonus.intellect,
      grown: growth?.intellect ?? 0,
      color: '#6ec0f5',
    },
    {
      label: '政治',
      base: general.politics,
      effective: eff.politics,
      bonus: eff.bonus.politics,
      grown: 0,
      color: '#7ee0a3',
    },
  ];

  return (
    <div
      className="modal-backdrop general-detail-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="modal-card general-detail-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={17} color="#f0c067" />
            <span>武將列傳・人物詳情</span>
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onNavigatePrev && (
              <button
                type="button"
                className="btn btn-sm btn-xs"
                onClick={onNavigatePrev}
                title="上一位（←）"
              >
                <ChevronLeft size={14} /> 上一位
              </button>
            )}
            {onNavigateNext && (
              <button
                type="button"
                className="btn btn-sm btn-xs"
                onClick={onNavigateNext}
                title="下一位（→）"
              >
                下一位 <ChevronRight size={14} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} title="關閉（ESC）">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body general-detail-body">
          {/* 1. 人物檔案 Hero */}
          <div className="general-detail-hero">
            <img
              src={general.portraitUrl}
              alt={general.name}
              className="general-detail-avatar"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
              }}
            />
            <div className="general-detail-hero-info">
              <div className="general-detail-name-row">
                {general.isRuler && <Crown size={18} color="#ffd96b" />}
                <strong className="general-detail-name">{general.name}</strong>
                <span className="general-detail-title-tag">{general.title || ROLE_LABELS[general.role]}</span>
                <span className={`general-status-pill is-${general.status}`}>
                  {STATUS_LABELS[general.status]}
                </span>
                {general.isCustom && <span className="general-mini-pill">自建</span>}
                {general.isRoyalChild && <span className="general-mini-pill">王室子嗣</span>}
              </div>

              <div className="general-detail-meta-grid">
                <div>
                  <span className="meta-k">所屬勢力</span>
                  <span className="meta-v">
                    {faction ? (
                      <>
                        <span
                          className="faction-dot"
                          style={{ background: faction.color, display: 'inline-block', marginRight: 5 }}
                        />
                        {faction.name}
                      </>
                    ) : (
                      '在野／無所屬'
                    )}
                  </span>
                </div>
                <div>
                  <span className="meta-k">身分角色</span>
                  <span className="meta-v">
                    {general.isRuler ? '君主' : ROLE_LABELS[general.role]} ·{' '}
                    {general.gender === 'female' ? '女' : '男'}
                  </span>
                </div>
                <div>
                  <span className="meta-k">生卒年／年齡</span>
                  <span className="meta-v">
                    {general.birthYear}–{general.deathYear}
                    {eff.lifespanBonus > 0 ? `（寶物延壽+${eff.lifespanBonus}）` : ''}
                    {' · '}
                    {general.status === 'deceased'
                      ? '已故'
                      : age >= 0
                        ? `${age} 歲`
                        : `未出生（預計 ${debutYear} 年成年）`}
                  </span>
                </div>
                <div>
                  <span className="meta-k">區域文化</span>
                  <span className="meta-v">
                    {REGION_TAG_LABELS[general.regionTag] ?? general.regionTag}
                    {general.motherCulture && CULTURES[general.motherCulture]
                      ? `（母系：${CULTURES[general.motherCulture].shortName}）`
                      : ''}
                  </span>
                </div>
                <div>
                  <span className="meta-k">目前所在</span>
                  <span className="meta-v">
                    {city ? (
                      <button
                        type="button"
                        className="intel-link-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        onClick={() => {
                          onFocusHex(city.col, city.row);
                          onClose();
                        }}
                      >
                        <MapPin size={12} /> {city.name}
                      </button>
                    ) : (
                      '—'
                    )}
                    {homeCity && homeCity.id !== city?.id ? `（籍貫：${homeCity.name}）` : ''}
                  </span>
                </div>
                <div>
                  <span className="meta-k">目前職務</span>
                  <span className="meta-v">
                    {general.status === 'unborn'
                      ? age < debutAge
                        ? `待成年（預計 ${debutYear} 年出仕）`
                        : '隱藏在世（可透過尋訪發掘）'
                      : duties.length > 0
                        ? duties.join('、')
                        : general.status === 'active'
                          ? '待命駐城'
                          : '—'}
                  </span>
                </div>
              </div>

              {(isMineActive || canRecruit) && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {isMineActive && !isLoyaltyExempt(general) && onRewardGold && (
                    <button
                      type="button"
                      className="btn btn-sm btn-xs"
                      onClick={() => onRewardGold(general.id)}
                    >
                      <Gift size={12} /> 賞金 {REWARD_GOLD_COST}
                    </button>
                  )}
                  {canRecruit && onRecruitWandering && (
                    <button
                      type="button"
                      className="btn btn-sm btn-xs btn-primary"
                      onClick={() => onRecruitWandering(general.id)}
                    >
                      <UserCheck size={12} /> 登庸 {WANDERING_RECRUIT_COST}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 2. 歷史生平列傳 */}
          <section className="general-detail-section">
            <h3 className="general-detail-section-title">
              <BookOpen size={14} />
              <span>歷史生平與背景</span>
              <span className="general-curated-badge">
                {bio.isCurated ? '精撰列傳' : '史實綜述'}
              </span>
            </h3>
            <div className="general-bio-box">
              <p style={{ margin: 0 }}>{bio.summary}</p>
              {bio.isCurated && bio.historicalNote && (
                <div className="general-bio-note">
                  <strong>遊戲定位與特性：</strong>
                  {bio.historicalNote}
                </div>
              )}
            </div>
          </section>

          {/* 3. 四維能力 + 五系適性 */}
          <div className="general-detail-grid">
            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Swords size={14} />
                <span>能力數值與忠誠</span>
                <span className="general-section-sub">
                  總合 <strong style={{ color: '#f7db8e' }}>{totalEff}</strong>
                  {totalEff !== totalBase ? `（基礎 ${totalBase}）` : ''}
                </span>
              </h3>
              <div className="general-stat-list">
                {statRows.map((s) => (
                  <div key={s.label} className="general-stat-row">
                    <span className="general-stat-label">{s.label}</span>
                    <div className="general-stat-bar">
                      <div
                        className="general-stat-fill"
                        style={{
                          width: `${Math.min(100, s.effective)}%`,
                          background: s.color,
                        }}
                      />
                    </div>
                    <span className="general-stat-num">
                      <strong>{s.effective}</strong>
                      {s.bonus > 0 && <em className="stat-up">+{s.bonus}寶</em>}
                      {s.grown > 0 && <em className="stat-up">+{s.grown}戰</em>}
                    </span>
                  </div>
                ))}
                <div className="general-loyalty-row">
                  <span className="general-stat-label">忠誠</span>
                  {isLoyaltyExempt(general) ? (
                    <span style={{ color: '#f7db8e', fontSize: 12.5 }}>
                      王室／君主（忠誠恆定 100，不受離間動搖）
                    </span>
                  ) : (
                    <span
                      style={{
                        color: general.loyalty < 80 ? '#f59c8f' : '#9be8bd',
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      {general.loyalty} / 100
                      {general.loyalty < 80 ? '（偏低，建議賞賜）' : ''}
                    </span>
                  )}
                </div>
              </div>
            </section>

            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Shield size={14} />
                <span>五系兵種適性</span>
                {mastery && (
                  <span className="general-section-sub">
                    決定勝場 <strong>{mastery.decisiveWins}</strong>
                  </span>
                )}
              </h3>
              <div className="general-apt-grid">
                {APTITUDE_LABELS.map(({ key, label }) => {
                  const grade: AptitudeGrade = general.aptitudes[key];
                  const exp = mastery?.exp?.[key] ?? 0;
                  return (
                    <div key={key} className="general-apt-card">
                      <span className="general-apt-label">{label}</span>
                      <span className={`apt-badge apt-${grade}`}>{grade}</span>
                      {exp > 0 && <span className="general-apt-exp">熟練 {exp}</span>}
                    </div>
                  );
                })}
              </div>

              {mastery && mastery.acquiredTraits.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="general-sub-label">後天實戰特性</div>
                  <div className="general-trait-list">
                    {mastery.acquiredTraits.map((tid) => {
                      const meta = ACQUIRED_TRAIT_META[tid];
                      if (!meta) return null;
                      return (
                        <div key={tid} className="general-trait-item">
                          <strong>{meta.name}</strong>
                          <span className="general-trait-cat">{meta.branch}</span>
                          <span>{meta.description}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* 4. 固有特技 & 持有寶物 */}
          <div className="general-detail-grid">
            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Sparkles size={14} />
                <span>固有特技（{general.traits.length}）</span>
              </h3>
              {general.traits.length === 0 ? (
                <div className="intel-muted" style={{ fontSize: 12.5 }}>無特殊固有特技。</div>
              ) : (
                <div className="general-trait-list">
                  {general.traits.map((t) => {
                    const def = TRAITS[t];
                    return (
                      <div key={t} className="general-trait-item">
                        <strong>{t}</strong>
                        {def && <span className="general-trait-cat">{def.category}</span>}
                        <span>{def?.description ?? '特殊能力'}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Award size={14} />
                <span>持有寶物（{heldTreasures.length}）</span>
              </h3>
              {heldTreasures.length === 0 ? (
                <div className="intel-muted" style={{ fontSize: 12.5 }}>目前未配戴任何寶物。</div>
              ) : (
                <div className="general-trait-list">
                  {heldTreasures.map((tr) => {
                    const bonusParts = [
                      tr.statBonus.leadership ? `統+${tr.statBonus.leadership}` : '',
                      tr.statBonus.combat ? `武+${tr.statBonus.combat}` : '',
                      tr.statBonus.intellect ? `智+${tr.statBonus.intellect}` : '',
                      tr.statBonus.politics ? `政+${tr.statBonus.politics}` : '',
                      tr.lifespanBonus ? `壽+${tr.lifespanBonus}` : '',
                    ].filter(Boolean);
                    return (
                      <div key={tr.id} className="general-trait-item">
                        <span className={`grade-pill grade-${tr.grade}`}>{tr.grade}</span>
                        <strong>{tr.name}</strong>
                        <span className="general-trait-cat">{tr.category}</span>
                        <span>
                          {bonusParts.join(' · ')}
                          {tr.effectSummary ? `｜${tr.effectSummary}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* 5. 血緣家室 & 宿敵關係 */}
          <div className="general-detail-grid">
            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Users size={14} />
                <span>血緣家室</span>
              </h3>
              <div className="general-rel-stack">
                <div className="general-rel-row">
                  <span className="meta-k">父親</span>
                  <div className="general-rel-chips">
                    {father ? (
                      <button
                        type="button"
                        className="general-rel-chip"
                        onClick={() => onSelectGeneral(father.id)}
                      >
                        {father.name}（{father.birthYear}–{father.deathYear}）
                      </button>
                    ) : (
                      <span className="intel-muted">無記載</span>
                    )}
                  </div>
                </div>
                <div className="general-rel-row">
                  <span className="meta-k">子嗣</span>
                  <div className="general-rel-chips">
                    {children.length > 0 ? (
                      children.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          className="general-rel-chip"
                          onClick={() => onSelectGeneral(ch.id)}
                        >
                          {ch.name}（{STATUS_LABELS[ch.status]}）
                        </button>
                      ))
                    ) : (
                      <span className="intel-muted">無記載</span>
                    )}
                  </div>
                </div>
                <div className="general-rel-row">
                  <span className="meta-k">{general.isRuler ? '後宮' : '配偶'}</span>
                  <div className="general-rel-chips">
                    {general.isRuler ? (
                      rulerHarem.length > 0 ? (
                        rulerHarem.map((c) => (
                          <span key={c.id} className="general-rel-chip is-static">
                            {c.name}（{c.title || '妃子'}）
                          </span>
                        ))
                      ) : (
                        <span className="intel-muted">暫無妃子</span>
                      )
                    ) : personalSpouse ? (
                      <span className="general-rel-chip is-static">
                        {personalSpouse.name}（{personalSpouse.title || '夫人'}）
                      </span>
                    ) : (
                      <span className="intel-muted">無記載</span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section className="general-detail-section">
              <h3 className="general-detail-section-title">
                <Flame size={14} color="#ff927a" />
                <span>宿敵與勁敵（{nemeses.length}）</span>
              </h3>
              {nemeses.length === 0 ? (
                <div className="intel-muted" style={{ fontSize: 12.5 }}>目前無結下宿敵或沙場勁敵。</div>
              ) : (
                <div className="general-trait-list">
                  {nemeses.map((n, idx) => {
                    const target = state.generals[n.targetGeneralId];
                    return (
                      <div key={`${n.targetGeneralId}_${idx}`} className="general-trait-item">
                        <span className="general-nemesis-tag">
                          {NEMESIS_KIND_LABELS[n.kind] ?? n.kind}
                        </span>
                        {target ? (
                          <button
                            type="button"
                            className="general-rel-chip"
                            onClick={() => onSelectGeneral(target.id)}
                          >
                            {target.name}
                          </button>
                        ) : (
                          <strong>{n.targetGeneralId}</strong>
                        )}
                        <span>
                          {n.reason}（{n.formedYear}年
                          {n.reconciled ? '・已釋嫌' : ''}）
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
