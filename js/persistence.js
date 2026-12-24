// Project persistence (localStorage autosave, validated JSON Save/Load) & SVG/PNG exporters

import {
  AUTOSAVE_KEY, ALLOWED_NODE_TYPES, ALLOWED_IMPL_MODES,
  MULTI_IN_TYPES, SEG7_PINS, LOOP_COLORS
} from './constants.js';
import {
  esc, normalizeBitVal, getNodeInCount, getNodeDims, getPinPos, computeOrthogonalPath
} from './utils.js';
import { patternCovers } from './qm.js';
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
    waveOrder: state.waveOrder,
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
  if (typeof raw.waveDelayMode === 'boolean') state.waveDelayMode = raw.waveDelayMode;
  if (raw.waveOrder === 'binary' || raw.waveOrder === 'gray') state.waveOrder = raw.waveOrder;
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
    const res = validateAndLoadProject(parsed, { pushHistory: false, applyTheme: true });
    return Boolean(res && res.ok);
  } catch (e) {
    return false;
  }
}

// =======================================================================
// 15C. LAB-REPORT EXPORTS (STANDALONE VECTOR SVG & 2x PNG)
// =======================================================================
export function getThemeTokens() {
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

export function resolveCssVarsInSvg(svgMarkup) {
  const tokens = getThemeTokens();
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

export function buildBoardExportSvg() {
  if (!state.nodes.length) return null;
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
    body += `<path d="${d}" fill="none" stroke="${isHigh ? 'var(--wire-1)' : 'var(--wire-0)'}" stroke-width="${isHigh ? 2.6 : 2.1}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  for (const [sid, cnt] of srcCounts.entries()) {
    if (cnt < 2) continue;
    const src = nodeMap.get(sid);
    if (!src) continue;
    const p1 = getPinPos(src, true, 0);
    const isHigh = ev.vals.get(sid) === 1;
    body += `<circle cx="${p1.x + 14}" cy="${p1.y}" r="3.2" fill="${isHigh ? 'var(--wire-1)' : 'var(--wire-0)'}"/>`;
  }

  for (const n of state.nodes) {
    const { w, h } = getNodeDims(n);
    const val = ev.vals.get(n.id) === 1;
    body += `<g transform="translate(${n.x},${n.y})">`;

    if (n.type === 'INPUT') {
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${val ? 'var(--wire-1)' : 'var(--gate-stroke)'}" stroke-width="2"/>`;
      body += `<text x="10" y="${h / 2 + 4.5}" font-family="monospace" font-size="13" font-weight="800" fill="var(--gate-text)">${esc(n.label)}</text>`;
      body += `<rect x="${w - 35}" y="9" width="26" height="24" rx="5" fill="${val ? 'var(--wire-1)' : 'var(--bg-elevated)'}" stroke="${val ? 'var(--wire-1)' : 'var(--border-strong)'}" stroke-width="1"/>`;
      body += `<text x="${w - 22}" y="${h / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12.5" font-weight="800" fill="${val ? '#ffffff' : 'var(--text-secondary)'}">${val ? '1' : '0'}</text>`;
    } else if (n.type === 'CONST') {
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${val ? 'var(--wire-1)' : 'var(--gate-stroke)'}" stroke-width="2"/>`;
      body += `<text x="8" y="${h / 2 + 3.5}" font-family="monospace" font-size="10" font-weight="800" fill="var(--text-muted)">${val ? 'VCC' : 'GND'}</text>`;
      body += `<rect x="${w - 33}" y="8" width="26" height="24" rx="5" fill="${val ? 'var(--wire-1)' : 'var(--bg-elevated)'}" stroke="${val ? 'var(--wire-1)' : 'var(--border-strong)'}" stroke-width="1"/>`;
      body += `<text x="${w - 20}" y="${h / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="12.5" font-weight="800" fill="${val ? '#ffffff' : 'var(--text-secondary)'}">${val ? '1' : '0'}</text>`;
    } else if (n.type === 'OUTPUT') {
      body += `<rect width="${w}" height="${h}" rx="8" fill="var(--gate-fill)" stroke="${val ? 'var(--wire-1)' : 'var(--gate-stroke)'}" stroke-width="2"/>`;
      body += `<circle cx="21" cy="${h / 2}" r="12" fill="${val ? '#f59e0b' : 'var(--bg-elevated)'}" stroke="${val ? '#d97706' : 'var(--border-strong)'}" stroke-width="2"/>`;
      body += `<text x="21" y="${h / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="800" fill="${val ? '#0f172a' : 'var(--text-muted)'}">${val ? '1' : '0'}</text>`;
      body += `<text x="${w - 10}" y="${h / 2 + 4.5}" text-anchor="end" font-family="monospace" font-size="13" font-weight="800" fill="var(--gate-text)">${esc(n.label)}</text>`;
    } else if (n.type === '7SEG') {
      const segs = ev.segVals.get(n.id) || [0, 0, 0, 0, 0, 0, 0];
      body += `<rect width="${w}" height="${h}" rx="10" fill="var(--gate-fill)" stroke="var(--gate-stroke)" stroke-width="2"/>`;
      const padPin = 18;
      const stepPin = (h - padPin * 2) / 6;
      for (let p = 0; p < 7; p++) {
        body += `<text x="9" y="${padPin + p * stepPin + 3.5}" font-family="monospace" font-size="10" font-weight="800" fill="${segs[p] ? 'var(--seg-on)' : 'var(--text-secondary)'}">${SEG7_PINS[p]}</text>`;
      }
      body += `<rect x="24" y="6" width="${w - 32}" height="${h - 12}" rx="7" fill="var(--seg-bg)" stroke="#334155" stroke-width="1.5"/>`;
      body += `<g transform="translate(36, 26)">${seg7Svg(segs)}</g>`;
      body += `<text x="${24 + (w - 32) / 2}" y="${h - 18}" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="700" fill="#94a3b8">7-SEG</text>`;
    } else {
      body += gateShapeSvg(n.type, w, h, getNodeInCount(n));
    }

    // Pins
    const nIn = getNodeInCount(n);
    for (let p = 0; p < nIn; p++) {
      const pos = getPinPos(n, false, p);
      const wObj = state.wires.find(ww => ww.to === n.id && ww.toPin === p);
      const pinHigh = wObj && ev.vals.get(wObj.from) === 1;
      body += `<circle cx="${pos.x - n.x}" cy="${pos.y - n.y}" r="5" fill="${pinHigh ? 'var(--wire-1)' : 'var(--pin-bg)'}" stroke="${pinHigh ? 'var(--wire-1)' : 'var(--pin-border)'}" stroke-width="2"/>`;
    }
    if (n.type !== 'OUTPUT' && n.type !== '7SEG') {
      const pos = getPinPos(n, true, 0);
      body += `<circle cx="${pos.x - n.x}" cy="${pos.y - n.y}" r="5" fill="${val ? 'var(--wire-1)' : 'var(--pin-bg)'}" stroke="${val ? 'var(--wire-1)' : 'var(--pin-border)'}" stroke-width="2"/>`;
    }

    body += `</g>`;
  }

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-canvas)"/>
  <g transform="translate(${pad - minX},${pad - minY})">${body}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg);
}

export function buildMinExportSvg() {
  const svgEl = document.getElementById('minPreviewSvg');
  if (!svgEl || !svgEl.innerHTML.trim()) return null;
  const w = Number(svgEl.getAttribute('width')) || 600;
  const h = Number(svgEl.getAttribute('height')) || 300;
  const pad = 24;
  const svgW = w + pad * 2;
  const svgH = h + pad * 2;
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-canvas)"/>
  <g transform="translate(${pad},${pad})">${svgEl.innerHTML}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg);
}

export function buildKmapExportSvg() {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) return null;
  const outObj = a.outputs[state.selectedOutIdx];
  if (!outObj) return null;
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
  const titleH = 44;
  const ox = pad + hdrW;
  const oy = pad + titleH + hdrH;
  const svgW = Math.max(360, pad * 2 + hdrW + gridW);
  const svgH = pad * 2 + titleH + hdrH + gridH;

  const rowLabel = nVars === 1 ? '' : a.varNames.slice(0, geom.rowVars.length).join('');
  const colLabel = a.varNames.slice(geom.rowVars.length).join('');
  const cornerLabel = rowLabel ? `${rowLabel} \\ ${colLabel}` : colLabel;

  const cellMinterms = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      cellMinterms.push(parseInt(geom.rowCodes[r] + geom.colCodes[c], 2));
    }
  }

  const cellDots = new Map();
  let loopsSvg = '';
  if (!qm.isConst) {
    qm.implicants.forEach((imp, idx) => {
      const col = LOOP_COLORS[idx % LOOP_COLORS.length];
      const matchedRows = new Set();
      const matchedCols = new Set();
      for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
          const m = cellMinterms[r * nCols + c];
          if (patternCovers(imp.pattern, m, nVars)) {
            matchedRows.add(r);
            matchedCols.add(c);
            if (!cellDots.has(m)) cellDots.set(m, []);
            cellDots.get(m).push(col.stroke);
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
          const top = oy + (openTop ? 0 : (r0 * geom.cellH + inset));
          const right = ox + (openRight ? gridW : ((c1 + 1) * geom.cellW - inset));
          const bottom = oy + (openBottom ? gridH : ((r1 + 1) * geom.cellH - inset));

          loopsSvg += `<rect x="${left}" y="${top}" width="${Math.max(6, right - left)}" height="${Math.max(6, bottom - top)}" rx="${(openTop || openBottom || openLeft || openRight) ? 0 : 8}" fill="${col.fill}" stroke="none"/>`;
          if (!openTop) loopsSvg += `<line x1="${left}" y1="${top}" x2="${right}" y2="${top}" stroke="${col.stroke}" stroke-width="2.2" stroke-linecap="round"${dashAttr}/>`;
          if (!openRight) loopsSvg += `<line x1="${right}" y1="${top}" x2="${right}" y2="${bottom}" stroke="${col.stroke}" stroke-width="2.2" stroke-linecap="round"${dashAttr}/>`;
          if (!openBottom) loopsSvg += `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="${col.stroke}" stroke-width="2.2" stroke-linecap="round"${dashAttr}/>`;
          if (!openLeft) loopsSvg += `<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="${col.stroke}" stroke-width="2.2" stroke-linecap="round"${dashAttr}/>`;
        }
      }
    });
  }

  let gridSvg = '';
  // Corner + headers
  gridSvg += `<rect x="${pad}" y="${pad + titleH}" width="${hdrW}" height="${hdrH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
  gridSvg += `<text x="${pad + hdrW / 2}" y="${pad + titleH + hdrH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="700" fill="var(--text-secondary)">${esc(cornerLabel)}</text>`;
  for (let c = 0; c < nCols; c++) {
    const x = ox + c * geom.cellW;
    gridSvg += `<rect x="${x}" y="${pad + titleH}" width="${geom.cellW}" height="${hdrH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
    gridSvg += `<text x="${x + geom.cellW / 2}" y="${pad + titleH + hdrH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="var(--text-secondary)">${geom.colCodes[c]}</text>`;
  }
  for (let r = 0; r < nRows; r++) {
    const y = oy + r * geom.cellH;
    gridSvg += `<rect x="${pad}" y="${y}" width="${hdrW}" height="${geom.cellH}" fill="var(--bg-elevated)" stroke="var(--border-color)" stroke-width="1"/>`;
    gridSvg += `<text x="${pad + hdrW / 2}" y="${y + geom.cellH / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="var(--text-secondary)">${geom.rowCodes[r] || '—'}</text>`;
  }
  // Cells
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const x = ox + c * geom.cellW;
      const y = oy + r * geom.cellH;
      const m = cellMinterms[r * nCols + c];
      const val = normalizeBitVal(outObj.values[m]);
      const vColor = val === 'X' ? 'var(--edit-color)' : (val === 1 ? 'var(--wire-1)' : 'var(--text-muted)');
      gridSvg += `<rect x="${x}" y="${y}" width="${geom.cellW}" height="${geom.cellH}" fill="var(--bg-card)" stroke="var(--border-color)" stroke-width="1"/>`;
      gridSvg += `<text x="${x + 5}" y="${y + 12}" font-family="monospace" font-size="9.5" font-weight="600" fill="var(--text-muted)">${m}</text>`;
      gridSvg += `<text x="${x + geom.cellW / 2}" y="${y + geom.cellH / 2 + 6}" text-anchor="middle" font-family="monospace" font-size="17" font-weight="800" fill="${vColor}">${val === 'X' ? 'X' : val}</text>`;
      const dots = cellDots.get(m) || [];
      dots.forEach((dColor, di) => {
        const cx = x + geom.cellW - 8 - (dots.length - 1 - di) * 9;
        gridSvg += `<circle cx="${cx}" cy="${y + geom.cellH - 8}" r="3.2" fill="${dColor}"/>`;
      });
    }
  }

  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-panel)"/>
  <text x="${pad}" y="${pad + 14}" font-family="sans-serif" font-size="11" font-weight="700" fill="var(--text-muted)">K-MAP (${mode.toUpperCase()}) — ${esc(outObj.label)}</text>
  <text x="${pad}" y="${pad + 33}" font-family="monospace" font-size="13" font-weight="800" fill="var(--text-primary)">${esc(outObj.label)} = ${esc(eqStr)}</text>
  ${gridSvg}
  ${loopsSvg}
</svg>`;
  return resolveCssVarsInSvg(rawSvg);
}

export function buildWaveExportSvg() {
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
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="var(--bg-code)"/>
  <g transform="translate(${pad},${pad})">${svgEl.innerHTML}</g>
</svg>`;
  return resolveCssVarsInSvg(rawSvg);
}
