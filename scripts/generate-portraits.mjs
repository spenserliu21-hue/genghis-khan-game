import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const portraitsDir = path.join(root, 'public', 'assets', 'portraits');
const customDir = path.join(portraitsDir, 'custom');
fs.mkdirSync(customDir, { recursive: true });

function renderHeadgear(type, primary, accent) {
  switch (type) {
    case 'mongol_helm':
      return `
        <path d="M90 100 Q128 42 166 100 Z" fill="#4f4842" stroke="${accent}" stroke-width="2.5"/>
        <path d="M84 96 Q128 84 172 96 Q170 112 128 106 Q86 112 84 96 Z" fill="#5e412d" stroke="${accent}" stroke-width="1.5"/>
        <rect x="124" y="42" width="8" height="22" rx="3" fill="${accent}"/>
        <path d="M128 42 Q144 30 156 44 Q138 48 128 56 Z" fill="#c0392b"/>`;
    case 'mongol_fur':
      return `
        <path d="M88 102 C88 64, 168 64, 168 102 Z" fill="${primary}" stroke="${accent}" stroke-width="2"/>
        <path d="M80 96 Q128 80 176 96 L172 112 Q128 100 84 112 Z" fill="#6b4b32" stroke="#3c2618" stroke-width="2"/>
        <circle cx="128" cy="70" r="6" fill="${accent}"/>`;
    case 'boqta':
      return `
        <path d="M108 88 L114 26 L142 26 L148 88 Z" fill="#9c2c24" stroke="${accent}" stroke-width="2.5"/>
        <ellipse cx="128" cy="26" rx="18" ry="6" fill="${accent}" opacity="0.95"/>
        <path d="M122 24 L126 10 M134 24 L130 10" stroke="#f6e6b8" stroke-width="2"/>
        <path d="M88 94 Q128 76 168 94 L164 106 Q128 94 92 106 Z" fill="${accent}"/>`;
    case 'futou':
      return `
        <rect x="92" y="72" width="72" height="22" rx="6" fill="#231c18" stroke="${accent}" stroke-width="2"/>
        <rect x="102" y="54" width="52" height="20" rx="5" fill="#2c241e" stroke="${accent}" stroke-width="2"/>
        <rect x="30" y="78" width="66" height="7" rx="3.5" fill="#1e1714" stroke="${accent}" stroke-width="1.5"/>
        <rect x="160" y="78" width="66" height="7" rx="3.5" fill="#1e1714" stroke="${accent}" stroke-width="1.5"/>
        <circle cx="128" cy="64" r="5" fill="${accent}"/>`;
    case 'chinese_helm':
      return `
        <path d="M88 98 Q128 46 168 98 Z" fill="#3a3f46" stroke="${accent}" stroke-width="2.5"/>
        <rect x="86" y="92" width="84" height="12" rx="4" fill="${accent}"/>
        <path d="M128 50 Q146 28 164 56 Q142 56 128 66 Z" fill="#b83227"/>
        <path d="M84 102 L80 144 L94 140 L94 102 Z" fill="#31363c" stroke="${accent}" stroke-width="1.2"/>
        <path d="M172 102 L176 144 L162 140 L162 102 Z" fill="#31363c" stroke="${accent}" stroke-width="1.2"/>`;
    case 'imperial_crown':
      return `
        <rect x="92" y="70" width="72" height="22" rx="5" fill="#2b211b" stroke="${accent}" stroke-width="2"/>
        <polygon points="74,64 182,64 176,76 80,76" fill="#221914" stroke="${accent}" stroke-width="2"/>
        <path d="M86 76 L86 96 M102 76 L102 96 M118 76 L118 96 M138 76 L138 96 M154 76 L154 96 M170 76 L170 96" stroke="${accent}" stroke-width="1.6"/>
        <circle cx="86" cy="98" r="2.2" fill="#f7e5b0"/><circle cx="102" cy="98" r="2.2" fill="#f7e5b0"/><circle cx="118" cy="98" r="2.2" fill="#f7e5b0"/><circle cx="138" cy="98" r="2.2" fill="#f7e5b0"/><circle cx="154" cy="98" r="2.2" fill="#f7e5b0"/><circle cx="170" cy="98" r="2.2" fill="#f7e5b0"/>`;
    case 'eboshi':
      return `
        <path d="M98 96 C96 58, 120 34, 152 38 C162 56, 160 80, 158 96 Z" fill="#1b1c24" stroke="${accent}" stroke-width="2"/>
        <path d="M92 92 Q128 84 164 92 L162 102 Q128 94 94 102 Z" fill="${accent}"/>`;
    case 'kabuto':
      return `
        <path d="M82 100 Q128 50 174 100 Z" fill="#2b2626" stroke="${accent}" stroke-width="2.5"/>
        <path d="M70 98 Q128 112 186 98 L178 112 Q128 124 78 112 Z" fill="#3a2a24" stroke="${accent}" stroke-width="2"/>
        <path d="M128 84 L82 40 L108 72 L128 62 L148 72 L174 40 Z" fill="${accent}" stroke="#7a5418" stroke-width="1.5"/>
        <circle cx="128" cy="76" r="5" fill="#d64545"/>`;
    case 'topknot':
      return `
        <path d="M90 100 C92 66, 164 66, 166 100 C162 84, 146 78, 128 78 C110 78, 94 84, 90 100 Z" fill="#1d1816"/>
        <ellipse cx="128" cy="64" rx="12" ry="9" fill="#1d1816" stroke="${accent}" stroke-width="1.5"/>
        <rect x="120" y="68" width="16" height="5" rx="2" fill="${accent}"/>`;
    case 'goryeo_helm':
      return `
        <path d="M92 98 Q128 48 164 98 Z" fill="#2b5563" stroke="${accent}" stroke-width="2.5"/>
        <path d="M86 94 Q128 84 170 94 L168 106 Q128 98 88 106 Z" fill="${accent}"/>
        <path d="M128 48 L128 32 M122 36 Q128 24 138 36" stroke="#d94e4e" stroke-width="4" stroke-linecap="round"/>`;
    case 'goryeo_crown':
      return `
        <path d="M94 94 L94 64 Q128 46 162 64 L162 94 Z" fill="#1d1a1f" stroke="${accent}" stroke-width="2"/>
        <circle cx="128" cy="70" r="8" fill="${accent}"/>
        <path d="M82 94 Q128 84 174 94 L170 102 Q128 94 86 102 Z" fill="${accent}"/>`;
    case 'turban_royal':
      return `
        <ellipse cx="128" cy="78" rx="48" ry="30" fill="#f0ead6" stroke="${accent}" stroke-width="2.5"/>
        <path d="M84 82 Q128 56 172 82" fill="none" stroke="${primary}" stroke-width="5" opacity="0.8"/>
        <path d="M92 92 Q128 70 164 92" fill="none" stroke="${accent}" stroke-width="3.5"/>
        <circle cx="128" cy="76" r="8" fill="#1d7a63" stroke="${accent}" stroke-width="2"/>
        <path d="M128 68 Q134 46 146 40 Q138 56 132 68 Z" fill="#f9f3e0"/>`;
    case 'turban_scholar':
      return `
        <ellipse cx="128" cy="74" rx="46" ry="32" fill="${primary}" stroke="${accent}" stroke-width="2"/>
        <path d="M88 76 Q128 56 168 76" fill="none" stroke="${accent}" stroke-width="3" opacity="0.85"/>
        <path d="M94 88 Q128 72 162 88" fill="none" stroke="#e8dcc0" stroke-width="2.5" opacity="0.7"/>`;
    case 'spangenhelm':
      return `
        <path d="M90 100 Q128 38 166 100 Z" fill="#8b949e" stroke="${accent}" stroke-width="2.5"/>
        <rect x="125" y="42" width="6" height="58" fill="${accent}"/>
        <path d="M86 96 L170 96 L170 106 L86 106 Z" fill="${accent}"/>
        <path d="M86 104 L82 146 L98 140 L96 104 Z" fill="#5e656d" opacity="0.9"/>
        <path d="M170 104 L174 146 L158 140 L160 104 Z" fill="#5e656d" opacity="0.9"/>`;
    case 'hood':
      return `
        <path d="M74 176 C70 96, 92 50, 128 48 C164 50, 186 96, 182 176 L160 176 C164 114, 152 80, 128 78 C104 80, 92 114, 96 176 Z" fill="${primary}" stroke="#1c1917" stroke-width="2"/>
        <path d="M96 138 Q128 152 160 138 L164 166 Q128 176 92 166 Z" fill="#2c2927" opacity="0.88"/>`;
    case 'euro_crown':
      return `
        <path d="M88 94 L88 64 L106 78 L128 52 L150 78 L168 64 L168 94 Z" fill="${accent}" stroke="#6c4d14" stroke-width="2.5"/>
        <circle cx="128" cy="78" r="5" fill="#b83227"/>
        <circle cx="104" cy="84" r="3.5" fill="#2563eb"/>
        <circle cx="152" cy="84" r="3.5" fill="#16a34a"/>`;
    case 'great_coif':
      return `
        <path d="M86 102 Q128 52 170 102 L172 146 L156 142 L156 100 Q128 84 100 100 L100 142 L84 146 Z" fill="#6f7782" stroke="#363b42" stroke-width="2"/>
        <path d="M88 92 Q128 78 168 92 L168 100 Q128 86 88 100 Z" fill="${accent}"/>`;
    case 'corno':
      return `
        <path d="M88 98 C86 64, 118 52, 134 38 C144 50, 168 62, 168 98 Z" fill="${primary}" stroke="${accent}" stroke-width="2.5"/>
        <path d="M86 92 Q128 78 170 92 L168 104 Q128 92 88 104 Z" fill="${accent}"/>`;
    case 'byzantine_crown':
      return `
        <path d="M86 94 C86 60, 170 60, 170 94 Z" fill="#6b21a8" stroke="${accent}" stroke-width="2.5"/>
        <rect x="86" y="84" width="84" height="14" rx="4" fill="${accent}"/>
        <circle cx="128" cy="52" r="5" fill="${accent}"/>
        <path d="M86 98 L82 132 M170 98 L174 132" stroke="${accent}" stroke-width="3" stroke-dasharray="4 3"/>`;
    case 'rus_hat':
      return `
        <path d="M90 98 Q128 46 166 98 Z" fill="${primary}" stroke="${accent}" stroke-width="2"/>
        <path d="M78 96 Q128 78 178 96 L176 116 Q128 102 80 116 Z" fill="#5c4028" stroke="#2c1d10" stroke-width="2"/>
        <circle cx="128" cy="68" r="5" fill="${accent}"/>`;
    case 'kettle_helm':
      return `
        <path d="M90 94 Q128 46 166 94 Z" fill="#6c737c" stroke="#2f353c" stroke-width="2"/>
        <ellipse cx="128" cy="96" rx="56" ry="11" fill="#7c858f" stroke="#2f353c" stroke-width="2"/>`;
    case 'female_veil':
      return `
        <path d="M82 178 C78 112, 92 64, 128 62 C164 64, 178 112, 174 178 Z" fill="${primary}" opacity="0.92"/>
        <path d="M90 88 Q128 68 166 88" fill="none" stroke="${accent}" stroke-width="5"/>
        <circle cx="128" cy="78" r="6" fill="#d94646" stroke="${accent}" stroke-width="2"/>`;
    case 'female_circlet':
      return `
        <path d="M88 156 C86 98, 98 66, 128 66 C158 66, 170 98, 168 156 Z" fill="${primary}" opacity="0.95"/>
        <path d="M92 92 L106 76 L128 84 L150 76 L164 92" fill="none" stroke="${accent}" stroke-width="4" stroke-linejoin="round"/>
        <circle cx="128" cy="80" r="5" fill="#7ee6e2" stroke="${accent}" stroke-width="1.5"/>`;
    case 'female_bun':
      return `
        <path d="M90 148 C88 92, 100 66, 128 66 C156 66, 168 92, 166 148 Z" fill="#1e1714"/>
        <circle cx="128" cy="58" r="14" fill="#1e1714" stroke="${accent}" stroke-width="1.5"/>
        <path d="M98 76 L158 46" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
        <circle cx="158" cy="46" r="4" fill="#e11d48"/>`;
    case 'monk_shawl':
      return `
        <path d="M94 98 C94 64, 162 64, 162 98 C154 84, 142 78, 128 78 C114 78, 102 84, 94 98 Z" fill="#8f2424" opacity="0.35"/>`;
    case 'academic_cap':
      return `
        <path d="M86 98 C86 64, 170 64, 170 98 Z" fill="#231f20" stroke="${accent}" stroke-width="2"/>
        <rect x="82" y="92" width="92" height="10" rx="5" fill="#181516" stroke="${accent}" stroke-width="1.5"/>`;
    default:
      return '';
  }
}

function renderPortraitSvg(p) {
  const { bg1, bg2, robe1, robe2, accent, skin, hair, gender, headgear, beard, armor, scarf } = p;
  const facialHair =
    gender === 'male'
      ? beard === 'full'
        ? `<path d="M98 134 C96 164, 114 176, 128 176 C142 176, 160 164, 158 134 Q146 148 128 148 Q110 148 98 134 Z" fill="${hair}"/>
           <path d="M106 135 Q128 142 150 135" fill="none" stroke="${hair}" stroke-width="4" stroke-linecap="round"/>`
        : beard === 'goatee'
          ? `<path d="M108 135 Q128 141 148 135" fill="none" stroke="${hair}" stroke-width="3" stroke-linecap="round"/>
             <path d="M116 148 Q128 168 140 148 Q128 158 116 148 Z" fill="${hair}"/>`
          : beard === 'mustache'
            ? `<path d="M104 137 Q120 132 128 136 Q136 132 152 137" fill="none" stroke="${hair}" stroke-width="3.5" stroke-linecap="round"/>`
            : ''
      : '';

  const shoulderExtra = armor
    ? `<path d="M40 256 C46 202, 74 178, 102 178 L108 214 L76 226 Z" fill="#4f5660" stroke="${accent}" stroke-width="2" opacity="0.85"/>
       <path d="M216 256 C210 202, 182 178, 154 178 L148 214 L180 226 Z" fill="#4f5660" stroke="${accent}" stroke-width="2" opacity="0.85"/>`
    : '';

  const scarfHtml = scarf
    ? `<path d="M78 174 Q128 206 178 174 L188 206 Q128 232 68 206 Z" fill="${accent}" opacity="0.88"/>`
    : '';

  const eyeSize = gender === 'female' ? 3.2 : 2.6;
  const mouthHtml =
    gender === 'female'
      ? `<path d="M119 140 Q128 145 137 140" fill="none" stroke="#a64b4b" stroke-width="2.6" stroke-linecap="round"/>`
      : `<path d="M118 140 Q128 142 138 140" fill="none" stroke="#7d4f3a" stroke-width="2.2" stroke-linecap="round"/>`;

  const sideHair =
    gender === 'female'
      ? `<path d="M88 106 C80 144, 86 172, 100 186 L104 128 Z" fill="${hair}"/>
         <path d="M168 106 C176 144, 170 172, 156 186 L152 128 Z" fill="${hair}"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="70%">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </radialGradient>
    <linearGradient id="robe" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${robe1}"/>
      <stop offset="100%" stop-color="${robe2}"/>
    </linearGradient>
    <radialGradient id="face" cx="46%" cy="40%" r="60%">
      <stop offset="0%" stop-color="${skin}"/>
      <stop offset="100%" stop-color="#a87654" stop-opacity="0.92"/>
    </radialGradient>
  </defs>
  <rect width="256" height="256" fill="url(#bg)"/>
  <circle cx="128" cy="116" r="96" fill="${accent}" opacity="0.06"/>
  <circle cx="128" cy="128" r="118" fill="none" stroke="${accent}" stroke-width="3" opacity="0.5"/>
  <path d="M36 256 C42 196, 82 172, 128 172 C174 172, 214 196, 220 256 Z" fill="url(#robe)" stroke="#1f1510" stroke-width="3"/>
  ${shoulderExtra}
  <path d="M96 176 L128 218 L160 176" fill="none" stroke="${accent}" stroke-width="4"/>
  <path d="M110 192 L128 256 L146 192" fill="${accent}" opacity="0.28"/>
  ${scarfHtml}
  ${sideHair}
  <rect x="112" y="148" width="32" height="32" rx="8" fill="${skin}"/>
  <ellipse cx="93" cy="118" rx="6" ry="10" fill="${skin}" stroke="#7f5438" stroke-width="1.2"/>
  <ellipse cx="163" cy="118" rx="6" ry="10" fill="${skin}" stroke="#7f5438" stroke-width="1.2"/>
  <ellipse cx="128" cy="116" rx="${gender === 'female' ? 31 : 34}" ry="${gender === 'female' ? 40 : 42}" fill="url(#face)" stroke="#7c5236" stroke-width="1.8"/>
  <path d="M128 112 L125 129 L132 130" fill="none" stroke="#8a5a3a" stroke-width="1.8" stroke-linecap="round"/>
  ${mouthHtml}
  ${facialHair}
  <path d="M105 104 Q113 99 121 104" fill="none" stroke="${hair}" stroke-width="${gender === 'female' ? 2 : 2.8}" stroke-linecap="round"/>
  <path d="M135 104 Q143 99 151 104" fill="none" stroke="${hair}" stroke-width="${gender === 'female' ? 2 : 2.8}" stroke-linecap="round"/>
  <ellipse cx="113" cy="112" rx="5.5" ry="3.2" fill="#f7f3eb"/>
  <ellipse cx="143" cy="112" rx="5.5" ry="3.2" fill="#f7f3eb"/>
  <circle cx="113" cy="112" r="${eyeSize}" fill="#231811"/>
  <circle cx="143" cy="112" r="${eyeSize}" fill="#231811"/>
  ${renderHeadgear(headgear, robe1, accent)}
</svg>`;
}

// 4 new faction ruler portraits
const rulers = {
  kamakura: { bg1: '#593344', bg2: '#1a0f18', robe1: '#2e3f6e', robe2: '#18213a', accent: '#e7be6b', skin: '#efd0b0', hair: '#1d1614', gender: 'male', headgear: 'eboshi', beard: 'none', armor: true },
  goryeo: { bg1: '#264d56', bg2: '#0f1e24', robe1: '#9e2a2b', robe2: '#541416', accent: '#f0c66c', skin: '#eccba8', hair: '#231915', gender: 'male', headgear: 'goryeo_crown', beard: 'goatee', armor: false },
  delhi: { bg1: '#6e4526', bg2: '#23150b', robe1: '#1d6f5a', robe2: '#0e3c30', accent: '#f2c86b', skin: '#c89264', hair: '#1c1512', gender: 'male', headgear: 'turban_royal', beard: 'full', armor: true },
  east_europe: { bg1: '#2f3d66', bg2: '#101627', robe1: '#8b2635', robe2: '#47121b', accent: '#e7bd65', skin: '#eccbb0', hair: '#5a3921', gender: 'male', headgear: 'rus_hat', beard: 'full', armor: true },
};

for (const [key, cfg] of Object.entries(rulers)) {
  fs.writeFileSync(path.join(portraitsDir, `${key}.svg`), renderPortraitSvg(cfg), 'utf8');
}

// 35 custom/selectable portraits
const customs = [
  // East Asia & Steppe (1-12)
  { bg1: '#5a3f22', bg2: '#1c130a', robe1: '#8c5324', robe2: '#48290f', accent: '#e6b85c', skin: '#e0b48a', hair: '#211914', gender: 'male', headgear: 'mongol_helm', beard: 'mustache', armor: true },
  { bg1: '#495232', bg2: '#171c10', robe1: '#6d4b2b', robe2: '#352212', accent: '#d9b26f', skin: '#e5ba92', hair: '#1e1713', gender: 'male', headgear: 'mongol_fur', beard: 'none', armor: true },
  { bg1: '#61333b', bg2: '#1f1014', robe1: '#a3352f', robe2: '#561816', accent: '#f2ca70', skin: '#f0cfb2', hair: '#1c1513', gender: 'female', headgear: 'boqta', beard: 'none', armor: false },
  { bg1: '#3a342a', bg2: '#15120e', robe1: '#4a5543', robe2: '#23291f', accent: '#d6b16a', skin: '#dcaf86', hair: '#8d8781', gender: 'male', headgear: 'mongol_fur', beard: 'full', armor: false },
  { bg1: '#4a2e25', bg2: '#190f0c', robe1: '#7d2824', robe2: '#3e1210', accent: '#e3bb68', skin: '#e8c19a', hair: '#201713', gender: 'male', headgear: 'chinese_helm', beard: 'mustache', armor: true },
  { bg1: '#3d332d', bg2: '#16110e', robe1: '#8f2d2d', robe2: '#4a1515', accent: '#e8c474', skin: '#ecc6a0', hair: '#2b201b', gender: 'male', headgear: 'futou', beard: 'goatee', armor: false },
  { bg1: '#5b421f', bg2: '#1e1508', robe1: '#c88c28', robe2: '#6e490d', accent: '#f7db8e', skin: '#f0cca8', hair: '#1d1613', gender: 'male', headgear: 'imperial_crown', beard: 'none', armor: false },
  { bg1: '#58292d', bg2: '#1e0d0f', robe1: '#9e262b', robe2: '#521114', accent: '#e8c272', skin: '#f2d3b7', hair: '#1b1514', gender: 'female', headgear: 'female_bun', beard: 'none', armor: true },
  { bg1: '#363b52', bg2: '#12141e', robe1: '#9e2b25', robe2: '#4e1310', accent: '#edc36c', skin: '#edd0b4', hair: '#1c1614', gender: 'male', headgear: 'kabuto', beard: 'mustache', armor: true },
  { bg1: '#2d3a45', bg2: '#10151b', robe1: '#2d4059', robe2: '#16212e', accent: '#d9ae5f', skin: '#e8c7a7', hair: '#1b1614', gender: 'male', headgear: 'topknot', beard: 'none', armor: true },
  { bg1: '#4d2f44', bg2: '#190e16', robe1: '#6e325c', robe2: '#37172d', accent: '#f0c878', skin: '#f4d7bd', hair: '#191414', gender: 'female', headgear: 'female_bun', beard: 'none', armor: false },
  { bg1: '#284a54', bg2: '#0f1c20', robe1: '#2e6b78', robe2: '#17373e', accent: '#ecc066', skin: '#e9c6a4', hair: '#1f1815', gender: 'male', headgear: 'goryeo_helm', beard: 'goatee', armor: true },
  // South/Central Asia & Islamic World (13-24)
  { bg1: '#694024', bg2: '#211309', robe1: '#b8681f', robe2: '#63330a', accent: '#f5ce74', skin: '#c48d60', hair: '#1a1411', gender: 'male', headgear: 'turban_royal', beard: 'full', armor: true },
  { bg1: '#66341d', bg2: '#221008', robe1: '#c45b25', robe2: '#6c2d0d', accent: '#f0c062', skin: '#bd8457', hair: '#1b1512', gender: 'male', headgear: 'turban_scholar', beard: 'mustache', armor: true },
  { bg1: '#245243', bg2: '#0b1d17', robe1: '#1d7a5b', robe2: '#0d3f2e', accent: '#f5cf72', skin: '#ce996e', hair: '#1a1412', gender: 'female', headgear: 'female_veil', beard: 'none', armor: false },
  { bg1: '#592921', bg2: '#1e0d0a', robe1: '#8f2e24', robe2: '#4b1610', accent: '#e7ba64', skin: '#b98055', hair: '#1a1412', gender: 'male', headgear: 'spangenhelm', beard: 'full', armor: true },
  { bg1: '#283d59', bg2: '#0d1522', robe1: '#244573', robe2: '#11223b', accent: '#ecc36c', skin: '#d8a980', hair: '#a09a93', gender: 'male', headgear: 'turban_scholar', beard: 'full', armor: false },
  { bg1: '#1e4d4f', bg2: '#0b1e1f', robe1: '#236e70', robe2: '#103839', accent: '#e6bb68', skin: '#d9ab82', hair: '#1f1814', gender: 'male', headgear: 'spangenhelm', beard: 'goatee', armor: true },
  { bg1: '#614a29', bg2: '#21180b', robe1: '#ded2b6', robe2: '#8a7a5c', accent: '#e6b85c', skin: '#cfa074', hair: '#1e1714', gender: 'male', headgear: 'turban_royal', beard: 'full', armor: false },
  { bg1: '#572826', bg2: '#1c0c0b', robe1: '#9c2d29', robe2: '#501412', accent: '#f0c368', skin: '#d2a176', hair: '#1c1512', gender: 'male', headgear: 'spangenhelm', beard: 'mustache', armor: true },
  { bg1: '#283a5e', bg2: '#0d1424', robe1: '#274c8c', robe2: '#13264a', accent: '#f2cc78', skin: '#ddb088', hair: '#1c1513', gender: 'female', headgear: 'female_veil', beard: 'none', armor: false },
  { bg1: '#2a2e33', bg2: '#0e1012', robe1: '#31363c', robe2: '#16191c', accent: '#c7a461', skin: '#d1a37b', hair: '#1b1614', gender: 'male', headgear: 'hood', beard: 'none', armor: false, scarf: true },
  { bg1: '#593e22', bg2: '#1f140a', robe1: '#9e6b29', robe2: '#523410', accent: '#f0c66d', skin: '#d8ab82', hair: '#30241c', gender: 'male', headgear: 'turban_scholar', beard: 'goatee', armor: false },
  { bg1: '#592323', bg2: '#1e0b0b', robe1: '#7d2020', robe2: '#420f0f', accent: '#f0be59', skin: '#deb48f', hair: '#b8b2aa', gender: 'male', headgear: 'monk_shawl', beard: 'none', armor: false, scarf: true },
  // Western & Eastern Europe (25-35)
  { bg1: '#263a5c', bg2: '#0d1524', robe1: '#244b85', robe2: '#112545', accent: '#f2cb72', skin: '#f2d3ba', hair: '#6c4928', gender: 'male', headgear: 'euro_crown', beard: 'goatee', armor: false },
  { bg1: '#3c434a', bg2: '#14171a', robe1: '#d8d5ce', robe2: '#7a756c', accent: '#b83227', skin: '#eccab0', hair: '#543a24', gender: 'male', headgear: 'great_coif', beard: 'none', armor: true },
  { bg1: '#572736', bg2: '#1d0c11', robe1: '#852843', robe2: '#441221', accent: '#f0c874', skin: '#f5d9c3', hair: '#7d552c', gender: 'female', headgear: 'female_circlet', beard: 'none', armor: false },
  { bg1: '#5c2626', bg2: '#1e0b0b', robe1: '#9e262b', robe2: '#501214', accent: '#f2c86a', skin: '#e8c4a6', hair: '#8d8780', gender: 'male', headgear: 'corno', beard: 'goatee', armor: false },
  { bg1: '#2e2b33', bg2: '#111014', robe1: '#38333d', robe2: '#1a171d', accent: '#e0bc70', skin: '#eed0b8', hair: '#9a948e', gender: 'male', headgear: 'academic_cap', beard: 'full', armor: false },
  { bg1: '#3f3d37', bg2: '#151412', robe1: '#4f5a63', robe2: '#24292e', accent: '#d9b56c', skin: '#e8c2a4', hair: '#4a3525', gender: 'male', headgear: 'kettle_helm', beard: 'mustache', armor: true },
  { bg1: '#47255c', bg2: '#170b21', robe1: '#68298c', robe2: '#331247', accent: '#f5ce74', skin: '#ebc9ae', hair: '#2e211a', gender: 'male', headgear: 'byzantine_crown', beard: 'full', armor: false },
  { bg1: '#34475e', bg2: '#111824', robe1: '#7d2a32', robe2: '#3f1217', accent: '#ecc36c', skin: '#f0d1b8', hair: '#7c552e', gender: 'male', headgear: 'rus_hat', beard: 'full', armor: true },
  { bg1: '#4a372a', bg2: '#19120d', robe1: '#5c4132', robe2: '#2b1d15', accent: '#deb566', skin: '#e9c6ab', hair: '#4a3322', gender: 'male', headgear: 'spangenhelm', beard: 'full', armor: true },
  { bg1: '#5e2a31', bg2: '#1f0d10', robe1: '#9c2c38', robe2: '#4d131a', accent: '#f2ca70', skin: '#f3d4bc', hair: '#2a1d17', gender: 'female', headgear: 'euro_crown', beard: 'none', armor: false },
  { bg1: '#234a3d', bg2: '#0b1b15', robe1: '#236e54', robe2: '#10382a', accent: '#f2cc78', skin: '#f6dac4', hair: '#a06f33', gender: 'female', headgear: 'female_circlet', beard: 'none', armor: false },
];

customs.forEach((cfg, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  fs.writeFileSync(path.join(customDir, `custom_${num}.svg`), renderPortraitSvg(cfg), 'utf8');
});

console.log(`SUCCESS: Generated 4 ruler portraits and ${customs.length} custom portraits.`);
