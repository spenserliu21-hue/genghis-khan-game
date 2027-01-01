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

  const [cityId, setCityId] = useState(
    defaultCityId && playerCities.some((c) => c.id === defaultCityId)
      ? defaultCityId
      : playerCities[0]?.id ?? ''
  );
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
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-title">
            <Sparkles size={16} color="#f5ce72" />
            年度舉賢・發掘培養新武將（{state.year} 年）
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill">國庫 金 {(faction?.gold ?? 0).toLocaleString()}</span>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {resultGeneral ? (
          <div className="koei-pane" style={{ padding: 20 }}>
            <div className="koei-desk-card" style={{ flexDirection: 'row', alignItems: 'center', gap: 18, padding: 18 }}>
              <img
                src={resultGeneral.portraitUrl}
                alt={resultGeneral.name}
                style={{ width: 112, height: 112, borderRadius: 8, objectFit: 'cover', border: '2px solid #f5c542', flexShrink: 0 }}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, color: '#f0c067', fontWeight: 700 }}>舉賢大成・新將冊封！</div>
                <h3 style={{ margin: 0, fontSize: 20, color: '#fff3d6' }}>
                  {resultGeneral.name} <span style={{ fontSize: 13, color: '#bba98b' }}>· {resultGeneral.title}</span>
                </h3>
                <div className="koei-stat-box-4">
                  <div className="koei-stat-cell"><span>統率</span><strong>{resultGeneral.leadership}</strong></div>
                  <div className="koei-stat-cell"><span>武勇</span><strong>{resultGeneral.combat}</strong></div>
                  <div className="koei-stat-cell"><span>智略</span><strong>{resultGeneral.intellect}</strong></div>
                  <div className="koei-stat-cell"><span>政治</span><strong>{resultGeneral.politics}</strong></div>
                </div>
                <div style={{ fontSize: 12.5, color: '#d7c8ab' }}>
                  特技：{resultGeneral.traits.join('・') || '無'}｜
                  適性：騎{resultGeneral.aptitudes.cavalry} 弓{resultGeneral.aptitudes.archery} 步{resultGeneral.aptitudes.infantry} 攻{resultGeneral.aptitudes.siege} 水{resultGeneral.aptitudes.naval}
                </div>
                <div>
                  <button type="button" className="koei-seal-btn is-gold" style={{ padding: '7px 20px' }} onClick={onClose}>
                    完成冊封
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="koei-split" style={{ gridTemplateColumns: '1fr 1.15fr' }}>
              {/* 左欄：舉賢條件與培養路線 */}
              <div className="koei-pane koei-pane-border">
                <div
                  style={{
                    padding: '6px 10px',
                    borderRadius: 4,
                    background: alreadyUsed ? 'rgba(180,70,50,0.18)' : 'rgba(60,150,100,0.16)',
                    border: `1px solid ${alreadyUsed ? 'rgba(220,100,80,0.4)' : 'rgba(90,200,140,0.4)'}`,
                    fontSize: 12,
                    color: alreadyUsed ? '#f5b3aa' : '#9be8bd',
                  }}
                >
                  {alreadyUsed
                    ? '本年度已舉賢過 1 次，請於明年春季重置後再行招募。'
                    : `本年度尚可舉賢 1 次｜消耗國庫金 ${TALENT_DISCOVERY_COST}`}
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <img
                    src={portraitUrl}
                    alt="預覽頭像"
                    style={{ width: 64, height: 64, borderRadius: 6, objectFit: 'cover', border: '1.5px solid #c9a252', flexShrink: 0 }}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, flex: 1 }}>
                    <label className="form-field" style={{ fontSize: 11 }}>
                      <span>派駐都市</span>
                      <select className="input-field" style={{ padding: '3px 5px', fontSize: 12 }} value={cityId} onChange={(e) => setCityId(e.target.value)}>
                        {playerCities.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}（Lv.{c.scale}）</option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field" style={{ fontSize: 11 }}>
                      <span>性別</span>
                      <select
                        className="input-field"
                        style={{ padding: '3px 5px', fontSize: 12 }}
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
                    <label className="form-field" style={{ gridColumn: 'span 2', fontSize: 11 }}>
                      <span>武將姓名（可親自賜名）</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <input
                          className="input-field"
                          style={{ flex: 1, padding: '3px 6px', fontSize: 12 }}
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          placeholder="輸入賜名"
                        />
                        <button type="button" className="koei-seal-btn" onClick={() => rerollName()}>
                          <Dices size={13} /> 隨機
                        </button>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="koei-section-bar"><span>選擇培養路線</span></div>
                <div className="koei-cmd-grid-3" style={{ gap: 6 }}>
                  {([
                    ['domestic', '內政專長', '智70–92 / 政74–94，理財建設外交'],
                    ['military', '武力打仗', '統74–94 / 武76–95，野戰突擊攻城'],
                    ['balanced', '能力平衡', '四維65–86（10%奇才85–96），雙特技'],
                  ] as const).map(([id, title, desc]) => (
                    <button
                      key={id}
                      type="button"
                      className={`spot-card ${focus === id ? 'selected' : ''}`}
                      style={{ padding: '8px 9px' }}
                      onClick={() => setFocus(id)}
                    >
                      <strong style={{ fontSize: 12.5 }}>{title}</strong>
                      <span style={{ fontSize: 10.5, lineHeight: 1.4 }}>{desc}</span>
                    </button>
                  ))}
                </div>

                <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(201,162,82,0.22)' }}>
                  <button type="button" className="btn btn-sm" onClick={onClose}>取消</button>
                  <button
                    type="button"
                    className="koei-seal-btn is-gold"
                    style={{ padding: '7px 18px', fontSize: 13 }}
                    disabled={alreadyUsed || (faction?.gold ?? 0) < TALENT_DISCOVERY_COST || !cityId}
                    onClick={handleConfirm}
                  >
                    <Sparkles size={14} /> 舉賢登用（金 {TALENT_DISCOVERY_COST}）
                  </button>
                </div>
              </div>

              {/* 右欄：43 款頭像一頁全覽 */}
              <div className="koei-pane" style={{ gap: 5 }}>
                <div className="koei-section-bar"><span>選擇頭像（共 {CUSTOM_PORTRAITS.length} 款）</span></div>
                <div className="koei-portrait-grid-7" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
                  {CUSTOM_PORTRAITS.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      className={`koei-portrait-cell ${portraitUrl === pt.url ? 'is-selected' : ''}`}
                      title={`${pt.label}（${REGION_LABELS[pt.region]}）`}
                      onClick={() => setPortraitUrl(pt.url)}
                    >
                      <img src={pt.url} alt={pt.label} />
                      <span>{pt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
