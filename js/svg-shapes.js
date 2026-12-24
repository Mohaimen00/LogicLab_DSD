// Pure SVG gate symbols, 7-segment display renderer & K-Map geometry

export function gateShapeSvg(type, w, h, nIn = 2) {
  const s = 'var(--gate-stroke)';
  const f = 'var(--gate-fill)';
  const t = 'var(--gate-text)';
  const cy = h / 2;
  const top = 6;
  const bot = h - 6;
  const bh = bot - top;
  const ry = bh / 2;

  // Compute exact pin Y coordinates matching getPinPos()
  const pinYs = [];
  for (let i = 0; i < nIn; i++) {
    pinYs.push(nIn <= 1 ? cy : (h / (nIn + 1)) * (i + 1));
  }

  const straightStubs = (xEnd) => pinYs
    .map(py => `<line x1="0" y1="${py}" x2="${xEnd}" y2="${py}" stroke="${s}" stroke-width="1.8"/>`)
    .join('');
  const curvedStubs = (xBase, bulge = 10) => pinYs
    .map(py => {
      const u = Math.max(0, Math.min(1, (py - top) / bh));
      const xEnd = xBase + 2 * u * (1 - u) * bulge;
      return `<line x1="0" y1="${py}" x2="${xEnd.toFixed(1)}" y2="${py}" stroke="${s}" stroke-width="1.8"/>`;
    }).join('');

  switch (type) {
    case 'NOT':
      return `<svg width="${w}" height="${h}" viewBox="0 0 82 48" style="display:block;pointer-events:none;">
        <line x1="0" y1="24" x2="18" y2="24" stroke="${s}" stroke-width="2"/>
        <polygon points="18,8 56,24 18,40" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="61" cy="24" r="4.5" fill="${f}" stroke="${s}" stroke-width="2"/>
        <line x1="65.5" y1="24" x2="82" y2="24" stroke="${s}" stroke-width="2"/>
        <text x="24" y="27" font-size="9" font-weight="700" fill="${t}" font-family="monospace">NOT</text>
      </svg>`;
    case 'AND':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${straightStubs(18)}
        <path d="M18,${top} H44 A22,${ry} 0 0,1 44,${bot} H18 Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <line x1="66" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="27" y="${cy + 3.5}" font-size="10" font-weight="700" fill="${t}" font-family="monospace">AND</text>
      </svg>`;
    case 'NAND':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${straightStubs(16)}
        <path d="M16,${top} H42 A22,${ry} 0 0,1 42,${bot} H16 Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="69" cy="${cy}" r="4.5" fill="${f}" stroke="${s}" stroke-width="2"/>
        <line x1="73.5" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="22" y="${cy + 3.5}" font-size="9.5" font-weight="700" fill="${t}" font-family="monospace">NAND</text>
      </svg>`;
    case 'OR':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${curvedStubs(16, 10)}
        <path d="M16,${top} H38 C54,${top} 64,${top + bh * 0.22} 70,${cy} C64,${bot - bh * 0.22} 54,${bot} 38,${bot} H16 Q26,${cy} 16,${top} Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <line x1="70" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="34" y="${cy + 3.5}" font-size="10" font-weight="700" fill="${t}" font-family="monospace">OR</text>
      </svg>`;
    case 'NOR':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${curvedStubs(14, 10)}
        <path d="M14,${top} H36 C52,${top} 61,${top + bh * 0.22} 67,${cy} C61,${bot - bh * 0.22} 52,${bot} 36,${bot} H14 Q24,${cy} 14,${top} Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="72" cy="${cy}" r="4.5" fill="${f}" stroke="${s}" stroke-width="2"/>
        <line x1="76.5" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="29" y="${cy + 3.5}" font-size="9.5" font-weight="700" fill="${t}" font-family="monospace">NOR</text>
      </svg>`;
    case 'XOR':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${curvedStubs(11, 10)}
        <path d="M11,${top} Q21,${cy} 11,${bot}" fill="none" stroke="${s}" stroke-width="2" stroke-linecap="round"/>
        <path d="M18,${top} H40 C56,${top} 67,${top + bh * 0.22} 73,${cy} C67,${bot - bh * 0.22} 56,${bot} 40,${bot} H18 Q28,${cy} 18,${top} Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <line x1="73" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="35" y="${cy + 3.5}" font-size="10" font-weight="700" fill="${t}" font-family="monospace">XOR</text>
      </svg>`;
    case 'XNOR':
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;pointer-events:none;">
        ${curvedStubs(9, 10)}
        <path d="M9,${top} Q19,${cy} 9,${bot}" fill="none" stroke="${s}" stroke-width="2" stroke-linecap="round"/>
        <path d="M16,${top} H37 C53,${top} 63,${top + bh * 0.22} 69,${cy} C63,${bot - bh * 0.22} 53,${bot} 37,${bot} H16 Q26,${cy} 16,${top} Z" fill="${f}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="74" cy="${cy}" r="4.5" fill="${f}" stroke="${s}" stroke-width="2"/>
        <line x1="78.5" y1="${cy}" x2="${w}" y2="${cy}" stroke="${s}" stroke-width="2"/>
        <text x="29" y="${cy + 3.5}" font-size="9" font-weight="700" fill="${t}" font-family="monospace">XNOR</text>
      </svg>`;
    default:
      return '';
  }
}

export function seg7Svg(segs) {
  const on = 'var(--seg-on)';
  const off = 'var(--seg-off)';
  return `<svg width="64" height="106" viewBox="0 0 68 114" style="display:block;pointer-events:none;">
    <polygon points="14,8 54,8 48,15 20,15" fill="${segs[0] ? on : off}"/>
    <polygon points="56,11 56,52 49,47 49,17" fill="${segs[1] ? on : off}"/>
    <polygon points="56,58 56,99 49,93 49,63" fill="${segs[2] ? on : off}"/>
    <polygon points="14,102 54,102 48,95 20,95" fill="${segs[3] ? on : off}"/>
    <polygon points="12,58 12,99 19,93 19,63" fill="${segs[4] ? on : off}"/>
    <polygon points="12,11 12,52 19,47 19,17" fill="${segs[5] ? on : off}"/>
    <polygon points="15,55 21,50 47,50 53,55 47,60 21,60" fill="${segs[6] ? on : off}"/>
  </svg>`;
}

export function getKmapGeometry(nVars) {
  if (nVars === 1) return { rowVars: '', colVars: 'A', rowCodes: [''], colCodes: ['0', '1'], cellW: 92, cellH: 64 };
  if (nVars === 2) return { rowVars: 'A', colVars: 'B', rowCodes: ['0', '1'], colCodes: ['0', '1'], cellW: 86, cellH: 62 };
  if (nVars === 3) return { rowVars: 'AB', colVars: 'C', rowCodes: ['00', '01', '11', '10'], colCodes: ['0', '1'], cellW: 88, cellH: 54 };
  return { rowVars: 'AB', colVars: 'CD', rowCodes: ['00', '01', '11', '10'], colCodes: ['00', '01', '11', '10'], cellW: 64, cellH: 52 };
}


export function axisSpans(indices, len) {
  const sorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  if (sorted.length === len) return [[0, len - 1]];
  if (sorted.length === 1) return [[sorted[0], sorted[0]]];
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === len - 1 && len === 4) {
    return [[0, 0], [3, 3]]; // Wrap-around split
  }
  return [[sorted[0], sorted[sorted.length - 1]]];
}
