import React, { useMemo, useState } from 'react';
import { Dices, Sparkles, X } from 'lucide-react';
import { CUSTOM_PORTRAITS, REGION_LABELS } from '../data/assets';
import { generateTalentPreview, TALENT_DISCOVERY_COST } from '../engine/gameEngine';
import type { GameState, General, GeneralGender, TalentFocus } from '../types/game';

interface TalentDiscoveryModalProps {
  state: GameState;
  defaultCityId?: string;
  onDiscover: (params: {
    cityId: string;
    focus: TalentFocus;
    gender: GeneralGender;
    name: string;
    portraitUrl: string;
  }) => General | null;
  onClose: () => void;
}

export const TalentDiscoveryModal: React.FC<TalentDiscoveryModalProps> = ({
  state,
  defaultCityId,
  onDiscover,
  onClose,
}) => {
  const faction = state.factions[state.playerFactionId];
  const playerCities = useMemo(
    () => Object.values(state.cities).filter((c) => c.factionId === state.playerFactionId),
    [state.cities, state.playerFactionId]
  );
  const regionTag = faction?.regionTag ?? 'chinese';
  const alreadyUsed = state.lastTalentDiscoveryYear >= state.year;

  const [cityId, setCityId] = useState(defaultCityId && playerCities.some((c) => c.id === defaultCityId) ? defaultCityId : playerCities[0]?.id ?? '');
  const [focus, setFocus] = useState<TalentFocus>('balanced');
  const [gender, setGender] = useState<GeneralGender>('male');
  const [seed, setSeed] = useState(() => Date.now());
  const preview = useMemo(() => generateTalentPreview(regionTag, gender, seed), [regionTag, gender, seed]);
  const [customName, setCustomName] = useState(preview.suggestedName);
  const [portraitUrl, setPortraitUrl] = useState(preview.suggestedPortraitUrl);
  const [resultGeneral, setResultGeneral] = useState<General | null>(null);

  const rerollName = (nextGender = gender) => {
    const nextSeed = Date.now() + Math.floor(Math.random() * 99999);
    setSeed(nextSeed);
    const nextPreview = generateTalentPreview(regionTag, nextGender, nextSeed);
    setCustomName(nextPreview.suggestedName);
    setPortraitUrl(nextPreview.suggestedPortraitUrl);
  };

  const handleConfirm = () => {
    const gen = onDiscover({
      cityId,
      focus,
      gender,
      name: customName.trim() || preview.suggestedName,
      portraitUrl,
    });
    if (gen) {
      setResultGeneral(gen);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#f0c067" />
            <span>年度舉賢・發掘培養新武將（{state.year} 年）</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
          {resultGeneral ? (
            <div className="talent-result-card">
              <img src={resultGeneral.portraitUrl} alt={resultGeneral.name} className="talent-result-portrait" />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, color: '#f0c067' }}>舉賢大成・新將冊封！</div>
                <h3 style={{ margin: '4px 0 8px' }}>
                  {resultGeneral.name} <span style={{ fontSize: 13, color: '#bba98b' }}>· {resultGeneral.title}</span>
                </h3>
                <div className="kv-grid" style={{ marginBottom: 8 }}>
                  <div className="kv-item"><span>統率</span><strong>{resultGeneral.leadership}</strong></div>
                  <div className="kv-item"><span>武勇</span><strong>{resultGeneral.combat}</strong></div>
                  <div className="kv-item"><span>智略</span><strong>{resultGeneral.intellect}</strong></div>
                  <div className="kv-item"><span>政治</span><strong>{resultGeneral.politics}</strong></div>
                </div>
                <div style={{ fontSize: 12.5, color: '#d7c8ab' }}>
                  特技：{resultGeneral.traits.join('・') || '無'}｜
                  適性：騎{resultGeneral.aptitudes.cavalry} 弓{resultGeneral.aptitudes.archery} 步{resultGeneral.aptitudes.infantry} 攻{resultGeneral.aptitudes.siege} 水{resultGeneral.aptitudes.naval}
                </div>
                <div style={{ marginTop: 14 }}>
                  <button type="button" className="btn btn-primary" onClick={onClose}>完成冊封</button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: alreadyUsed ? 'rgba(180,70,50,0.18)' : 'rgba(60,150,100,0.16)',
                  border: `1px solid ${alreadyUsed ? 'rgba(220,100,80,0.4)' : 'rgba(90,200,140,0.4)'}`,
                  fontSize: 12.5,
                  color: alreadyUsed ? '#f5b3aa' : '#9be8bd',
                  marginBottom: 12,
                }}
              >
                {alreadyUsed
                  ? '本年度已舉賢過 1 次，請於明年春季重置後再行招募。'
                  : `本年度尚可舉賢 1 次｜消耗國庫金 ${TALENT_DISCOVERY_COST}（目前國庫：金 ${faction?.gold.toLocaleString() ?? 0}）`}
              </div>

              <div className="form-row-grid">
                <label className="form-field">
                  <span>派駐都市</span>
                  <select className="input-field" value={cityId} onChange={(e) => setCityId(e.target.value)}>
                    {playerCities.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}（Lv.{c.scale}）</option>
                    ))}
                  </select>
                </label>

                <label className="form-field">
                  <span>性別</span>
                  <select
                    className="input-field"
                    value={gender}
                    onChange={(e) => {
                      const g = e.target.value as GeneralGender;
                      setGender(g);
                      rerollName(g);
                    }}
                  >
                    <option value="male">男</option>
                    <option value="female">女</option>
                  </select>
                </label>

                <label className="form-field" style={{ gridColumn: 'span 2' }}>
                  <span>武將姓名（可保留系統隨機姓名，或由君主親自賜名）</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input-field"
                      style={{ flex: 1 }}
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="輸入賜名"
                    />
                    <button type="button" className="btn btn-sm" onClick={() => rerollName()}>
                      <Dices size={14} /> 隨機姓名
                    </button>
                  </div>
                </label>
              </div>

              <div style={{ marginTop: 12 }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>選擇培養路線</strong>
                <div className="focus-card-grid">
                  {([
                    ['domestic', '內政專長', '智 70–92 / 政 74–94，擅長理財、建設與外交'],
                    ['military', '武力打仗', '統 74–94 / 武 76–95，擅長野戰突擊與攻城'],
                    ['balanced', '能力平衡', '四維 65–86（10% 奇才 82–92），雙特技'],
                  ] as const).map(([id, title, desc]) => (
                    <button
                      key={id}
                      type="button"
                      className={`spot-card ${focus === id ? 'selected' : ''}`}
                      onClick={() => setFocus(id)}
                    >
                      <strong>{title}</strong>
                      <span>{desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                  選擇頭像（共 {CUSTOM_PORTRAITS.length} 款可選）
                </strong>
                <div className="portrait-picker-grid">
                  {CUSTOM_PORTRAITS.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      className={`portrait-tile ${portraitUrl === pt.url ? 'selected' : ''}`}
                      title={`${pt.label}（${REGION_LABELS[pt.region]}）`}
                      onClick={() => setPortraitUrl(pt.url)}
                    >
                      <img src={pt.url} alt={pt.label} />
                      <span>{pt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={alreadyUsed || (faction?.gold ?? 0) < TALENT_DISCOVERY_COST || !cityId}
                  onClick={handleConfirm}
                >
                  <Sparkles size={15} /> 舉賢登用（金 {TALENT_DISCOVERY_COST}）
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
