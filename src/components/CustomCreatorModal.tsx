import React, { useMemo, useState } from 'react';
import { Crown, Flag, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { CUSTOM_PORTRAITS, REGION_LABELS } from '../data/assets';
import { CULTURES } from '../data/cultures';
import { CITY_SEEDS, CUSTOM_START_SPOTS } from '../data/eurasiaMap';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { TRAIT_LIST } from '../data/treasures';
import type {
  AptitudeGrade,
  CultureId,
  CustomFactionDraft,
  CustomGeneralDraft,
  GeneralGender,
  RegionTag,
  UnitAptitudes,
} from '../types/game';
import { deleteCustomGeneral, upsertCustomGeneral } from '../utils/storage';

interface CustomCreatorModalProps {
  initialTab: 'general' | 'faction';
  customGenerals: CustomGeneralDraft[];
  onChangeCustomGenerals: (list: CustomGeneralDraft[]) => void;
  onStartCustomFaction: (faction: CustomFactionDraft) => void;
  onClose: () => void;
}

const FACTION_COLORS: Array<{ color: string; accent: string; label: string }> = [
  { color: '#d4a13d', accent: '#fae19e', label: '金戈帝黃' },
  { color: '#b53a2d', accent: '#f5b3aa', label: '赤焰朱紅' },
  { color: '#2b7a78', accent: '#9be8df', label: '青嵐碧玉' },
  { color: '#445e93', accent: '#b7ccf5', label: '滄海靛藍' },
  { color: '#7a4282', accent: '#e4c2eb', label: '紫微玄曜' },
  { color: '#4d7c3f', accent: '#c3e3b8', label: '蒼松翠綠' },
  { color: '#c45b2d', accent: '#ffd0b8', label: '烈陽琥珀' },
];

const APT_LABELS: Record<keyof UnitAptitudes, string> = {
  cavalry: '騎',
  archery: '弓',
  infantry: '步',
  siege: '攻',
  naval: '水',
};

const APT_GRADES: AptitudeGrade[] = ['S', 'A', 'B', 'C'];
const SAVED_PAGE_SIZE = 9;

const DEFAULT_DRAFT = (): CustomGeneralDraft => ({
  id: `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
  name: '',
  gender: 'male',
  title: '崛起英豪',
  regionTag: 'chinese',
  portraitUrl: CUSTOM_PORTRAITS[4].url,
  birthYear: 1185,
  deathYear: 1245,
  fatherId: undefined,
  leadership: 80,
  combat: 80,
  intellect: 80,
  politics: 80,
  aptitudes: { cavalry: 'A', archery: 'A', infantry: 'A', siege: 'B', naval: 'B' },
  traits: ['奔襲'],
});

export const CustomCreatorModal: React.FC<CustomCreatorModalProps> = ({
  initialTab,
  customGenerals,
  onChangeCustomGenerals,
  onStartCustomFaction,
  onClose,
}) => {
  const [tab, setTab] = useState<'general' | 'faction'>(initialTab);
  const [draft, setDraft] = useState<CustomGeneralDraft>(DEFAULT_DRAFT);
  const [pointPoolMode, setPointPoolMode] = useState<'standard' | 'free'>('standard');
  const [msg, setMsg] = useState<string | null>(null);
  const [savedPage, setSavedPage] = useState(0);

  const [factionName, setFactionName] = useState('大明新朝');
  const [factionColorIdx, setFactionColorIdx] = useState(0);
  const [factionCulture, setFactionCulture] = useState<CultureId>('north_chinese');
  const [factionRegion, setFactionRegion] = useState<RegionTag>('chinese');
  const [rulerId, setRulerId] = useState<string>(customGenerals[0]?.id ?? '');
  const [retainerIds, setRetainerIds] = useState<string[]>([]);
  const [startMode, setStartMode] = useState<'new_city' | 'replace_city'>('new_city');
  const [selectedSpotId, setSelectedSpotId] = useState<string>(CUSTOM_START_SPOTS[0].id);
  const [replaceCityId, setReplaceCityId] = useState<string>('bianjing');

  const fatherOptions = useMemo(() => {
    const hist = HISTORICAL_GENERALS_400.filter((g) => g.gender === 'male' && g.birthYear <= 1198);
    const cust = customGenerals.filter((g) => g.id !== draft.id && g.gender === 'male');
    return [
      ...cust.map((g) => ({ id: g.id, label: `[自製] ${g.name} (${g.birthYear})` })),
      ...hist.slice(0, 120).map((g) => ({ id: g.id, label: `${g.name} (${g.birthYear}–${g.deathYear})` })),
    ];
  }, [customGenerals, draft.id]);

  const totalStats = draft.leadership + draft.combat + draft.intellect + draft.politics;
  const remainingPts = 320 - totalStats;

  const handleStatChange = (key: 'leadership' | 'combat' | 'intellect' | 'politics', val: number) => {
    const next = Math.max(1, Math.min(100, val));
    setDraft((prev) => ({ ...prev, [key]: next }));
  };

  const toggleTrait = (traitName: string) => {
    setDraft((prev) => {
      if (prev.traits.includes(traitName)) {
        return { ...prev, traits: prev.traits.filter((t) => t !== traitName) };
      }
      if (prev.traits.length >= 2) {
        return { ...prev, traits: [prev.traits[1], traitName] };
      }
      return { ...prev, traits: [...prev.traits, traitName] };
    });
  };

  const handleSaveGeneral = () => {
    if (!draft.name.trim()) {
      setMsg('請先輸入武將姓名。');
      return;
    }
    if (pointPoolMode === 'standard' && remainingPts < 0) {
      setMsg(`標準模式總和不可超過 320 點（目前超過 ${-remainingPts} 點）。`);
      return;
    }
    const updated = upsertCustomGeneral({ ...draft, name: draft.name.trim() });
    onChangeCustomGenerals(updated);
    if (!rulerId) setRulerId(draft.id);
    setMsg(`已儲存自製武將「${draft.name.trim()}」！`);
    setDraft(DEFAULT_DRAFT());
  };

  const handleDelete = (id: string) => {
    const updated = deleteCustomGeneral(id);
    onChangeCustomGenerals(updated);
    if (rulerId === id) setRulerId(updated[0]?.id ?? '');
    setRetainerIds((prev) => prev.filter((rid) => rid !== id));
    if (draft.id === id) setDraft(DEFAULT_DRAFT());
  };

  const handleToggleRetainer = (id: string) => {
    if (id === rulerId) return;
    setRetainerIds((prev) => {
      if (prev.includes(id)) return prev.filter((r) => r !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const handleLaunchFaction = () => {
    const effectiveRuler = rulerId || customGenerals[0]?.id;
    if (!effectiveRuler) {
      setMsg('請先於「自製武將工坊」建立至少 1 位自製武將作為君主。');
      setTab('general');
      return;
    }
    if (!factionName.trim()) {
      setMsg('請輸入新勢力國號。');
      return;
    }
    const colorCfg = FACTION_COLORS[factionColorIdx] ?? FACTION_COLORS[0];
    const spot = CUSTOM_START_SPOTS.find((s) => s.id === selectedSpotId) ?? CUSTOM_START_SPOTS[0];
    onStartCustomFaction({
      name: factionName.trim(),
      culture: factionCulture,
      regionTag: factionRegion,
      color: colorCfg.color,
      accentColor: colorCfg.accent,
      rulerId: effectiveRuler,
      retainerIds: retainerIds.filter((id) => id !== effectiveRuler),
      startMode,
      startCol: spot.col,
      startRow: spot.row,
      capitalName: spot.name,
      replaceCityId: startMode === 'replace_city' ? replaceCityId : undefined,
    });
  };

  const savedPages = Math.max(1, Math.ceil(customGenerals.length / SAVED_PAGE_SIZE));
  const safeSavedPage = Math.min(savedPage, savedPages - 1);
  const visibleSaved = customGenerals.slice(safeSavedPage * SAVED_PAGE_SIZE, (safeSavedPage + 1) * SAVED_PAGE_SIZE);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Crown size={16} color="#f5ce72" />
              自製武將工坊與開創新勢力
            </div>
            <div className="koei-tab-strip">
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'general' ? 'active' : ''}`}
                onClick={() => { setTab('general'); setMsg(null); }}
              >
                <UserPlus size={13} /> 自製武將（{customGenerals.length}）
              </button>
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'faction' ? 'active' : ''}`}
                onClick={() => { setTab('faction'); setMsg(null); }}
              >
                <Flag size={13} /> 創立新勢力
              </button>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {msg && (
          <div className="koei-topbar" style={{ minHeight: 28, padding: '4px 12px', color: '#f7d98e', fontSize: 12 }}>
            {msg}
          </div>
        )}

        {tab === 'general' ? (
          <>
            <div className="koei-split" style={{ gridTemplateColumns: '195px 1.15fr 1fr' }}>
              {/* 左欄：已保存武將 */}
              <div className="koei-pane koei-pane-border">
                <div className="koei-section-bar">
                  <span>已保存（{customGenerals.length}）</span>
                  <button
                    type="button"
                    className="koei-seal-btn"
                    style={{ padding: '1px 6px', fontSize: 10 }}
                    onClick={() => { setDraft(DEFAULT_DRAFT()); setMsg(null); }}
                  >
                    <Plus size={11} /> 新增
                  </button>
                </div>
                {customGenerals.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: '#9c8a6e', lineHeight: 1.5 }}>
                    尚未建立自製武將。填寫中間資料並挑選右側頭像後儲存。
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0 }}>
                    {visibleSaved.map((g) => (
                      <div
                        key={g.id}
                        className={`saved-gen-item ${draft.id === g.id ? 'active' : ''}`}
                        style={{ padding: '4px 6px' }}
                        onClick={() => setDraft({ ...g })}
                      >
                        <img src={g.portraitUrl} alt={g.name} style={{ width: 30, height: 30, borderRadius: 4, objectFit: 'cover' }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.name}</div>
                          <div style={{ fontSize: 10, color: '#bba98b' }}>{g.leadership}/{g.combat}/{g.intellect}/{g.politics}</div>
                        </div>
                        <button
                          type="button"
                          className="koei-seal-btn"
                          style={{ padding: 2 }}
                          onClick={(e) => { e.stopPropagation(); handleDelete(g.id); }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {savedPages > 1 && (
                  <div className="koei-pager">
                    <span>{safeSavedPage + 1}/{savedPages}</span>
                    <div className="koei-pager-btns">
                      <button type="button" className="koei-seal-btn" style={{ padding: '1px 5px', fontSize: 10 }} disabled={safeSavedPage === 0} onClick={() => setSavedPage((p) => p - 1)}>上</button>
                      <button type="button" className="koei-seal-btn" style={{ padding: '1px 5px', fontSize: 10 }} disabled={safeSavedPage >= savedPages - 1} onClick={() => setSavedPage((p) => p + 1)}>下</button>
                    </div>
                  </div>
                )}
              </div>

              {/* 中欄：基本資料＋四維＋適性＋特技 */}
              <div className="koei-pane koei-pane-border" style={{ gap: 6 }}>
                <div className="koei-section-bar"><span>武將檔案與能力</span></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>姓名 *</span>
                    <input className="input-field" style={{ padding: '3px 6px', fontSize: 12 }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="岳雲 / 趙飛雪" />
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>稱號</span>
                    <input className="input-field" style={{ padding: '3px 6px', fontSize: 12 }} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="蒼龍先鋒" />
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>性別</span>
                    <select className="input-field" style={{ padding: '3px 5px', fontSize: 12 }} value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value as GeneralGender })}>
                      <option value="male">男</option>
                      <option value="female">女</option>
                    </select>
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>出身文化圈</span>
                    <select className="input-field" style={{ padding: '3px 5px', fontSize: 11.5 }} value={draft.regionTag} onChange={(e) => setDraft({ ...draft, regionTag: e.target.value as RegionTag })}>
                      {Object.entries(REGION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>出生年</span>
                    <input type="number" className="input-field" style={{ padding: '3px 5px', fontSize: 12 }} min={1140} max={1205} value={draft.birthYear} onChange={(e) => setDraft({ ...draft, birthYear: Number(e.target.value) })} />
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>逝世年</span>
                    <input type="number" className="input-field" style={{ padding: '3px 5px', fontSize: 12 }} min={1210} max={1350} value={draft.deathYear} onChange={(e) => setDraft({ ...draft, deathYear: Number(e.target.value) })} />
                  </label>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#d8c298' }}>
                  <span style={{ whiteSpace: 'nowrap' }}>父親（選填）</span>
                  <select className="input-field" style={{ flex: 1, padding: '2px 5px', fontSize: 11.5 }} value={draft.fatherId ?? ''} onChange={(e) => setDraft({ ...draft, fatherId: e.target.value || undefined })}>
                    <option value="">（無指定父親）</option>
                    {fatherOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </label>

                <div className="koei-desk-card" style={{ padding: '6px 8px', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
                    <strong style={{ color: remainingPts < 0 && pointPoolMode === 'standard' ? '#ff9d90' : '#f5d98e' }}>
                      四維：{totalStats}{pointPoolMode === 'standard' ? ` / 320（剩 ${remainingPts}）` : '（自由）'}
                    </strong>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button type="button" className={`koei-seal-btn ${pointPoolMode === 'standard' ? 'is-gold' : ''}`} style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => setPointPoolMode('standard')}>標準320</button>
                      <button type="button" className={`koei-seal-btn ${pointPoolMode === 'free' ? 'is-gold' : ''}`} style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => setPointPoolMode('free')}>自由</button>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 10px' }}>
                    {([['leadership', '統率'], ['combat', '武勇'], ['intellect', '智略'], ['politics', '政治']] as const).map(([k, label]) => (
                      <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                        <span style={{ width: 26 }}>{label}</span>
                        <input type="range" min={20} max={100} style={{ flex: 1 }} value={draft[k]} onChange={(e) => handleStatChange(k, Number(e.target.value))} />
                        <strong style={{ width: 24, textAlign: 'right', color: '#ffe294' }}>{draft[k]}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: '#d8c298', fontWeight: 700 }}>適性：</span>
                  {(Object.keys(APT_LABELS) as Array<keyof UnitAptitudes>).map((ak) => (
                    <label key={ak} className="apt-chip" style={{ padding: '2px 5px', fontSize: 11 }}>
                      <span>{APT_LABELS[ak]}</span>
                      <select value={draft.aptitudes[ak]} onChange={(e) => setDraft({ ...draft, aptitudes: { ...draft.aptitudes, [ak]: e.target.value as AptitudeGrade } })}>
                        {APT_GRADES.map((gr) => (
                          <option key={gr} value={gr}>{gr}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 11, color: '#d8c298', fontWeight: 700 }}>
                    專屬特技（最多 2 項，已選：{draft.traits.join('、') || '無'}）
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {TRAIT_LIST.map((tr) => {
                      const active = draft.traits.includes(tr.name);
                      return (
                        <button
                          key={tr.name}
                          type="button"
                          className={`koei-seal-btn ${active ? 'is-gold' : ''}`}
                          style={{ padding: '2px 7px', fontSize: 10.5 }}
                          title={tr.description}
                          onClick={() => toggleTrait(tr.name)}
                        >
                          {tr.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 右欄：43 款頭像一頁全覽 */}
              <div className="koei-pane" style={{ gap: 5 }}>
                <div className="koei-section-bar">
                  <span>選擇頭像（共 {CUSTOM_PORTRAITS.length} 款）</span>
                </div>
                <div className="koei-portrait-grid-7" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
                  {CUSTOM_PORTRAITS.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      className={`koei-portrait-cell ${draft.portraitUrl === pt.url ? 'is-selected' : ''}`}
                      title={`${pt.label}（${REGION_LABELS[pt.region]}）`}
                      onClick={() => setDraft({ ...draft, portraitUrl: pt.url })}
                    >
                      <img src={pt.url} alt={pt.label} />
                      <span>{pt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="koei-footer">
              <span>保存後可立即切換至「創立新勢力」作為君主或隨行家臣開局。</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={onClose}>關閉</button>
                <button type="button" className="koei-seal-btn is-gold" onClick={handleSaveGeneral}>
                  <Plus size={14} /> 儲存自製武將
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="koei-split" style={{ gridTemplateColumns: '1fr 1.1fr' }}>
              <div className="koei-pane koei-pane-border">
                <div className="koei-section-bar"><span>新勢力國號與君臣</span></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>國號 *</span>
                    <input className="input-field" style={{ padding: '3px 6px', fontSize: 12 }} value={factionName} onChange={(e) => setFactionName(e.target.value)} placeholder="天策王朝" />
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>文化圈</span>
                    <select className="input-field" style={{ padding: '3px 5px', fontSize: 11.5 }} value={factionCulture} onChange={(e) => setFactionCulture(e.target.value as CultureId)}>
                      {Object.values(CULTURES).map((c) => (
                        <option key={c.id} value={c.id}>{c.shortName}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field" style={{ fontSize: 11 }}>
                    <span>命名區域</span>
                    <select className="input-field" style={{ padding: '3px 5px', fontSize: 11.5 }} value={factionRegion} onChange={(e) => setFactionRegion(e.target.value as RegionTag)}>
                      {Object.entries(REGION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <span style={{ fontSize: 11, color: '#d8c298', fontWeight: 700, display: 'block', marginBottom: 4 }}>勢力代表色</span>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {FACTION_COLORS.map((c, idx) => (
                      <button
                        key={c.color}
                        type="button"
                        className={`color-swatch-btn ${factionColorIdx === idx ? 'selected' : ''}`}
                        style={{ backgroundColor: c.color, padding: '3px 8px', fontSize: 11 }}
                        onClick={() => setFactionColorIdx(idx)}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: 11, color: '#d8c298', fontWeight: 700, display: 'block', marginBottom: 4 }}>選擇君主</span>
                  {customGenerals.length === 0 ? (
                    <p style={{ fontSize: 11.5, color: '#f0b37e', margin: 0 }}>尚無自製武將，請先回「自製武將」分頁建立。</p>
                  ) : (
                    <div className="koei-cmd-grid-3" style={{ gap: 5 }}>
                      {customGenerals.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className={`saved-gen-card ${rulerId === g.id ? 'selected' : ''}`}
                          style={{ padding: '4px 6px' }}
                          onClick={() => {
                            setRulerId(g.id);
                            setRetainerIds((prev) => prev.filter((id) => id !== g.id));
                          }}
                        >
                          <img src={g.portraitUrl} alt={g.name} style={{ width: 28, height: 28 }} />
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: 11.5 }}>{g.name}</strong>
                            <span style={{ fontSize: 9.5 }}>{g.leadership}/{g.combat}/{g.intellect}/{g.politics}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {customGenerals.length > 1 && (
                  <div>
                    <span style={{ fontSize: 11, color: '#d8c298', fontWeight: 700, display: 'block', marginBottom: 4 }}>
                      隨行家臣（{retainerIds.length}/3）
                    </span>
                    <div className="koei-cmd-grid-3" style={{ gap: 5 }}>
                      {customGenerals
                        .filter((g) => g.id !== (rulerId || customGenerals[0]?.id))
                        .map((g) => {
                          const checked = retainerIds.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`saved-gen-card ${checked ? 'selected' : ''}`}
                              style={{ padding: '4px 6px' }}
                              onClick={() => handleToggleRetainer(g.id)}
                            >
                              <img src={g.portraitUrl} alt={g.name} style={{ width: 26, height: 26 }} />
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ fontSize: 11 }}>{g.name}</strong>
                                <span style={{ fontSize: 9.5 }}>{checked ? '✓ 已編入' : '點擊加入'}</span>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              <div className="koei-pane">
                <div className="koei-section-bar"><span>開局據點方式</span></div>
                <div className="koei-tab-strip" style={{ alignSelf: 'flex-start' }}>
                  <button type="button" className={`koei-tab-btn ${startMode === 'new_city' ? 'active' : ''}`} onClick={() => setStartMode('new_city')}>
                    無主戰略點建都
                  </button>
                  <button type="button" className={`koei-tab-btn ${startMode === 'replace_city' ? 'active' : ''}`} onClick={() => setStartMode('replace_city')}>
                    取代既有歷史名城
                  </button>
                </div>

                {startMode === 'new_city' ? (
                  <div className="koei-cmd-grid-2" style={{ gap: 6 }}>
                    {CUSTOM_START_SPOTS.map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        className={`spot-card ${selectedSpotId === spot.id ? 'selected' : ''}`}
                        style={{ padding: '7px 9px' }}
                        onClick={() => setSelectedSpotId(spot.id)}
                      >
                        <strong style={{ fontSize: 12.5 }}>{spot.name}</strong>
                        <span style={{ fontSize: 10.5 }}>({spot.col}, {spot.row}) · {spot.description}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <select className="input-field" value={replaceCityId} onChange={(e) => setReplaceCityId(e.target.value)}>
                    {CITY_SEEDS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}（原屬 {c.factionId} · Lv.{c.scale}）
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="koei-footer">
              <span>新勢力將直接以當前選擇的 3D 地圖風格展開霸業。</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={onClose}>關閉</button>
                <button type="button" className="koei-seal-btn is-gold" style={{ padding: '6px 16px', fontSize: 13 }} disabled={customGenerals.length === 0} onClick={handleLaunchFaction}>
                  <Flag size={14} /> 以「{factionName || '新勢力'}」立即啟程
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
