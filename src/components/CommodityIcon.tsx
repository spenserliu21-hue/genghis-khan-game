import React from 'react';
import { SPECIALTIES } from '../data/trade';
import type { SpecialtyId } from '../types/game';

interface CommodityIconProps {
  specialtyId: SpecialtyId;
  size?: number;
}

export const CommodityIcon: React.FC<CommodityIconProps> = ({
  specialtyId,
  size = 22,
}) => {
  const spec = SPECIALTIES[specialtyId] ?? SPECIALTIES.frontier_goods;
  const stroke = spec.color;

  const renderGlyph = () => {
    switch (spec.category) {
      case 'livestock':
        // Stylized horse / horn crest
        return (
          <path
            d="M7 17c1-4 3-7 6-9l3-1-1 3c2 1 3 3 2 5-1 1.5-2.5 2-4 2H7z"
            fill="none"
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        );
      case 'textile':
        // Rolled silk / brocade bolt
        return (
          <g fill="none" stroke={stroke} strokeWidth="1.5">
            <rect x="6" y="7" width="12" height="10" rx="2.5" />
            <path d="M9 7v10M15 7v10M6 12h12" />
          </g>
        );
      case 'metal_craft':
        // Crossed blade / anvil craft
        return (
          <g fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round">
            <path d="M7 17L16.5 7.5M14 7h3v3M8 13l3 3M6.5 15.5l2 2" />
          </g>
        );
      case 'luxury':
        // Faceted jewel / chalice
        return (
          <g fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round">
            <polygon points="12,5 18,10 12,19 6,10" />
            <path d="M6 10h12M9.5 10L12 19l2.5-9" />
          </g>
        );
      case 'agriculture':
        // Tea leaf & grain stem
        return (
          <g fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round">
            <path d="M12 18V7" />
            <path d="M12 13c-3.5 0-5-2-5-4.5 2.8 0 5 1.7 5 4.5z" />
            <path d="M12 11c3.5 0 5-2 5-4.5-2.8 0-5 1.7-5 4.5z" />
          </g>
        );
      case 'knowledge':
        // Unrolled ancient scroll
        return (
          <g fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round">
            <path d="M7 6h9a2 2 0 0 1 0 4H8a2 2 0 0 0 0 4h8a2 2 0 0 1 0 4H7" />
            <path d="M7 6v12" />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{
        flexShrink: 0,
        borderRadius: '50%',
        background: 'rgba(20, 15, 10, 0.92)',
        border: `1.4px solid ${stroke}`,
      }}
      aria-label={spec.name}
    >
      {renderGlyph()}
    </svg>
  );
};
