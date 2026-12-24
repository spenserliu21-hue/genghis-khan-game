import React from 'react';
import { Crown, Heart, ShieldAlert, Store, Swords, X } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import { TENDENCY_META } from '../engine/banquetEngine';
import { CONSORT_SOURCE_LABELS } from '../engine/consortAcquisition';
import type { PendingConsortOffer } from '../types/game';
import { resolveConsortDisplay, resolveConsortPortraitUrl } from '../utils/consortPhotoStore';

interface ConsortOfferModalProps {
  offer: PendingConsortOffer;
  playerGold: number;
  onResolve: (offerId: string, accept: boolean) => void;
}

export const ConsortOfferModal: React.FC<ConsortOfferModalProps> = ({
  offer,
  playerGold,
  onResolve,
}) => {
  const consort = resolveConsortDisplay(offer.consort);
  const portraitSrc = resolveConsortPortraitUrl(offer.consort.id, consort.portraitUrl);
  const blocked = Boolean(offer.blockedReason);
  const insufficientGold = offer.goldCost > 0 && playerGold < offer.goldCost;
  const cultureName = CULTURES[consort.culture]?.name ?? consort.culture;
  const tendencyMeta = consort.tendency ? TENDENCY_META[consort.tendency] : null;
  const sourceLabel =
    CONSORT_SOURCE_LABELS[consort.source ?? offer.kind] ?? '後宮事件';

  const Icon =
    offer.kind === 'islamic_merchant'
      ? Store
      : offer.kind === 'faction_eliminated'
        ? Crown
        : Swords;

  return (
    <div className="modal-backdrop">
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 520,
          width: '92vw',
          background: 'linear-gradient(155deg, #2b1a2a 0%, #191121 100%)',
          border: `1.5px solid ${blocked ? '#f5a599' : '#f0c067'}`,
        }}
      >
        <div className="modal-header" style={{ borderBottomColor: 'rgba(255,255,255,0.14)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon size={18} color={blocked ? '#f5a599' : '#f0c067'} />
            <span>{offer.title}</span>
          </div>
          <span
            style={{
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'rgba(240,192,103,0.18)',
              border: '1px solid rgba(240,192,103,0.45)',
              color: '#ffe39c',
            }}
          >
            {sourceLabel}
          </span>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {portraitSrc && (
              <img
                src={portraitSrc}
                alt={consort.name}
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid #f0c067',
                }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0, lineHeight: 1.7 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#fff6e5' }}>
                {consort.name}
                {consort.title && (
                  <span style={{ fontSize: 12, color: '#f0c067', marginLeft: 8, fontWeight: 400 }}>
                    {consort.title}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: '#e6cfe0' }}>
                文化：{cultureName}
                {tendencyMeta ? ` ｜ 傾向：${tendencyMeta.label}（${tendencyMeta.hint}）` : ''}
              </div>
              {offer.goldCost > 0 && (
                <div style={{ fontSize: 12.5, color: insufficientGold ? '#f5a599' : '#ffe375' }}>
                  迎娶費用：金 {offer.goldCost.toLocaleString()}（國庫 金 {playerGold.toLocaleString()}）
                </div>
              )}
            </div>
          </div>

          <p style={{ fontSize: 13.5, color: '#f5e7d0', lineHeight: 1.7, margin: 0 }}>
            {offer.description}
          </p>

          {blocked && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(245,165,153,0.12)',
                border: '1px solid rgba(245,165,153,0.55)',
                color: '#ffbdb2',
                fontSize: 12.5,
              }}
            >
              <ShieldAlert size={16} />
              <span>{offer.blockedReason}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              className="btn"
              onClick={() => onResolve(offer.id, false)}
            >
              <X size={14} /> {blocked ? '依禮護送／放歸' : '婉拒／禮送'}
            </button>
            {!blocked && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={insufficientGold}
                title={insufficientGold ? `資金不足（需要金 ${offer.goldCost}）` : undefined}
                onClick={() => onResolve(offer.id, true)}
              >
                <Heart size={14} /> 納入後宮
                {offer.goldCost > 0 ? `（金 ${offer.goldCost}）` : ''}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
