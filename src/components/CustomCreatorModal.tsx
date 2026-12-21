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
  cavalry: '騎兵',
  archery: '弓箭',
  infantry: '步兵',
  siege: '攻城',
  naval: '水軍',
};

const APT_GRADES: AptitudeGrade[] = ['S', 'A', 'B', 'C'];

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

  // Faction creator state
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Crown size={18} color="#f0c067" />
            <span>自製武將工坊與開創新勢力</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="sub-tabs" style={{ padding: '0 18px', marginTop: 10 }}>
          <button
            type="button"
            className={`sub-tab ${tab === 'general' ? 'active' : ''}`}
            onClick={() => { setTab('general'); setMsg(null); }}
          >
            <UserPlus size={14} /> 自製武將工坊（已保存 {customGenerals.length}）
          </button>
          <button
            type="button"
            className={`sub-tab ${tab === 'faction' ? 'active' : ''}`}
            onClick={() => { setTab('faction'); setMsg(null); }}
          >
            <Flag size={14} /> 創立新勢力開局
          </button>
        </div>

        {msg && (
          <div style={{ margin: '8px 18px 0', padding: '7px 12px', borderRadius: 6, background: 'rgba(224,185,96,0.16)', border: '1px solid rgba(224,185,96,0.45)', color: '#f7d98e', fontSize: 12.5 }}>
            {msg}
          </div>
        )}

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
          {tab === 'general' ? (
            <div className="creator-layout">
              {/* Left: Saved Custom Generals */}
              <div className="creator-sidebar">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>已保存武將</strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => { setDraft(DEFAULT_DRAFT()); setMsg(null); }}
                  >
                    <Plus size={12} /> 新增
                  </button>
                </div>
                {customGenerals.length === 0 ? (
                  <p style={{ fontSize: 12, color: '#9c8a6e' }}>尚未建立自製武將。填寫右側資料並點擊儲存。</p>
                ) : (
                  <div className="saved-gen-list">
                    {customGenerals.map((g) => (
                      <div
                        key={g.id}
                        className={`saved-gen-item ${draft.id === g.id ? 'active' : ''}`}
                        onClick={() => setDraft({ ...g })}
                      >
                        <img src={g.portraitUrl} alt={g.name} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{g.name}</div>
                          <div style={{ fontSize: 11, color: '#bba98b' }}>
                            統{g.leadership} 武{g.combat} 智{g.intellect} 政{g.politics}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: 4 }}
                          onClick={(e) => { e.stopPropagation(); handleDelete(g.id); }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right: Editor */}
              <div className="creator-form">
                <div className="form-row-grid">
                  <label className="form-field">
                    <span>姓名 *</span>
                    <input
                      className="input-field"
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      placeholder="例：岳雲 / 趙飛雪"
                    />
                  </label>
                  <label className="form-field">
                    <span>稱號</span>
                    <input
                      className="input-field"
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="例：蒼龍先鋒"
                    />
                  </label>
                  <label className="form-field">
                    <span>性別</span>
                    <select
                      className="input-field"
                      value={draft.gender}
                      onChange={(e) => setDraft({ ...draft, gender: e.target.value as GeneralGender })}
                    >
                      <option value="male">男</option>
                      <option value="female">女</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span>出身文化圈</span>
                    <select
                      className="input-field"
                      value={draft.regionTag}
                      onChange={(e) => setDraft({ ...draft, regionTag: e.target.value as RegionTag })}
                    >
                      {Object.entries(REGION_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>出生年</span>
                    <input
                      type="number"
                      className="input-field"
                      min={1140}
                      max={1205}
                      value={draft.birthYear}
                      onChange={(e) => setDraft({ ...draft, birthYear: Number(e.target.value) })}
                    />
                  </label>
                  <label className="form-field">
                    <span>逝世年</span>
                    <input
                      type="number"
                      className="input-field"
                      min={1210}
                      max={1350}
                      value={draft.deathYear}
                      onChange={(e) => setDraft({ ...draft, deathYear: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <label className="form-field" style={{ marginTop: 8 }}>
                  <span>父親（選填：滿 15 歲將套用父子隨仕／在野規則）</span>
                  <select
                    className="input-field"
                    value={draft.fatherId ?? ''}
                    onChange={(e) => setDraft({ ...draft, fatherId: e.target.value || undefined })}
                  >
                    <option value="">（無指定父親）</option>
                    {fatherOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                </label>

                {/* Stats */}
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>
                      四維能力（總和 {totalStats}
                      {pointPoolMode === 'standard' ? ` / 320，剩餘 ${remainingPts}` : ' · 自由模式'}）
                    </strong>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${pointPoolMode === 'standard' ? 'btn-primary' : ''}`}
                        onClick={() => setPointPoolMode('standard')}
                      >
                        標準 320 點
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${pointPoolMode === 'free' ? 'btn-primary' : ''}`}
                        onClick={() => setPointPoolMode('free')}
                      >
                        自由自訂
                      </button>
                    </div>
                  </div>
                  <div className="stat-slider-grid">
                    {([
                      ['leadership', '統率'],
                      ['combat', '武勇'],
                      ['intellect', '智略'],
                      ['politics', '政治'],
                    ] as const).map(([k, label]) => (
                      <div key={k} className="stat-slider-row">
                        <span>{label}</span>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          value={draft[k]}
                          onChange={(e) => handleStatChange(k, Number(e.target.value))}
                        />
                        <strong>{draft[k]}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Aptitudes */}
                <div style={{ marginTop: 10 }}>
                  <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>五項兵種適性</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {(Object.keys(APT_LABELS) as Array<keyof UnitAptitudes>).map((ak) => (
                      <label key={ak} className="apt-chip">
                        <span>{APT_LABELS[ak]}</span>
                        <select
                          value={draft.aptitudes[ak]}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              aptitudes: { ...draft.aptitudes, [ak]: e.target.value as AptitudeGrade },
                            })
                          }
                        >
                          {APT_GRADES.map((gr) => (
                            <option key={gr} value={gr}>{gr}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Traits */}
                <div style={{ marginTop: 10 }}>
                  <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                    專屬特技（最多選 2 項，已選：{draft.traits.join('、') || '無'}）
                  </strong>
                  <div className="trait-picker-grid">
                    {TRAIT_LIST.map((tr) => {
                      const active = draft.traits.includes(tr.name);
                      return (
                        <button
                          key={tr.name}
                          type="button"
                          className={`trait-pill-btn ${active ? 'active' : ''}`}
                          title={tr.description}
                          onClick={() => toggleTrait(tr.name)}
                        >
                          {tr.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 35-Portrait Visual Picker */}
                <div style={{ marginTop: 12 }}>
                  <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                    選擇頭像（共 {CUSTOM_PORTRAITS.length} 款）
                  </strong>
                  <div className="portrait-picker-grid">
                    {CUSTOM_PORTRAITS.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        className={`portrait-tile ${draft.portraitUrl === pt.url ? 'selected' : ''}`}
                        title={`${pt.label}（${REGION_LABELS[pt.region]}）`}
                        onClick={() => setDraft({ ...draft, portraitUrl: pt.url })}
                      >
                        <img src={pt.url} alt={pt.label} />
                        <span>{pt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                  <button type="button" className="btn btn-primary" onClick={handleSaveGeneral}>
                    <Plus size={15} /> 儲存自製武將
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="faction-creator-body">
              <div className="form-row-grid">
                <label className="form-field">
                  <span>新勢力國號 *</span>
                  <input
                    className="input-field"
                    value={factionName}
                    onChange={(e) => setFactionName(e.target.value)}
                    placeholder="例：天策王朝 / 東瀛新幕府"
                  />
                </label>
                <label className="form-field">
                  <span>建築與初始科技文化圈</span>
                  <select
                    className="input-field"
                    value={factionCulture}
                    onChange={(e) => setFactionCulture(e.target.value as CultureId)}
                  >
                    {Object.values(CULTURES).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>命名與舉賢區域</span>
                  <select
                    className="input-field"
                    value={factionRegion}
                    onChange={(e) => setFactionRegion(e.target.value as RegionTag)}
                  >
                    {Object.entries(REGION_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ marginTop: 10 }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>勢力代表色</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {FACTION_COLORS.map((c, idx) => (
                    <button
                      key={c.color}
                      type="button"
                      className={`color-swatch-btn ${factionColorIdx === idx ? 'selected' : ''}`}
                      style={{ backgroundColor: c.color }}
                      onClick={() => setFactionColorIdx(idx)}
                      title={c.label}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>選擇君主（須先建立自製武將）</strong>
                {customGenerals.length === 0 ? (
                  <p style={{ fontSize: 12, color: '#f0b37e' }}>
                    目前尚無自製武將，請先切回「自製武將工坊」建立至少 1 位武將。
                  </p>
                ) : (
                  <div className="saved-gen-grid">
                    {customGenerals.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        className={`saved-gen-card ${rulerId === g.id ? 'selected' : ''}`}
                        onClick={() => {
                          setRulerId(g.id);
                          setRetainerIds((prev) => prev.filter((id) => id !== g.id));
                        }}
                      >
                        <img src={g.portraitUrl} alt={g.name} />
                        <div>
                          <strong>{g.name}</strong>
                          <span>統{g.leadership} 武{g.combat} 智{g.intellect} 政{g.politics}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {customGenerals.length > 1 && (
                <div style={{ marginTop: 12 }}>
                  <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                    隨行自製家臣（最多 3 位，已選 {retainerIds.length}/3）
                  </strong>
                  <div className="saved-gen-grid">
                    {customGenerals
                      .filter((g) => g.id !== (rulerId || customGenerals[0]?.id))
                      .map((g) => {
                        const checked = retainerIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            className={`saved-gen-card ${checked ? 'selected' : ''}`}
                            onClick={() => handleToggleRetainer(g.id)}
                          >
                            <img src={g.portraitUrl} alt={g.name} />
                            <div>
                              <strong>{g.name}</strong>
                              <span>{checked ? '✓ 已編入家臣' : '點擊加入'}</span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div style={{ marginTop: 14 }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>開局據點方式</strong>
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${startMode === 'new_city' ? 'btn-primary' : ''}`}
                    onClick={() => setStartMode('new_city')}
                  >
                    於歐亞無主戰略點建都
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${startMode === 'replace_city' ? 'btn-primary' : ''}`}
                    onClick={() => setStartMode('replace_city')}
                  >
                    取代既有歷史名城開局
                  </button>
                </div>

                {startMode === 'new_city' ? (
                  <div className="start-spot-grid">
                    {CUSTOM_START_SPOTS.map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        className={`spot-card ${selectedSpotId === spot.id ? 'selected' : ''}`}
                        onClick={() => setSelectedSpotId(spot.id)}
                      >
                        <strong>{spot.name}</strong>
                        <span>({spot.col}, {spot.row}) · {spot.description}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <select
                    className="input-field"
                    value={replaceCityId}
                    onChange={(e) => setReplaceCityId(e.target.value)}
                  >
                    {CITY_SEEDS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}（原屬 {c.factionId} · Lv.{c.scale}）
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-start"
                  disabled={customGenerals.length === 0}
                  onClick={handleLaunchFaction}
                >
                  <Flag size={16} /> 以「{factionName || '新勢力'}」立即啟程
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
