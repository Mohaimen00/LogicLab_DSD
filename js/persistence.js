// Project persistence (localStorage autosave, validated JSON Save/Load) & SVG/PNG exporters

import {
  AUTOSAVE_KEY, ALLOWED_NODE_TYPES, ALLOWED_IMPL_MODES,
  MULTI_IN_TYPES, SEG7_PINS, LOOP_COLORS
} from './constants.js';
import {
  esc, normalizeBitVal, getNodeInCount, getNodeDims, getPinPos, computeOrthogonalPath
} from './utils.js';
import { patternCovers, formatTerm } from './qm.js';
import { gateShapeSvg, seg7Svg, getKmapGeometry, axisSpans } from './svg-shapes.js';
import { state, hooks, showToast, pushUndo, evaluateCircuit } from './state.js';
import { stopWavePlayback, renderWaveformPanel } from './renderers.js';

let autosaveTimer = null;

export function serializeProject() {
  const curTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  const customSpec = state.customSpec ? {
    varNames: [...state.customSpec.varNames],
    outputs: state.customSpec.outputs.map(o => ({
      label: String(o.label || 'F'),
      values: o.values.map(normalizeBitVal),
      segIdx: Number.isInteger(o.segIdx) ? o.segIdx : -1,
      segGroupId: o.segGroupId !== undefined ? o.segGroupId : null
    }))
  } : null;

  return {
    format: 'logiclab-dsd',
    version: 1,
    savedAt: new Date().toISOString(),
    theme: curTheme,
    appMode: state.appMode === 'spec' ? 'spec' : 'circuit',
    implMode: state.implMode,
    minForm: state.minForm,
    kmapMode: state.kmapMode,
    waveDelayMode: state.waveDelayMode,
    defaultGateInputs: state.defaultGateInputs,
    nodes: state.nodes.map(n => ({ ...n })),
    wires: state.wires.map(w => ({ ...w })),
    customSpec
  };
}

export function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serializeProject()));
      }
    } catch (e) {
      // Ignore storage quota or sandbox restrictions gracefully
    }
  }, 250);
}

export function validateAndLoadProject(raw, opts = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid project file: expected a JSON object.' };
  }
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.wires)) {
    return { ok: false, error: 'Invalid project file: missing nodes or wires arrays.' };
  }
  if (raw.nodes.length > 250 || raw.wires.length > 600) {
    return { ok: false, error: 'Project exceeds safety limits (max 250 nodes, 600 wires).' };
  }

  const cleanNodes = [];
  const nodeById = new Map();
  let maxNodeId = 0;
  let inputCount = 0;

  for (const item of raw.nodes) {
    if (!item || typeof item !== 'object') continue;
    if (!ALLOWED_NODE_TYPES.has(item.type)) continue;
    const id = Number(item.id);
    const x = Number(item.x);
    const y = Number(item.y);
    if (!Number.isInteger(id) || id <= 0 || nodeById.has(id)) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (item.type === 'INPUT') {
      inputCount++;
      if (inputCount > 4) {
        return { ok: false, error: 'LogicLab DSD supports at most 4 inputs (A–D).' };
      }
    }
    const val = item.value ? 1 : 0;
    const safeLabel = String(item.label ?? (item.type === 'CONST' ? String(val) : item.type))
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 12) || (item.type === 'CONST' ? String(val) : item.type);
    const nd = { id, type: item.type, x: Math.round(x), y: Math.round(y), label: safeLabel, value: val };
    if (MULTI_IN_TYPES.has(item.type)) {
      nd.inCount = Math.max(2, Math.min(4, Number(item.inCount) || 2));
    }
    cleanNodes.push(nd);
    nodeById.set(id, nd);
    if (id > maxNodeId) maxNodeId = id;
  }

  // Helper for isolated cycle detection while accepting wires incrementally
  const wireCreatesCycle = (accepted, fromId, toId) => {
    if (fromId === toId) return true;
    const adj = new Map();
    for (const w of accepted) {
      if (!adj.has(w.from)) adj.set(w.from, []);
      adj.get(w.from).push(w.to);
    }
    const visited = new Set([toId]);
    const stack = [toId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === fromId) return true;
      for (const nxt of (adj.get(cur) || [])) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
    return false;
  };

  const cleanWires = [];
  const occupiedPins = new Set();
  let maxWireId = 0;
  let skippedWires = 0;

  for (const w of raw.wires) {
    if (!w || typeof w !== 'object') { skippedWires++; continue; }
    const from = Number(w.from);
    const to = Number(w.to);
    const toPin = Number(w.toPin);
    const src = nodeById.get(from);
    const dst = nodeById.get(to);
    if (!src || !dst) { skippedWires++; continue; }
    if (src.type === 'OUTPUT' || src.type === '7SEG') { skippedWires++; continue; }
    if (dst.type === 'INPUT' || dst.type === 'CONST') { skippedWires++; continue; }
    if (!Number.isInteger(toPin) || toPin < 0 || toPin >= getNodeInCount(dst)) { skippedWires++; continue; }
    const pinKey = `${to}:${toPin}`;
    if (occupiedPins.has(pinKey)) { skippedWires++; continue; }
    if (wireCreatesCycle(cleanWires, from, to)) { skippedWires++; continue; }

    let wid = Number(w.id);
    if (!Number.isInteger(wid) || wid <= 0) wid = ++maxWireId;
    else if (wid > maxWireId) maxWireId = wid;
    else wid = ++maxWireId;

    occupiedPins.add(pinKey);
    cleanWires.push({ id: wid, from, to, toPin });
  }

  // Validate optional customSpec
  let nextAppMode = raw.appMode === 'spec' ? 'spec' : 'circuit';
  let nextCustomSpec = null;
  if (nextAppMode === 'spec' && raw.customSpec && typeof raw.customSpec === 'object') {
    const cs = raw.customSpec;
    if (Array.isArray(cs.varNames) && cs.varNames.length >= 1 && cs.varNames.length <= 4 && Array.isArray(cs.outputs) && cs.outputs.length >= 1) {
      const expectedLen = 1 << cs.varNames.length;
      const validOuts = cs.outputs.filter(o => o && Array.isArray(o.values) && o.values.length === expectedLen);
      if (validOuts.length >= 1) {
        nextCustomSpec = {
          varNames: cs.varNames.map((v, i) => String(v || `IN${i}`).slice(0, 12)),
          outputs: validOuts.map((o, i) => ({
            label: String(o.label || `F${i}`).slice(0, 12),
            values: o.values.map(normalizeBitVal),
            segIdx: Number.isInteger(o.segIdx) ? o.segIdx : -1,
            segGroupId: o.segGroupId !== undefined ? o.segGroupId : null
          }))
        };
      }
    }
    if (!nextCustomSpec) nextAppMode = 'circuit';
  } else {
    nextAppMode = 'circuit';
  }

  if (opts.pushHistory) pushUndo();
  stopWavePlayback();

  state.nodes = cleanNodes;
  state.wires = cleanWires;
  state.nextId = maxNodeId + 1;
  state.nextWireId = maxWireId + 1;
  state.selectedNodes.clear();
  state.selectedWireId = null;
  state.wiring = null;
  state.waveCursor = 0;
  state.selectedOutIdx = 0;
  state.hotTermIdx = -1;
  state.appMode = nextAppMode;
  state.customSpec = nextCustomSpec;

  if (ALLOWED_IMPL_MODES.has(raw.implMode)) state.implMode = raw.implMode;
  if (raw.minForm === 'sop' || raw.minForm === 'pos') state.minForm = raw.minForm;
  if (raw.kmapMode === 'sop' || raw.kmapMode === 'pos') state.kmapMode = raw.kmapMode;
  state.waveDelayMode = (!opts.fromAutosave && typeof raw.waveDelayMode === 'boolean') ? raw.waveDelayMode : false;
  if (raw.defaultGateInputs === 2 || raw.defaultGateInputs === 3 || raw.defaultGateInputs === 4) {
    state.defaultGateInputs = raw.defaultGateInputs;
  }
  if (opts.applyTheme !== false && (raw.theme === 'light' || raw.theme === 'dark')) {
    document.documentElement.setAttribute('data-theme', raw.theme);
    const themeBtn = document.getElementById('btnTheme');
    if (themeBtn) themeBtn.textContent = raw.theme === 'light' ? '🌙 Dark' : '☀ Light';
  }

  const implSel = document.getElementById('implModeSelect');
  if (implSel) implSel.value = state.implMode;
  const kmSop = document.getElementById('btnKmapSop');
  const kmPos = document.getElementById('btnKmapPos');
  if (kmSop && kmPos) {
    kmSop.classList.toggle('active', state.kmapMode === 'sop');
    kmPos.classList.toggle('active', state.kmapMode === 'pos');
  }

  hooks.onCircuitChanged();
  requestAnimationFrame(hooks.fitDrawn);
  return { ok: true, skippedWires };
}

export function tryRestoreAutosave() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (!saved) return false;
    const parsed = JSON.parse(saved);
    const res = validateAndLoadProject(parsed, { pushHistory: false, applyTheme: true, fromAutosave: true });
    return Boolean(res && res.ok);
  } catch (e) {
    return false;
  }
}

// =======================================================================
// 15C. LAB-REPORT EXPORTS (STANDALONE VECTOR SVG & 2x PNG)
// =======================================================================
export const PRINT_COLOR_TOKENS = {
  '--bg-app': '#ffffff',
  '--bg-panel': '#ffffff',
  '--bg-elevated': '#f1f5f9',
  '--bg-card': '#ffffff',
  '--bg-canvas': '#ffffff',
  '--bg-code': '#ffffff',
  '--border-color': '#cbd5e1',
  '--border-strong': '#64748b',
  '--text-primary': '#0f172a',
  '--text-secondary': '#334155',
  '--text-muted': '#475569',
  '--accent': '#1d4ed8',
  '--accent-soft': 'rgba(29, 78, 216, 0.10)',
  '--wire-0': '#64748b',
  '--wire-1': '#047857',
  '--wire-1-bg': 'rgba(4, 120, 87, 0.12)',
  '--wire-sel': '#1d4ed8',
  '--gate-fill': '#ffffff',
  '--gate-stroke': '#0f172a',
  '--gate-text': '#0f172a',
  '--pin-bg': '#ffffff',
  '--pin-border': '#0f172a',
  '--seg-bg': '#0f172a',
  '--seg-on': '#ef4444',
  '--seg-off': '#334155',
  '--edit-color': '#b45309',
  '--edit-soft': 'rgba(180, 83, 9, 0.12)',
  '--danger': '#b91c1c',
  '--danger-soft': 'rgba(185, 28, 28, 0.12)'
};

export const PRINT_BW_TOKENS = {
  '--bg-app': '#ffffff',
  '--bg-panel': '#ffffff',
  '--bg-elevated': '#f1f5f9',
  '--bg-card': '#ffffff',
  '--bg-canvas': '#ffffff',
  '--bg-code': '#ffffff',
  '--border-color': '#334155',
  '--border-strong': '#000000',
  '--text-primary': '#000000',
  '--text-secondary': '#1f2937',
  '--text-muted': '#4b5563',
  '--accent': '#000000',
  '--accent-soft': 'rgba(0, 0, 0, 0.06)',
  '--wire-0': '#64748b',
  '--wire-1': '#000000',
  '--wire-1-bg': 'rgba(0, 0, 0, 0.09)',
  '--wire-sel': '#000000',
  '--gate-fill': '#ffffff',
  '--gate-stroke': '#000000',
  '--gate-text': '#000000',
  '--pin-bg': '#ffffff',
  '--pin-border': '#000000',
  '--seg-bg': '#ffffff',
  '--seg-on': '#000000',
  '--seg-off': '#e5e7eb',
  '--edit-color': '#000000',
  '--edit-soft': 'rgba(0, 0, 0, 0.12)',
  '--danger': '#000000',
  '--danger-soft': 'rgba(0, 0, 0, 0.16)'
};

const BW_LOOP_STYLES = [
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: 'none', shape: 'circle-solid' },
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: '7 4', shape: 'circle-open' },
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: '2 3', shape: 'square' },
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: '10 3 2 3', shape: 'triangle' },
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: '12 4', shape: 'diamond' },
  { stroke: '#000000', fill: 'rgba(0,0,0,0.035)', dash: '5 2 2 2', shape: 'cross' }
];

function renderBwMarkerSvg(shape, cx, cy, r = 3.4) {
  switch (shape) {
    case 'circle-open':
      return `<circle cx="${cx}" cy="${cy}" r="${(r - 0.3).toFixed(1)}" fill="#ffffff" stroke="#000000" stroke-width="1.5"/>`;
    case 'square': {
      const s = (r - 0.3) * 2;
      return `<rect x="${(cx - r + 0.3).toFixed(1)}" y="${(cy - r + 0.3).toFixed(1)}" width="${s.toFixed(1)}" height="${s.toFixed(1)}" fill="#000000"/>`;
    }
    case 'triangle':
      return `<polygon points="${cx},${(cy - r - 0.3).toFixed(1)} ${(cx + r + 0.2).toFixed(1)},${(cy + r - 0.2).toFixed(1)} ${(cx - r - 0.2).toFixed(1)},${(cy + r - 0.2).toFixed(1)}" fill="#000000"/>`;
    case 'diamond':
      return `<polygon points="${cx},${(cy - r - 0.4).toFixed(1)} ${(cx + r + 0.4).toFixed(1)},${cy} ${cx},${(cy + r + 0.4).toFixed(1)} ${(cx - r - 0.4).toFixed(1)},${cy}" fill="#000000"/>`;
    case 'cross':
      return `<line x1="${(cx - r).toFixed(1)}" y1="${(cy - r).toFixed(1)}" x2="${(cx + r).toFixed(1)}" y2="${(cy + r).toFixed(1)}" stroke="#000000" stroke-width="1.7" stroke-linecap="round"/><line x1="${(cx + r).toFixed(1)}" y1="${(cy - r).toFixed(1)}" x2="${(cx - r).toFixed(1)}" y2="${(cy + r).toFixed(1)}" stroke="#000000" stroke-width="1.7" stroke-linecap="round"/>`;
    case 'circle-solid':
    default:
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#000000"/>`;
  }
}

function sanitizeSvgForBw(svgMarkup) {
  return svgMarkup
    .replace(/#f59e0b/gi, '#000000')
    .replace(/#d97706/gi, '#000000')
    .replace(/#ef4444/gi, '#000000')
    .replace(/#dc2626/gi, '#000000')
    .replace(/#10b981/gi, '#000000')
    .replace(/#059669/gi, '#000000')
    .replace(/#047857/gi, '#000000')
    .replace(/#3b82f6/gi, '#000000')
    .replace(/#2563eb/gi, '#000000')
    .replace(/#7c3aed/gi, '#000000')
    .replace(/#0891b2/gi, '#000000')
    .replace(/fill="#0f172a"/gi, 'fill="#ffffff"');
}

export function getThemeTokens(themeMode = 'current') {
  if (themeMode === 'print-color') return { ...PRINT_COLOR_TOKENS };
  if (themeMode === 'print-bw') return { ...PRINT_BW_TOKENS };
  const cs = getComputedStyle(document.documentElement);
  const names = [
    '--bg-app', '--bg-panel', '--bg-elevated', '--bg-card', '--bg-canvas', '--bg-code',
    '--border-color', '--border-strong', '--text-primary', '--text-secondary', '--text-muted',
    '--accent', '--accent-soft', '--wire-0', '--wire-1', '--wire-1-bg', '--wire-sel',
    '--gate-fill', '--gate-stroke', '--gate-text', '--pin-bg', '--pin-border',
    '--seg-bg', '--seg-on', '--seg-off', '--edit-color', '--edit-soft', '--danger', '--danger-soft'
  ];
  const map = {};
  for (const name of names) {
    map[name] = (cs.getPropertyValue(name) || '').trim();
  }
  return map;
}

export function resolveCssVarsInSvg(svgMarkup, themeMode = 'current') {
  const tokens = getThemeTokens(themeMode);
  return svgMarkup.replace(/var\((--[a-zA-Z0-9_-]+)\)/g, (full, name) => tokens[name] || full);
}

export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSvgAsPng(svgString, filename, scale = 2) {
  const wMatch = svgString.match(/\bwidth="([\d.]+)"/);
  const hMatch = svgString.match(/\bheight="([\d.]+)"/);
  const width = Math.max(100, Math.round(wMatch ? Number(wMatch[1]) : 800));
  const height = Math.max(80, Math.round(hMatch ? Number(hMatch[1]) : 500));

  const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString);
  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (!blob) { showToast('PNG export failed.', 'err'); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`Exported ${filename}`, 'ok');
      }, 'image/png');
    } catch (e) {
      showToast('PNG export failed.', 'err');
    }
  };
  img.onerror = () => showToast('PNG export failed.', 'err');
  img.src = dataUrl;
}

export function buildBoardExportSvg(themeMode = 'current') {
  if (!state.nodes.length) return null;
  const isBw = themeMode === 'print-bw';
  const ev = evaluateCircuit();
  const nodeMap = new Map(state.nodes.map(n => [n.id, n]));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of state.nodes) {
    const d = getNodeDims(n);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + d.w);
    maxY = Math.max(maxY, n.y + d.h);
  }
  const pad = 36;
  const svgW = Math.max(180, Math.round(maxX - minX + pad * 2));
  const svgH = Math.max(120, Math.round(maxY - minY + pad * 2));

  const wiresSorted = [...state.wires].sort((a, b) => a.from - b.from || a.to - b.to || a.toPin - b.toPin);
  const srcTrunkOrder = new Map();
  const uniqueSrcs = Array.from(new Set(wiresSorted.map(w => w.from)));
  uniqueSrcs.forEach((sid, idx) => srcTrunkOrder.set(sid, ((idx % 7) - 3) * 8));
  const srcCounts = new Map();
  for (const w of state.wires) srcCounts.set(w.from, (srcCounts.get(w.from) || 0) + 1);

  let body = '';
  for (const w of wiresSorted) {
    const src = nodeMap.get(w.from);
    const dst = nodeMap.get(w.to);
    if (!src || !dst) continue;
    const p1 = getPinPos(src, true, 0);
    const p2 = getPinPos(dst, false, w.toPin);
    const lane = srcTrunkOrder.get(w.from) || 0;
    const d = computeOrthogonalPath(p1, p2, lane);
    const isHigh = ev.vals.get(src.id) === 1;
    const wStroke = isBw ? (isHigh ? '#000000' : '#64748b') : (isHigh ? 'var(--wire-1)' : 'var(--wire-0)');
    const wWidth = isBw ? (isHigh ? 2.8 : 1.6) : (isHigh ? 2.6 : 2.1);
    body += `<path d="${d}" fill="none" stroke="${wStroke}" stroke-width="${wWidth}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  for (const [sid, cnt] of srcCounts.entries()) {
    if (cnt < 2) continue;
    const src = nodeMap.get(sid);
    if (!src) continue;
    const p1 = getPinPos(src, true, 0);
    const isHigh = ev.vals.get(sid) === 1;
    const dFill = isBw ? (isHigh ? '#000000' : '#64748b') : (isHigh ? 'var(--wire-1)' : 'var(--wire-0)');
    body += `<circle cx="${p1.x + 14}" cy="${p1.y}" r="3.2" fill="${dFill}"/>`;
  }

  for (const n of state.nodes) {
    const { w, h } = getNodeDims(n);
    const val = ev.vals.get(n.id) === 1;
    body += `<g transform="translate(${n.x},${n.y})">`;

    if (n.type === 'INPUT') {
      const boxStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--gate-stroke)');
      const badgeFill = isBw ? (val ? '#000000' : '#ffffff') : (val ? 'var(--wire-1)' : 'var(--bg-elevated)');
      const badgeStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--border-strong)');
      const badgeTxt = isBw ? (val ? '#ffffff' : '#000000') : (val ? '#ffffff' : 'var(--text-secondary)');
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${boxStroke}" stroke-width="2"/>`;
      body += `<text x="10" y="${h / 2 + 4.5}" font-family="monospace" font-size="13" font-weight="800" fill="var(--gate-text)">${esc(n.label)}</text>`;
      body += `<rect x="${w - 35}" y="9" width="26" height="24" rx="5" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="1.2"/>`;
      body += `<text x="${w - 22}" y="${h / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12.5" font-weight="800" fill="${badgeTxt}">${val ? '1' : '0'}</text>`;
    } else if (n.type === 'CONST') {
      const boxStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--gate-stroke)');
      const badgeFill = isBw ? (val ? '#000000' : '#ffffff') : (val ? 'var(--wire-1)' : 'var(--bg-elevated)');
      const badgeStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--border-strong)');
      const badgeTxt = isBw ? (val ? '#ffffff' : '#000000') : (val ? '#ffffff' : 'var(--text-secondary)');
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${boxStroke}" stroke-width="2"/>`;
      body += `<text x="8" y="${h / 2 + 3.5}" font-family="monospace" font-size="10" font-weight="800" fill="var(--text-muted)">${val ? 'VCC' : 'GND'}</text>`;
      body += `<rect x="${w - 33}" y="8" width="26" height="24" rx="5" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="1.2"/>`;
      body += `<text x="${w - 20}" y="${h / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12.5" font-weight="800" fill="${badgeTxt}">${val ? '1' : '0'}</text>`;
    } else if (n.type === 'OUTPUT') {
      const boxStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--gate-stroke)');
      const ledFill = isBw ? (val ? '#000000' : '#ffffff') : (val ? '#f59e0b' : 'var(--bg-elevated)');
      const ledStroke = isBw ? '#000000' : (val ? '#d97706' : 'var(--border-strong)');
      const ledTxt = isBw ? (val ? '#ffffff' : '#000000') : (val ? '#0f172a' : 'var(--text-muted)');
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${boxStroke}" stroke-width="2"/>`;
      body += `<circle cx="21" cy="${h / 2}" r="12" fill="${ledFill}" stroke="${ledStroke}" stroke-width="2"/>`;
      body += `<text x="21" y="${h / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="800" fill="${ledTxt}">${val ? '1' : '0'}</text>`;
      body += `<text x="${w - 10}" y="${h / 2 + 4.5}" text-anchor="end" font-family="monospace" font-size="13" font-weight="800" fill="var(--gate-text)">${esc(n.label)}</text>`;
    } else if (n.type === '7SEG') {
      const segs = ev.segVals.get(n.id) || [0, 0, 0, 0, 0, 0, 0];
      body += `<rect width="${w}" height="${h}" rx="10" fill="var(--gate-fill)" stroke="var(--gate-stroke)" stroke-width="2"/>`;
      const padPin = 18;
      const stepPin = (h - padPin * 2) / 6;
      for (let p = 0; p < 7; p++) {
        body += `<text x="9" y="${padPin + p * stepPin + 3.5}" font-family="monospace" font-size="10" font-weight="800" fill="${segs[p] ? 'var(--seg-on)' : 'var(--text-secondary)'}">${SEG7_PINS[p]}</text>`;
      }
      body += `<rect x="24" y="6" width="${w - 32}" height="${h - 12}" rx="7" fill="var(--seg-bg)" stroke="${isBw ? '#000000' : '#334155'}" stroke-width="1.5"/>`;
      body += `<g transform="translate(36, 26)">${seg7Svg(segs)}</g>`;
      body += `<text x="${24 + (w - 32) / 2}" y="${h - 18}" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="700" fill="${isBw ? '#000000' : '#94a3b8'}">7-SEG</text>`;
    } else {
      body += gateShapeSvg(n.type, w, h, getNodeInCount(n));
    }

    // Pins
    const nIn = getNodeInCount(n);
    for (let p = 0; p < nIn; p++) {
      const pos = getPinPos(n, false, p);
      const wObj = state.wires.find(ww => ww.to === n.id && ww.toPin === p);
      const pinHigh = wObj && ev.vals.get(wObj.from) === 1;
      const pFill = isBw ? (pinHigh ? '#000000' : '#ffffff') : (pinHigh ? 'var(--wire-1)' : 'var(--pin-bg)');
      const pStroke = isBw ? '#000000' : (pinHigh ? 'var(--wire-1)' : 'var(--pin-border)');
      body += `<circle cx="${pos.x - n.x}" cy="${pos.y - n.y}" r="5" fill="${pFill}" stroke="${pStroke}" stroke-width="2"/>`;
    }
    if (n.type !== 'OUTPUT' && n.type !== '7SEG') {
      const pos = getPinPos(n, true, 0);
      const pFill = isBw ? (val ? '#000000' : '#ffffff') : (val ? 'var(--wire-1)' : 'var(--pin-bg)');
      const pStroke = isBw ? '#000000' : (val ? 'var(--wire-1)' : 'var(--pin-border)');
      body += `<circle cx="${pos.x - n.x}" cy="${pos.y - n.y}" r="5" fill="${pFill}" stroke="${pStroke}" stroke-width="2"/>`;
    }

    body += `</g>`;
  }

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-canvas)"/>
  <g transform="translate(${pad - minX},${pad - minY})">${body}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg, themeMode);
}

export function buildMinExportSvg(themeMode = 'current') {
  const svgEl = document.getElementById('minPreviewSvg');
  if (!svgEl || !svgEl.innerHTML.trim()) return null;
  const w = Number(svgEl.getAttribute('width')) || 600;
  const h = Number(svgEl.getAttribute('height')) || 300;
  const pad = 24;
  const svgW = w + pad * 2;
  const svgH = h + pad * 2;
  const inner = themeMode === 'print-bw' ? sanitizeSvgForBw(svgEl.innerHTML) : svgEl.innerHTML;
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-canvas)"/>
  <g transform="translate(${pad},${pad})">${inner}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg, themeMode);
}

function buildRoundedOpenRectPath(left, top, right, bottom, radius, openTop, openRight, openBottom, openLeft) {
  const w = Math.max(6, right - left);
  const h = Math.max(6, bottom - top);
  const maxR = Math.min(radius, w / 2 - 0.5, h / 2 - 0.5);
  const rTL = (openTop || openLeft) ? 0 : maxR;
  const rTR = (openTop || openRight) ? 0 : maxR;
  const rBR = (openBottom || openRight) ? 0 : maxR;
  const rBL = (openBottom || openLeft) ? 0 : maxR;

  let fillD = `M ${left + rTL} ${top} L ${right - rTR} ${top}`;
  if (rTR > 0) fillD += ` Q ${right} ${top} ${right} ${top + rTR}`;
  fillD += ` L ${right} ${bottom - rBR}`;
  if (rBR > 0) fillD += ` Q ${right} ${bottom} ${right - rBR} ${bottom}`;
  fillD += ` L ${left + rBL} ${bottom}`;
  if (rBL > 0) fillD += ` Q ${left} ${bottom} ${left} ${bottom - rBL}`;
  fillD += ` L ${left} ${top + rTL}`;
  if (rTL > 0) fillD += ` Q ${left} ${top} ${left + rTL} ${top}`;
  fillD += ' Z';

  const segs = [];
  if (!openTop) segs.push(`M ${left + rTL} ${top} L ${right - rTR} ${top}`);
  if (rTR > 0) segs.push(`M ${right - rTR} ${top} Q ${right} ${top} ${right} ${top + rTR}`);
  if (!openRight) segs.push(`M ${right} ${top + rTR} L ${right} ${bottom - rBR}`);
  if (rBR > 0) segs.push(`M ${right} ${bottom - rBR} Q ${right} ${bottom} ${right - rBR} ${bottom}`);
  if (!openBottom) segs.push(`M ${right - rBR} ${bottom} L ${left + rBL} ${bottom}`);
  if (rBL > 0) segs.push(`M ${left + rBL} ${bottom} Q ${left} ${bottom} ${left} ${bottom - rBL}`);
  if (!openLeft) segs.push(`M ${left} ${bottom - rBL} L ${left} ${top + rTL}`);
  if (rTL > 0) segs.push(`M ${left} ${top + rTL} Q ${left} ${top} ${left + rTL} ${top}`);

  return { fillD, strokeD: segs.join(' ') };
}

export function buildKmapExportSvg(themeMode = 'current') {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) return null;
  const outObj = a.outputs[state.selectedOutIdx];
  if (!outObj) return null;
  const isBw = themeMode === 'print-bw';
  const palette = isBw ? BW_LOOP_STYLES : LOOP_COLORS;
  const mode = state.kmapMode;
  const qm = mode === 'sop' ? outObj.qmSop : outObj.qmPos;
  const eqStr = mode === 'sop' ? outObj.sopEq : outObj.posEq;
  const nVars = a.varNames.length;
  const geom = getKmapGeometry(nVars);

  const nRows = geom.rowCodes.length;
  const nCols = geom.colCodes.length;
  const hdrW = 64;
  const hdrH = 34;
  const gridW = nCols * geom.cellW;
  const gridH = nRows * geom.cellH;
  const pad = 24;
  const contentMinW = Math.max(400, hdrW + gridW);

  // Build wrapped equation chips matching the live K-Map UI (with B&W geometric markers in print-bw)
  const eqStartY = pad + 26;
  const labelPrefix = `${outObj.label} =`;
  const prefixW = Math.max(32, labelPrefix.length * 7.8 + 10);
  let chipX = pad + prefixW;
  let chipY = eqStartY;
  const chipH = 22;
  const rowGap = 6;
  const opStr = mode === 'sop' ? '+' : '·';
  let eqChipsSvg = `<text x="${pad}" y="${chipY + 15}" font-family="monospace" font-size="12.5" font-weight="800" fill="var(--text-primary)">${esc(labelPrefix)}</text>`;

  if (qm.isConst) {
    const txt = `${eqStr} (constant)`;
    const cw = Math.max(76, txt.length * 7.4 + 20);
    const cFill = isBw ? '#ffffff' : 'var(--accent-soft)';
    const cStroke = isBw ? '#000000' : 'var(--accent)';
    const cText = isBw ? '#000000' : 'var(--accent)';
    eqChipsSvg += `<rect x="${chipX}" y="${chipY}" width="${cw}" height="${chipH}" rx="6" fill="${cFill}" stroke="${cStroke}" stroke-width="1.4"/>`;
    eqChipsSvg += `<text x="${chipX + 10}" y="${chipY + 15}" font-family="monospace" font-size="11.5" font-weight="700" fill="${cText}">${esc(txt)}</text>`;
    chipY += chipH;
  } else {
    qm.implicants.forEach((imp, idx) => {
      const col = palette[idx % palette.length];
      const txt = formatTerm(imp.pattern, a.varNames, mode);
      const cw = Math.max(isBw ? 44 : 42, txt.length * 7.6 + (isBw ? 28 : 26));
      const opW = idx < qm.implicants.length - 1 ? 18 : 0;
      if (chipX > pad + prefixW && chipX + cw + opW > pad + contentMinW) {
        chipX = pad + prefixW;
        chipY += chipH + rowGap;
      }
      const dashAttr = col.dash !== 'none' ? ` stroke-dasharray="${col.dash}"` : '';
      const chipFill = isBw ? '#ffffff' : col.fill;
      const chipStrokeW = isBw ? '1.5' : '1.6';
      eqChipsSvg += `<rect x="${chipX}" y="${chipY}" width="${cw}" height="${chipH}" rx="6" fill="${chipFill}" stroke="${col.stroke}" stroke-width="${chipStrokeW}"${dashAttr}/>`;
      if (isBw) {
        eqChipsSvg += renderBwMarkerSvg(col.shape, chipX + 10, chipY + chipH / 2, 3.4);
      } else {
        eqChipsSvg += `<circle cx="${chipX + 10}" cy="${chipY + chipH / 2}" r="3.6" fill="${col.stroke}"/>`;
      }
      eqChipsSvg += `<text x="${chipX + (isBw ? 20 : 19)}" y="${chipY + 15}" font-family="monospace" font-size="11.5" font-weight="700" fill="${isBw ? '#000000' : 'var(--text-primary)'}">${esc(txt)}</text>`;
      chipX += cw + 5;
      if (opW > 0) {
        eqChipsSvg += `<text x="${chipX + 4}" y="${chipY + 15}" font-family="monospace" font-size="12" font-weight="800" fill="${isBw ? '#000000' : 'var(--text-muted)'}">${opStr}</text>`;
        chipX += 14;
      }
    });
    chipY += chipH;
  }

  const titleH = (chipY - pad) + 14;
  const gridLeft = pad + Math.round((contentMinW - (hdrW + gridW)) / 2);
  const ox = gridLeft + hdrW;
  const oy = pad + titleH;
  const svgW = pad * 2 + contentMinW;
  const svgH = oy + hdrH + gridH + pad;
  const cellTopY = oy + hdrH;

  const rowLabel = nVars === 1 ? '' : a.varNames.slice(0, geom.rowVars.length).join('');
  const colLabel = a.varNames.slice(geom.rowVars.length).join('');
  const cornerLabel = rowLabel ? `${rowLabel} \\ ${colLabel}` : colLabel;

  const cellMinterms = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      cellMinterms.push(parseInt(geom.rowCodes[r] + geom.colCodes[c], 2));
    }
  }

  const cellMarkers = new Map();
  let loopsSvg = '';
  if (!qm.isConst) {
    qm.implicants.forEach((imp, idx) => {
      const col = palette[idx % palette.length];
      const matchedRows = new Set();
      const matchedCols = new Set();
      for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
          const m = cellMinterms[r * nCols + c];
          if (patternCovers(imp.pattern, m, nVars)) {
            matchedRows.add(r);
            matchedCols.add(c);
            if (!cellMarkers.has(m)) cellMarkers.set(m, []);
            cellMarkers.get(m).push({ stroke: col.stroke, shape: col.shape });
          }
        }
      }
      const rSpans = axisSpans(matchedRows, nRows);
      const cSpans = axisSpans(matchedCols, nCols);
      const inset = 4 + (idx % 3) * 4;
      const wrapV = rSpans.length === 2;
      const wrapH = cSpans.length === 2;
      const dashAttr = col.dash !== 'none' ? ` stroke-dasharray="${col.dash}"` : '';

      for (const [r0, r1] of rSpans) {
        for (const [c0, c1] of cSpans) {
          const openTop = wrapV && r0 === 0;
          const openBottom = wrapV && r1 === nRows - 1;
          const openLeft = wrapH && c0 === 0;
          const openRight = wrapH && c1 === nCols - 1;

          const left = ox + (openLeft ? 0 : (c0 * geom.cellW + inset));
          const top = cellTopY + (openTop ? 0 : (r0 * geom.cellH + inset));
          const right = ox + (openRight ? gridW : ((c1 + 1) * geom.cellW - inset));
          const bottom = cellTopY + (openBottom ? gridH : ((r1 + 1) * geom.cellH - inset));

          const { fillD, strokeD } = buildRoundedOpenRectPath(left, top, right, bottom, 8, openTop, openRight, openBottom, openLeft);
          loopsSvg += `<path d="${fillD}" fill="${col.fill}" stroke="none"/>`;
          if (strokeD) {
            loopsSvg += `<path d="${strokeD}" fill="none" stroke="${col.stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;
          }
        }
      }
    });
  }

  let gridSvg = '';
  // Corner + headers
  gridSvg += `<rect x="${gridLeft}" y="${oy}" width="${hdrW}" height="${hdrH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
  gridSvg += `<text x="${gridLeft + hdrW / 2}" y="${oy + hdrH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="var(--text-secondary)">${esc(cornerLabel)}</text>`;
  for (let c = 0; c < nCols; c++) {
    const x = ox + c * geom.cellW;
    gridSvg += `<rect x="${x}" y="${oy}" width="${geom.cellW}" height="${hdrH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
    gridSvg += `<text x="${x + geom.cellW / 2}" y="${oy + hdrH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="var(--text-secondary)">${geom.colCodes[c]}</text>`;
  }
  for (let r = 0; r < nRows; r++) {
    const y = cellTopY + r * geom.cellH;
    gridSvg += `<rect x="${gridLeft}" y="${y}" width="${hdrW}" height="${geom.cellH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
    gridSvg += `<text x="${gridLeft + hdrW / 2}" y="${y + geom.cellH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="var(--text-secondary)">${geom.rowCodes[r] || '—'}</text>`;
  }
  // Cells
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const x = ox + c * geom.cellW;
      const y = cellTopY + r * geom.cellH;
      const m = cellMinterms[r * nCols + c];
      const val = normalizeBitVal(outObj.values[m]);
      const cellFill = isBw && val === 'X' ? '#f1f5f9' : 'var(--bg-card)';
      const vColor = isBw
        ? (val === 1 ? '#000000' : (val === 'X' ? '#000000' : '#6b7280'))
        : (val === 'X' ? 'var(--edit-color)' : (val === 1 ? 'var(--wire-1)' : 'var(--text-muted)'));
      const vWeight = isBw ? (val === 1 ? '900' : (val === 'X' ? '800' : '600')) : '800';
      const vStyle = isBw && val === 'X' ? ' font-style="italic"' : '';
      gridSvg += `<rect x="${x}" y="${y}" width="${geom.cellW}" height="${geom.cellH}" fill="${cellFill}" stroke="var(--border-color)" stroke-width="1"/>`;
      gridSvg += `<text x="${x + 5}" y="${y + 12}" font-family="monospace" font-size="9.5" font-weight="600" fill="var(--text-muted)">${m}</text>`;
      gridSvg += `<text x="${x + geom.cellW / 2}" y="${y + geom.cellH / 2 + 6}" text-anchor="middle" font-family="monospace" font-size="17" font-weight="${vWeight}"${vStyle} fill="${vColor}">${val === 'X' ? 'X' : val}</text>`;
      const markers = cellMarkers.get(m) || [];
      markers.forEach((mk, di) => {
        const step = isBw ? 10 : 9;
        const cx = x + geom.cellW - 8 - (markers.length - 1 - di) * step;
        if (isBw) {
          gridSvg += renderBwMarkerSvg(mk.shape, cx, y + geom.cellH - 8, 2.9);
        } else {
          gridSvg += `<circle cx="${cx}" cy="${y + geom.cellH - 8}" r="3.2" fill="${mk.stroke}"/>`;
        }
      });
    }
  }

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-panel)"/>
  <text x="${pad}" y="${pad + 14}" font-family="sans-serif" font-size="11" font-weight="700" fill="var(--text-muted)">MINIMIZED ${mode.toUpperCase()} — ${esc(outObj.label)}</text>
  ${eqChipsSvg}
  ${gridSvg}
  ${loopsSvg}
</svg>`;
  return resolveCssVarsInSvg(rawSvg, themeMode);
}

export function buildTruthTableExportSvg(themeMode = 'current') {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) return null;
  const isBw = themeMode === 'print-bw';
  const nVars = a.varNames.length;
  const totalRows = 1 << nVars;

  const idxW = 38;
  const inColW = 48;
  const outColWs = a.outputs.map(o => Math.max(54, o.label.length * 8.2 + 20));
  const tableW = idxW + nVars * inColW + outColWs.reduce((s, w) => s + w, 0);
  const pad = 24;
  const titleH = 28;
  const hdrH = 32;
  const rowH = 28;
  const tableH = hdrH + totalRows * rowH;
  const svgW = Math.max(320, tableW + pad * 2);
  const svgH = pad + titleH + tableH + pad;
  const ox = Math.round((svgW - tableW) / 2);
  const oy = pad + titleH;

  const dcCount = a.outputs.reduce((sum, o) => sum + (o.dontCares ? o.dontCares.length : 0), 0);
  const titleText = `TRUTH TABLE — ${a.varNames.join(', ')} → ${a.outputs.map(o => o.label).join(', ')}${dcCount > 0 ? `  (${dcCount} don't-care X)` : ''}`;

  const colXs = [];
  let cx = ox;
  colXs.push({ x: cx, w: idxW, kind: 'idx', label: '#' }); cx += idxW;
  a.varNames.forEach((v, i) => {
    colXs.push({ x: cx, w: inColW, kind: 'in', isLastIn: i === nVars - 1, label: v });
    cx += inColW;
  });
  a.outputs.forEach((o, i) => {
    colXs.push({ x: cx, w: outColWs[i], kind: 'out', outIdx: i, label: o.label });
    cx += outColWs[i];
  });

  const gridLine = isBw ? '#334155' : 'var(--border-color)';
  const strongLine = isBw ? '#000000' : 'var(--border-strong)';
  let body = '';

  // Header row background & labels
  body += `<rect x="${ox}" y="${oy}" width="${tableW}" height="${hdrH}" fill="var(--bg-elevated)" stroke="${strongLine}" stroke-width="1.4"/>`;
  for (const col of colXs) {
    const lblColor = col.kind === 'out'
      ? (isBw ? '#000000' : 'var(--accent)')
      : (col.kind === 'idx' ? 'var(--text-muted)' : 'var(--text-primary)');
    body += `<text x="${col.x + col.w / 2}" y="${oy + hdrH / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="${lblColor}">${esc(col.label)}</text>`;
    const divW = (col.kind === 'idx' || col.isLastIn) ? '2' : '1';
    const divCol = (col.kind === 'idx' || col.isLastIn) ? strongLine : gridLine;
    body += `<line x1="${col.x + col.w}" y1="${oy}" x2="${col.x + col.w}" y2="${oy + tableH}" stroke="${divCol}" stroke-width="${divW}"/>`;
  }

  // Data rows
  for (let r = 0; r < totalRows; r++) {
    const ry = oy + hdrH + r * rowH;
    const altBg = r % 2 === 1
      ? (isBw ? '#f8fafc' : 'rgba(148, 163, 184, 0.08)')
      : 'var(--bg-card)';
    body += `<rect x="${ox}" y="${ry}" width="${tableW}" height="${rowH}" fill="${altBg}"/>`;

    for (const col of colXs) {
      if (col.kind === 'idx') {
        body += `<text x="${col.x + col.w / 2}" y="${ry + rowH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11" font-weight="600" fill="var(--text-muted)">${r}</text>`;
      } else if (col.kind === 'in') {
        const vIdx = Math.round((col.x - ox - idxW) / inColW);
        const bit = (r >> (nVars - 1 - vIdx)) & 1;
        body += `<text x="${col.x + col.w / 2}" y="${ry + rowH / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="${bit ? '800' : '500'}" fill="${bit ? 'var(--text-primary)' : 'var(--text-secondary)'}">${bit}</text>`;
      } else {
        const outObj = a.outputs[col.outIdx];
        const val = normalizeBitVal(outObj.values[r]);
        const cellFill = isBw
          ? (val === 'X' ? '#f1f5f9' : 'none')
          : (val === 'X' ? 'var(--edit-soft)' : (val === 1 ? 'var(--wire-1-bg)' : 'none'));
        if (cellFill !== 'none') {
          body += `<rect x="${col.x + 0.5}" y="${ry + 0.5}" width="${col.w - 1}" height="${rowH - 1}" fill="${cellFill}"/>`;
        }
        const vCol = isBw
          ? (val === 1 ? '#000000' : (val === 'X' ? '#000000' : '#6b7280'))
          : (val === 'X' ? 'var(--edit-color)' : (val === 1 ? 'var(--wire-1)' : 'var(--text-muted)'));
        const vWeight = isBw ? (val === 1 ? '900' : (val === 'X' ? '800' : '600')) : '800';
        const vStyle = isBw && val === 'X' ? ' font-style="italic"' : '';
        body += `<text x="${col.x + col.w / 2}" y="${ry + rowH / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12.5" font-weight="${vWeight}"${vStyle} fill="${vCol}">${val === 'X' ? 'X' : val}</text>`;
      }
    }
    body += `<line x1="${ox}" y1="${ry + rowH}" x2="${ox + tableW}" y2="${ry + rowH}" stroke="${r === totalRows - 1 ? strongLine : gridLine}" stroke-width="${r === totalRows - 1 ? '1.4' : '1'}"/>`;
  }

  // Re-stroke vertical dividers cleanly on top of output cell fills
  for (const col of colXs) {
    if (col.kind === 'idx' || col.isLastIn) {
      body += `<line x1="${col.x + col.w}" y1="${oy}" x2="${col.x + col.w}" y2="${oy + tableH}" stroke="${strongLine}" stroke-width="2"/>`;
    } else if (col.x + col.w < ox + tableW) {
      body += `<line x1="${col.x + col.w}" y1="${oy}" x2="${col.x + col.w}" y2="${oy + tableH}" stroke="${gridLine}" stroke-width="1"/>`;
    }
  }
  // Outer table frame
  body += `<rect x="${ox}" y="${oy}" width="${tableW}" height="${tableH}" fill="none" stroke="${strongLine}" stroke-width="1.6"/>`;
  body += `<line x1="${ox}" y1="${oy + hdrH}" x2="${ox + tableW}" y2="${oy + hdrH}" stroke="${strongLine}" stroke-width="2"/>`;

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-panel)"/>
  <text x="${ox}" y="${pad + 14}" font-family="sans-serif" font-size="11" font-weight="700" fill="var(--text-muted)">${esc(titleText)}</text>
  ${body}
</svg>`;
  return resolveCssVarsInSvg(rawSvg, themeMode);
}

export function buildWaveExportSvg(themeMode = 'current') {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) return null;
  renderWaveformPanel();
  const svgEl = document.querySelector('#waveCanvasHost svg');
  if (!svgEl) return null;
  const w = Number(svgEl.getAttribute('width')) || 600;
  const h = Number(svgEl.getAttribute('height')) || 220;
  const pad = 16;
  const svgW = w + pad * 2;
  const svgH = h + pad * 2;
  const inner = themeMode === 'print-bw' ? sanitizeSvgForBw(svgEl.innerHTML) : svgEl.innerHTML;
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-code)"/>
  <g transform="translate(${pad},${pad})">${inner}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg, themeMode);
}
