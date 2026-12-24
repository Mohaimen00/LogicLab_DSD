// DOM & SVG panel renderers (Circuit Board, Truth Table, K-Map, Minimized, Waveform, VHDL)

import { SEG7_PINS, LOOP_COLORS } from './constants.js';
import {
  esc, isDontCare, normalizeBitVal, cycleBitVal, snap,
  getNodeInCount, getNodeDims, getPinPos, evalGateLogic,
  computeOrthogonalPath
} from './utils.js';
import { patternCovers, formatTerm } from './qm.js';
import { exprKey, buildMinimizedForest, formatTreeEquation } from './optimizer.js';
import { generateVhdlDesign, generateVhdlTestbench, highlightVhdl } from './vhdl.js';
import { gateShapeSvg, seg7Svg, getKmapGeometry, axisSpans } from './svg-shapes.js';
import {
  state, hooks, showToast, pushUndo, updateUndoButtons,
  addWire, evaluateCircuit, updateGatePinCountUI
} from './state.js';

export function applyCamera(worldEl, cam) {
  worldEl.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`;
}

export function renderBoardWires(ev = null) {
  const evalRes = ev || evaluateCircuit();
  const wiresSvg = document.getElementById('drawnWiresSvg');
  const nodeMap = new Map(state.nodes.map(n => [n.id, n]));

  // Group fan-out lanes per source node to prevent overlapping vertical trunks
  const srcTrunkOrder = new Map();
  const wiresSorted = [...state.wires].sort((a, b) => a.from - b.from || a.to - b.to || a.toPin - b.toPin);
  let wiresHtml = '';

  // Assign distinct channel offset per unique source ID so parallel verticals separate neatly
  const uniqueSrcs = Array.from(new Set(wiresSorted.map(w => w.from)));
  uniqueSrcs.forEach((sid, idx) => {
    srcTrunkOrder.set(sid, ((idx % 7) - 3) * 8);
  });

  // Detect solder dots where a source drives 2+ wires
  const srcCounts = new Map();
  for (const w of state.wires) srcCounts.set(w.from, (srcCounts.get(w.from) || 0) + 1);

  for (const w of wiresSorted) {
    const src = nodeMap.get(w.from);
    const dst = nodeMap.get(w.to);
    if (!src || !dst) continue;
    const p1 = getPinPos(src, true, 0);
    const p2 = getPinPos(dst, false, w.toPin);
    const lane = srcTrunkOrder.get(w.from) || 0;
    const d = computeOrthogonalPath(p1, p2, lane);
    const isHigh = evalRes.vals.get(src.id) === 1;
    const isSel = state.selectedWireId === w.id;
    const stroke = isSel ? 'var(--wire-sel)' : (isHigh ? 'var(--wire-1)' : 'var(--wire-0)');
    const width = isSel ? 3.4 : (isHigh ? 2.6 : 2.1);

    wiresHtml += `<path class="wire-hit" data-wire-id="${w.id}" d="${d}"/>`;
    wiresHtml += `<path class="wire-vis" d="${d}" stroke="${stroke}" stroke-width="${width}"/>`;
  }

  // Render junction dots on fan-out output pins
  for (const [sid, cnt] of srcCounts.entries()) {
    if (cnt < 2) continue;
    const src = nodeMap.get(sid);
    if (!src) continue;
    const p1 = getPinPos(src, true, 0);
    const isHigh = evalRes.vals.get(sid) === 1;
    wiresHtml += `<circle cx="${p1.x + 14}" cy="${p1.y}" r="3.2" fill="${isHigh ? 'var(--wire-1)' : 'var(--wire-0)'}"/>`;
  }

  wiresHtml += `<g id="alignGuides"></g>`;
  wiresHtml += `<path id="tempWirePath" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-dasharray="5 4" style="pointer-events:none;"/>`;
  wiresSvg.innerHTML = wiresHtml;

  // Wire selection & Ctrl+Right Click instant delete
  wiresSvg.querySelectorAll('.wire-hit').forEach(path => {
    path.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      state.selectedNodes.clear();
      state.selectedWireId = Number(path.dataset.wireId);
      state.wiring = null;
      renderCircuitBoard();
    });
    path.addEventListener('contextmenu', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const wid = Number(path.dataset.wireId);
        pushUndo();
        state.wires = state.wires.filter(w => w.id !== wid);
        if (state.selectedWireId === wid) state.selectedWireId = null;
        state.appMode = 'circuit';
        state.customSpec = null;
        hooks.onCircuitChanged();
      }
    });
  });
}

export function renderCircuitBoard() {
  const ev = evaluateCircuit();
  const nodesLayer = document.getElementById('drawnNodesLayer');

  renderBoardWires(ev);

  // Render Nodes
  let nodesHtml = '';
  for (const n of state.nodes) {
    const { w, h } = getNodeDims(n);
    const isSel = state.selectedNodes.has(n.id);
    const val = ev.vals.get(n.id) === 1;
    let inner = '';

    if (n.type === 'INPUT') {
      inner = `<div class="io-box ${val ? 'high' : ''}">
        <span class="io-label mono" data-rename="${n.id}" title="Double-click to rename">${esc(n.label)}</span>
        <button type="button" class="io-toggle mono ${val ? 'on' : ''}" data-toggle-in="${n.id}" title="Click to toggle 0 / 1">${val ? '1' : '0'}</button>
      </div>`;
    } else if (n.type === 'CONST') {
      inner = `<div class="io-box ${val ? 'high' : ''}" style="padding:0 7px;">
        <span class="io-label mono" style="font-size:10px;color:var(--text-muted);cursor:default;">${val ? 'VCC' : 'GND'}</span>
        <button type="button" class="io-toggle mono ${val ? 'on' : ''}" data-toggle-const="${n.id}" title="Constant ${val ? '1' : '0'} (click to toggle)">${val ? '1' : '0'}</button>
      </div>`;
    } else if (n.type === 'OUTPUT') {
      inner = `<div class="io-box ${val ? 'high' : ''}">
        <div class="io-led mono ${val ? 'on' : ''}">${val ? '1' : '0'}</div>
        <span class="io-label mono" data-rename="${n.id}" title="Double-click to rename" style="text-align:right;">${esc(n.label)}</span>
      </div>`;
    } else if (n.type === '7SEG') {
      const segs = ev.segVals.get(n.id) || [0, 0, 0, 0, 0, 0, 0];
      let pinLabels = '';
      const pad = 18;
      const step = (h - pad * 2) / 6;
      for (let p = 0; p < 7; p++) {
        pinLabels += `<span class="seg7-pin-label mono ${segs[p] ? 'on' : ''}" style="top:${pad + p * step}px;">${SEG7_PINS[p]}</span>`;
      }
      inner = `<div class="seg7-box">
        ${pinLabels}
        <div class="seg7-screen">
          ${seg7Svg(segs)}
          <span class="mono" style="font-size:9.5px;font-weight:700;color:#94a3b8;margin-top:4px;">7-SEG</span>
        </div>
      </div>`;
    } else {
      inner = gateShapeSvg(n.type, w, h, getNodeInCount(n));
    }

    // Input & Output pins
    let pinsHtml = '';
    const nIn = getNodeInCount(n);
    for (let p = 0; p < nIn; p++) {
      const pos = getPinPos(n, false, p);
      const relX = pos.x - n.x;
      const relY = pos.y - n.y;
      const wObj = state.wires.find(ww => ww.to === n.id && ww.toPin === p);
      const pinHigh = wObj && ev.vals.get(wObj.from) === 1;
      const isSrc = state.wiring && !state.wiring.isOut && state.wiring.nodeId === n.id && state.wiring.pinIdx === p;
      pinsHtml += `<div class="pin ${pinHigh ? 'high' : ''} ${isSrc ? 'wiring-src' : ''}" style="left:${relX}px;top:${relY}px;" data-pin-node="${n.id}" data-pin-out="0" data-pin-idx="${p}" title="Input pin ${n.type === '7SEG' ? SEG7_PINS[p] : p + 1}"></div>`;
    }
    if (n.type !== 'OUTPUT' && n.type !== '7SEG') {
      const pos = getPinPos(n, true, 0);
      const relX = pos.x - n.x;
      const relY = pos.y - n.y;
      const isSrc = state.wiring && state.wiring.isOut && state.wiring.nodeId === n.id;
      pinsHtml += `<div class="pin ${val ? 'high' : ''} ${isSrc ? 'wiring-src' : ''}" style="left:${relX}px;top:${relY}px;" data-pin-node="${n.id}" data-pin-out="1" data-pin-idx="0" title="Output pin"></div>`;
    }

    nodesHtml += `<div class="cnode ${isSel ? 'selected' : ''}" data-node-id="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${w}px;height:${h}px;">
      ${inner}${pinsHtml}
    </div>`;
  }

  nodesLayer.innerHTML = nodesHtml;
  updateGatePinCountUI();
  bindBoardElementEvents();
}

export function bindBoardElementEvents() {
  const nodesLayer = document.getElementById('drawnNodesLayer');

  // Input switch toggle
  nodesLayer.querySelectorAll('[data-toggle-in]').forEach(btn => {
    btn.addEventListener('pointerdown', e => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nd = state.nodes.find(n => n.id === Number(btn.dataset.toggleIn));
      if (!nd) return;
      nd.value = nd.value ? 0 : 1;
      renderCircuitBoard();
      renderTruthTablePanel();
      if (state.leftTab === 'min') renderMinimizedPanel();
    });
  });

  // Constant node toggle
  nodesLayer.querySelectorAll('[data-toggle-const]').forEach(btn => {
    btn.addEventListener('pointerdown', e => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nd = state.nodes.find(n => n.id === Number(btn.dataset.toggleConst));
      if (!nd) return;
      pushUndo();
      nd.value = nd.value ? 0 : 1;
      nd.label = String(nd.value);
      state.appMode = 'circuit';
      state.customSpec = null;
      hooks.onCircuitChanged();
    });
  });

  // Double-click label rename
  nodesLayer.querySelectorAll('[data-rename]').forEach(lbl => {
    lbl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const id = Number(lbl.dataset.rename);
      const nd = state.nodes.find(n => n.id === id);
      if (!nd) return;
      state.renamingNodeId = id;
      const inp = document.getElementById('renameInput');
      inp.value = nd.label;
      document.getElementById('renameModal').classList.remove('hidden');
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    });
  });

  // Pin click/tap to wire (Pointer Events for mouse, trackpad & touch)
  nodesLayer.querySelectorAll('.pin').forEach(pinEl => {
    pinEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      const nodeId = Number(pinEl.dataset.pinNode);
      const isOut = pinEl.dataset.pinOut === '1';
      const pinIdx = Number(pinEl.dataset.pinIdx);

      if (!state.wiring) {
        state.wiring = { nodeId, isOut, pinIdx };
        renderCircuitBoard();
        return;
      }
      if (state.wiring.nodeId === nodeId && state.wiring.isOut === isOut && state.wiring.pinIdx === pinIdx) {
        state.wiring = null;
        renderCircuitBoard();
        return;
      }
      if (state.wiring.isOut !== isOut) {
        const fromId = state.wiring.isOut ? state.wiring.nodeId : nodeId;
        const toId = state.wiring.isOut ? nodeId : state.wiring.nodeId;
        const toPin = state.wiring.isOut ? pinIdx : state.wiring.pinIdx;
        pushUndo();
        if (addWire(fromId, toId, toPin)) {
          state.appMode = 'circuit';
          state.customSpec = null;
          state.wiring = null;
          hooks.onCircuitChanged();
        } else {
          state.undoStack.pop();
          updateUndoButtons();
          state.wiring = null;
          renderCircuitBoard();
        }
      } else {
        state.wiring = { nodeId, isOut, pinIdx };
        renderCircuitBoard();
      }
    });
  });

  // Node selection, smooth rAF group dragging & Ctrl + Right Click delete
  nodesLayer.querySelectorAll('.cnode').forEach(el => {
    el.addEventListener('contextmenu', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const id = Number(el.dataset.nodeId);
        pushUndo();
        state.nodes = state.nodes.filter(n => n.id !== id);
        state.wires = state.wires.filter(w => w.from !== id && w.to !== id);
        state.selectedNodes.delete(id);
        state.selectedWireId = null;
        state.wiring = null;
        state.appMode = 'circuit';
        state.customSpec = null;
        hooks.onCircuitChanged();
      }
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      const id = Number(el.dataset.nodeId);
      state.selectedWireId = null;

      const isMultiKey = e.ctrlKey || e.metaKey || e.shiftKey;
      if (isMultiKey) {
        if (state.selectedNodes.has(id)) {
          state.selectedNodes.delete(id);
          renderCircuitBoard();
          return;
        } else {
          state.selectedNodes.add(id);
          renderCircuitBoard();
        }
      } else if (!state.selectedNodes.has(id)) {
        state.selectedNodes.clear();
        state.selectedNodes.add(id);
        nodesLayer.querySelectorAll('.cnode').forEach(nodeEl => {
          nodeEl.classList.toggle('selected', Number(nodeEl.dataset.nodeId) === id);
        });
        updateGatePinCountUI();
        renderBoardWires();
      }

      // Cache dragged node positions, DOM elements, and evaluation for tear-free 60fps dragging
      const dragPointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const dragEv = evaluateCircuit();
      const origPos = new Map();
      const dragEls = new Map();
      for (const sid of state.selectedNodes) {
        const nd = state.nodes.find(n => n.id === sid);
        const domEl = nodesLayer.querySelector(`.cnode[data-node-id="${sid}"]`);
        if (nd) {
          origPos.set(sid, { x: nd.x, y: nd.y });
          if (domEl) dragEls.set(sid, domEl);
        }
      }
      let moved = false;
      let rafId = 0;

      function renderAlignGuides(guides) {
        const gEl = document.getElementById('alignGuides');
        if (!gEl) return;
        if (!guides || !guides.length) { gEl.innerHTML = ''; return; }
        gEl.innerHTML = guides.map(g =>
          g.type === 'v'
            ? `<line class="align-guide" x1="${g.pos}" y1="${g.min}" x2="${g.pos}" y2="${g.max}"/>`
            : `<line class="align-guide" x1="${g.min}" y1="${g.pos}" x2="${g.max}" y2="${g.pos}"/>`
        ).join('');
      }

      const flushDragFrame = (guides = []) => {
        rafId = 0;
        for (const [sid, domEl] of dragEls.entries()) {
          const nd = state.nodes.find(n => n.id === sid);
          if (nd) {
            domEl.style.left = `${nd.x}px`;
            domEl.style.top = `${nd.y}px`;
          }
        }
        renderBoardWires(dragEv);
        renderAlignGuides(guides);
      };

      let lastGuides = [];

      function onMove(me) {
        if (me.pointerId !== dragPointerId) return;
        const dx = (me.clientX - startX) / state.camDrawn.scale;
        const dy = (me.clientY - startY) / state.camDrawn.scale;
        if (!moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
          pushUndo();
          moved = true;
        }
        if (moved) {
          const freeMove = Boolean(me.ctrlKey || me.metaKey);
          const guides = [];

          if (freeMove) {
            // Holding Ctrl disables grid snapping and magnetic alignment
            for (const [sid, op] of origPos.entries()) {
              const nd = state.nodes.find(n => n.id === sid);
              if (nd) {
                nd.x = Math.round(op.x + dx);
                nd.y = Math.round(op.y + dy);
              }
            }
          } else {
            let snapDx = 0;
            let snapDy = 0;
            // Magnetic alignment to nearby unselected node rows/columns (when dragging a single part)
            if (origPos.size === 1) {
              const [onlyId, op] = Array.from(origPos.entries())[0];
              const moving = state.nodes.find(n => n.id === onlyId);
              if (moving) {
                const rawX = op.x + dx;
                const rawY = op.y + dy;
                const md = getNodeDims(moving);
                const mCx = rawX + md.w / 2;
                const mCy = rawY + md.h / 2;
                const snapThresh = 12;
                let bestXDist = snapThresh + 1;
                let bestYDist = snapThresh + 1;
                let guideV = null;
                let guideH = null;

                for (const other of state.nodes) {
                  if (other.id === onlyId) continue;
                  const od = getNodeDims(other);
                  const oCx = other.x + od.w / 2;
                  const oCy = other.y + od.h / 2;

                  const dLeft = Math.abs(rawX - other.x);
                  if (dLeft < bestXDist) {
                    bestXDist = dLeft;
                    snapDx = other.x - rawX;
                    guideV = { type: 'v', pos: other.x, min: Math.min(rawY, other.y) - 24, max: Math.max(rawY + md.h, other.y + od.h) + 24 };
                  }
                  const dCx = Math.abs(mCx - oCx);
                  if (dCx < bestXDist) {
                    bestXDist = dCx;
                    snapDx = oCx - mCx;
                    guideV = { type: 'v', pos: oCx, min: Math.min(rawY, other.y) - 24, max: Math.max(rawY + md.h, other.y + od.h) + 24 };
                  }
                  const dTop = Math.abs(rawY - other.y);
                  if (dTop < bestYDist) {
                    bestYDist = dTop;
                    snapDy = other.y - rawY;
                    guideH = { type: 'h', pos: other.y, min: Math.min(rawX, other.x) - 24, max: Math.max(rawX + md.w, other.x + od.w) + 24 };
                  }
                  const dCy = Math.abs(mCy - oCy);
                  if (dCy < bestYDist) {
                    bestYDist = dCy;
                    snapDy = oCy - mCy;
                    guideH = { type: 'h', pos: oCy, min: Math.min(rawX, other.x) - 24, max: Math.max(rawX + md.w, other.x + od.w) + 24 };
                  }
                }
                moving.x = guideV ? Math.round(rawX + snapDx) : snap(rawX);
                moving.y = guideH ? Math.round(rawY + snapDy) : snap(rawY);
                if (guideV) guides.push(guideV);
                if (guideH) guides.push(guideH);
              }
            } else {
              for (const [sid, op] of origPos.entries()) {
                const nd = state.nodes.find(n => n.id === sid);
                if (nd) {
                  nd.x = snap(op.x + dx);
                  nd.y = snap(op.y + dy);
                }
              }
            }
          }
          lastGuides = guides;
          if (!rafId) rafId = requestAnimationFrame(() => flushDragFrame(lastGuides));
        }
      }
      function onUp(ue) {
        if (ue.pointerId !== dragPointerId) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (moved) {
          flushDragFrame([]);
          hooks.scheduleAutosave();
        }
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  });
}


export function renderTruthTablePanel() {
  const a = state.analysis;
  const host = document.getElementById('truthTableHost');
  const bannerHost = document.getElementById('specBannerHost');

  if (state.appMode === 'spec') {
    const dcCount = a ? a.outputs.reduce((sum, o) => sum + (o.dontCares ? o.dontCares.length : 0), 0) : 0;
    bannerHost.innerHTML = `<div class="spec-banner">
      <span>Custom Table / Equation Mode${dcCount > 0 ? ` (${dcCount} X)` : ''}</span>
      <div style="display:flex;gap:5px;">
        ${dcCount > 0 ? '<button id="btnClearDc" class="btn btn-sm" title="Replace all don\'t-care (X) cells with 0">Clear X</button>' : ''}
        <button id="btnSpecBuild" class="btn btn-sm btn-success">Build Circuit</button>
        <button id="btnSpecRevert" class="btn btn-sm">Back to Board</button>
      </div>
    </div>`;
    const clearDcBtn = document.getElementById('btnClearDc');
    if (clearDcBtn) {
      clearDcBtn.addEventListener('click', () => {
        if (!state.customSpec) return;
        state.customSpec.outputs.forEach(o => {
          o.values = o.values.map(v => isDontCare(v) ? 0 : normalizeBitVal(v));
        });
        hooks.onAnalysisUpdated();
      });
    }
    document.getElementById('btnSpecBuild').addEventListener('click', hooks.buildMinimizedToBoard);
    document.getElementById('btnSpecRevert').addEventListener('click', () => {
      state.appMode = 'circuit';
      state.customSpec = null;
      hooks.onAnalysisUpdated();
    });
  } else {
    bannerHost.innerHTML = '';
  }

  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    host.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);padding:24px;">
      ${a && a.tooManyVars
        ? 'LogicLab DSD supports 1 to 4 inputs (A–D).'
        : 'Place at least one INPUT and OUTPUT (or 7-SEG) part on the board to see the live Truth Table.'}
    </div>`;
    return;
  }

  // Determine currently active input combination on Circuit Board
  let activeRow = -1;
  if (state.appMode === 'circuit' && a.inputNodes.length === a.varNames.length) {
    activeRow = 0;
    for (let v = 0; v < a.inputNodes.length; v++) {
      activeRow = (activeRow << 1) | (a.inputNodes[v].value ? 1 : 0);
    }
  }

  const totalRows = 1 << a.varNames.length;
  let html = `<div class="tt-wrap"><table class="tt mono"><thead><tr>
    <th class="tt-idx-col" style="width:34px;">#</th>
    ${a.varNames.map((v, vi) => `<th class="${vi === a.varNames.length - 1 ? 'tt-in-last' : ''}">${esc(v)}</th>`).join('')}
    ${a.outputs.map(o => `<th style="color:var(--accent);">${esc(o.label)}</th>`).join('')}
  </tr></thead><tbody>`;

  for (let r = 0; r < totalRows; r++) {
    const isAct = r === activeRow;
    html += `<tr class="tt-row-in ${isAct ? 'active-row' : ''}" data-tt-row="${r}">
      <td class="tt-idx-col" style="color:var(--text-muted);font-size:11px;">${r}</td>`;
    for (let v = 0; v < a.varNames.length; v++) {
      const bit = (r >> (a.varNames.length - 1 - v)) & 1;
      html += `<td class="${v === a.varNames.length - 1 ? 'tt-in-last' : ''}" style="font-weight:${bit ? 700 : 500};">${bit}</td>`;
    }
    a.outputs.forEach((o, oi) => {
      const val = normalizeBitVal(o.values[r]);
      const cls = val === 'X' ? 'vx' : (val === 1 ? 'v1' : 'v0');
      const label = val === 'X' ? 'X' : String(val);
      html += `<td class="tt-out-cell ${cls}" data-tt-edit-out="${oi}" data-tt-edit-row="${r}" title="Click to cycle ${esc(o.label)} (0 → 1 → X)">${label}</td>`;
    });
    html += `</tr>`;
  }
  const isBcd7Seg = a.varNames.length === 4 && a.outputs.some(o => o.segGroupId !== null && o.segGroupId !== undefined);
  html += `</tbody></table></div>
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--text-muted);margin-top:6px;">
    <span>Tip: Click any row to test those inputs on the board, or click an output cell to cycle 0 → 1 → X (don't-care).</span>
    ${isBcd7Seg ? '<button id="btnMarkBcdDc" class="btn btn-sm" title="Mark invalid BCD states 10–15 as don\'t-care (X)">Mark 10–15 as X (BCD)</button>' : ''}
  </div>`;
  host.innerHTML = html;

  const bcdDcBtn = document.getElementById('btnMarkBcdDc');
  if (bcdDcBtn) {
    bcdDcBtn.addEventListener('click', () => {
      if (state.appMode !== 'spec' || !state.customSpec) {
        state.customSpec = {
          varNames: [...a.varNames],
          outputs: a.outputs.map(o => ({
            label: o.label,
            values: o.values.map(normalizeBitVal),
            segIdx: o.segIdx ?? -1,
            segGroupId: o.segGroupId ?? null
          }))
        };
        state.appMode = 'spec';
      }
      state.customSpec.outputs.forEach(o => {
        for (let r = 10; r <= 15 && r < o.values.length; r++) {
          o.values[r] = 'X';
        }
      });
      hooks.onAnalysisUpdated();
      showToast('Marked BCD rows 10–15 as don\'t-care (X).', 'ok');
    });
  }

  // Row click -> apply inputs to board
  host.querySelectorAll('[data-tt-row]').forEach(tr => {
    tr.addEventListener('click', () => {
      const r = Number(tr.dataset.ttRow);
      if (state.appMode === 'circuit' && a.inputNodes.length === a.varNames.length) {
        for (let v = 0; v < a.inputNodes.length; v++) {
          a.inputNodes[v].value = (r >> (a.varNames.length - 1 - v)) & 1;
        }
        state.waveCursor = r;
        renderCircuitBoard();
        renderTruthTablePanel();
        if (state.leftTab === 'min') renderMinimizedPanel();
        if (state.rightTab === 'wave') renderWaveformPanel();
      }
    });
  });

  // Output cell click -> edit spec
  host.querySelectorAll('[data-tt-edit-out]').forEach(td => {
    td.addEventListener('click', (e) => {
      e.stopPropagation();
      const oi = Number(td.dataset.ttEditOut);
      const r = Number(td.dataset.ttEditRow);
      toggleSpecBit(oi, r);
    });
  });
}

export function toggleSpecBit(outIdx, rowIdx) {
  const a = state.analysis;
  if (!a || a.outputs.length === 0) return;
  if (state.appMode !== 'spec' || !state.customSpec) {
    state.customSpec = {
      varNames: [...a.varNames],
      outputs: a.outputs.map(o => ({
        label: o.label,
        values: o.values.map(normalizeBitVal),
        segIdx: o.segIdx ?? -1,
        segGroupId: o.segGroupId ?? null
      }))
    };
    state.appMode = 'spec';
  }
  state.customSpec.outputs[outIdx].values[rowIdx] = cycleBitVal(state.customSpec.outputs[outIdx].values[rowIdx]);
  hooks.onAnalysisUpdated();
}


export function renderKMapsPanel() {
  const a = state.analysis;
  const pillsHost = document.getElementById('kmapOutPills');
  const host = document.getElementById('kmapHost');

  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    pillsHost.innerHTML = '';
    host.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);padding:24px;">
      Add 1–4 inputs and at least one output to inspect interactive Karnaugh Maps.
    </div>`;
    return;
  }

  pillsHost.innerHTML = a.outputs.map((o, idx) =>
    `<button class="out-pill mono ${idx === state.selectedOutIdx ? 'active' : ''}" data-kmap-out="${idx}">${esc(o.label)}</button>`
  ).join('');

  pillsHost.querySelectorAll('[data-kmap-out]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.selectedOutIdx = Number(btn.dataset.kmapOut);
      state.hotTermIdx = -1;
      renderKMapsPanel();
    });
  });

  const outObj = a.outputs[state.selectedOutIdx];
  const mode = state.kmapMode;
  const qm = mode === 'sop' ? outObj.qmSop : outObj.qmPos;
  const eqStr = mode === 'sop' ? outObj.sopEq : outObj.posEq;
  const nVars = a.varNames.length;
  const geom = getKmapGeometry(nVars);

  const rowLabel = nVars === 1 ? '' : a.varNames.slice(0, geom.rowVars.length).join('');
  const colLabel = a.varNames.slice(geom.rowVars.length).join('');
  const cornerLabel = rowLabel ? `${rowLabel} \\ ${colLabel}` : colLabel;

  // Build term chips
  let chipsHtml = '';
  if (qm.isConst) {
    chipsHtml = `<span class="term-chip mono" style="background:var(--accent-soft);color:var(--accent);">${esc(eqStr)} (constant)</span>`;
  } else {
    chipsHtml = qm.implicants.map((imp, idx) => {
      const col = LOOP_COLORS[idx % LOOP_COLORS.length];
      const txt = formatTerm(imp.pattern, a.varNames, mode);
      const isHot = state.hotTermIdx === idx;
      return `<span class="term-chip mono ${isHot ? 'hot' : ''}" data-kmap-term="${idx}" style="border-color:${col.stroke};background:${col.fill};color:var(--text-primary);">
        <span style="width:8px;height:8px;border-radius:50%;background:${col.stroke};display:inline-block;"></span>
        ${esc(txt)}
      </span>`;
    }).join(`<span class="mono" style="font-weight:700;color:var(--text-muted);">${mode === 'sop' ? '+' : '·'}</span>`);
  }

  // Map each cell (r, c) to minterm index
  const nRows = geom.rowCodes.length;
  const nCols = geom.colCodes.length;
  const cellMinterms = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const bits = geom.rowCodes[r] + geom.colCodes[c];
      cellMinterms.push(parseInt(bits, 2));
    }
  }

  // Precompute loop boxes & per-cell group dots
  const cellDots = new Map();
  let loopsHtml = '';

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
      const dimmed = state.hotTermIdx !== -1 && state.hotTermIdx !== idx;
      const bW = state.hotTermIdx === idx ? 3 : 2.2;
      const borderStyle = col.dash !== 'none' ? 'dashed' : 'solid';
      const borderDecl = `${bW}px ${borderStyle} ${col.stroke}`;

      const wrapV = rSpans.length === 2;
      const wrapH = cSpans.length === 2;

      for (const [r0, r1] of rSpans) {
        for (const [c0, c1] of cSpans) {
          const openTop = wrapV && r0 === 0;
          const openBottom = wrapV && r1 === nRows - 1;
          const openLeft = wrapH && c0 === 0;
          const openRight = wrapH && c1 === nCols - 1;

          const left = openLeft ? 0 : (c0 * geom.cellW + inset);
          const top = openTop ? 0 : (r0 * geom.cellH + inset);
          const rightEdge = openRight ? (nCols * geom.cellW) : ((c1 + 1) * geom.cellW - inset);
          const bottomEdge = openBottom ? (nRows * geom.cellH) : ((r1 + 1) * geom.cellH - inset);
          const width = Math.max(8, rightEdge - left);
          const height = Math.max(8, bottomEdge - top);

          const rad = 8;
          const rTL = (openTop || openLeft) ? 0 : rad;
          const rTR = (openTop || openRight) ? 0 : rad;
          const rBR = (openBottom || openRight) ? 0 : rad;
          const rBL = (openBottom || openLeft) ? 0 : rad;

          const bTop = openTop ? 'none' : borderDecl;
          const bRight = openRight ? 'none' : borderDecl;
          const bBottom = openBottom ? 'none' : borderDecl;
          const bLeft = openLeft ? 'none' : borderDecl;

          loopsHtml += `<div class="kmap-loop-overlay" data-loop-idx="${idx}" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;border-top:${bTop};border-right:${bRight};border-bottom:${bBottom};border-left:${bLeft};border-radius:${rTL}px ${rTR}px ${rBR}px ${rBL}px;background:${col.fill};opacity:${dimmed ? 0.14 : 1};z-index:${10 + idx};"></div>`;
        }
      }
    });
  }

  const hdrW = 62;
  const hdrH = 34;
  const gridW = nCols * geom.cellW;
  const gridH = nRows * geom.cellH;

  let cellsHtml = '';
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const m = cellMinterms[r * nCols + c];
      const val = normalizeBitVal(outObj.values[m]);
      const cls = val === 'X' ? 'vx' : (val === 1 ? 'v1' : 'v0');
      const label = val === 'X' ? 'X' : String(val);
      const dots = (cellDots.get(m) || []).map(cHex => `<span class="kmap-dot" style="background:${cHex};"></span>`).join('');
      cellsHtml += `<div class="kmap-cell" data-kmap-cell="${m}" title="m${m} — click to cycle 0 → 1 → X">
        <span class="m-idx mono">${m}</span>
        <span class="m-val mono ${cls}">${label}</span>
        <div class="kmap-dots">${dots}</div>
      </div>`;
    }
  }

  host.innerHTML = `
    <div class="card" style="display:flex;flex-direction:column;gap:8px;">
      <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">
        Minimized ${mode.toUpperCase()} — ${esc(outObj.label)}
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
        <span class="mono" style="font-weight:800;">${esc(outObj.label)} =</span>
        ${chipsHtml}
      </div>
    </div>

    <div class="card" style="display:flex;flex-direction:column;align-items:center;overflow-x:auto;">
      <div class="kmap-grid-outer mono" style="grid-template-columns:${hdrW}px ${gridW}px;grid-template-rows:${hdrH}px ${gridH}px;">
        <div class="kmap-hdr" style="border-radius:7px 0 0 0;">${esc(cornerLabel)}</div>
        <div style="display:grid;grid-template-columns:repeat(${nCols},${geom.cellW}px);">
          ${geom.colCodes.map((cc, i) => `<div class="kmap-hdr" style="${i === nCols - 1 ? 'border-radius:0 7px 0 0;' : ''}">${cc}</div>`).join('')}
        </div>
        <div style="display:grid;grid-template-rows:repeat(${nRows},${geom.cellH}px);">
          ${geom.rowCodes.map((rc, i) => `<div class="kmap-hdr" style="${i === nRows - 1 ? 'border-radius:0 0 0 7px;' : ''}">${rc || '—'}</div>`).join('')}
        </div>
        <div style="position:relative;display:grid;grid-template-columns:repeat(${nCols},${geom.cellW}px);grid-template-rows:repeat(${nRows},${geom.cellH}px);">
          ${cellsHtml}
          ${loopsHtml}
        </div>
      </div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:6px;text-align:center;">
        Hover any term chip above to highlight its loop • Click any cell to cycle 0 → 1 → X (don't-care)
      </div>
    </div>`;

  host.querySelectorAll('[data-kmap-cell]').forEach(cell => {
    cell.addEventListener('click', () => {
      toggleSpecBit(state.selectedOutIdx, Number(cell.dataset.kmapCell));
    });
  });

  host.querySelectorAll('[data-kmap-term]').forEach(chip => {
    const tIdx = Number(chip.dataset.kmapTerm);
    chip.addEventListener('mouseenter', () => {
      state.hotTermIdx = tIdx;
      host.querySelectorAll('[data-kmap-term]').forEach(c => {
        c.classList.toggle('hot', Number(c.dataset.kmapTerm) === tIdx);
      });
      host.querySelectorAll('.kmap-loop-overlay').forEach(ov => {
        const isMatch = Number(ov.dataset.loopIdx) === tIdx;
        ov.style.opacity = isMatch ? '1' : '0.14';
      });
    });
    chip.addEventListener('mouseleave', () => {
      state.hotTermIdx = -1;
      host.querySelectorAll('[data-kmap-term]').forEach(c => c.classList.remove('hot'));
      host.querySelectorAll('.kmap-loop-overlay').forEach(ov => {
        ov.style.opacity = '1';
      });
    });
  });
}


export function renderMinimizedPanel() {
  const a = state.analysis;
  const host = document.getElementById('minTabHost');
  const badge = document.getElementById('minGateBadge');
  const svgEl = document.getElementById('minPreviewSvg');

  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    if (badge) badge.textContent = '0 gates';
    if (svgEl) {
      svgEl.setAttribute('width', 400);
      svgEl.setAttribute('height', 160);
      svgEl.innerHTML = '';
    }
    if (host) {
      host.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);padding:24px;">
        Add 1–4 inputs and at least one output to view simplified equations and minimized circuits.
      </div>`;
    }
    return;
  }

  const mode = state.implMode;
  const form = state.minForm;
  const forest = buildMinimizedForest(a, mode, form);
  const { trees, needInv, totalGates: totalMinGates, enableShare } = forest;

  if (badge) badge.textContent = `${totalMinGates} gate${totalMinGates === 1 ? '' : 's'}`;
  renderMinimizedPreviewSvg(a, trees, needInv, enableShare);

  const topSel = document.getElementById('implModeSelect');
  if (topSel && topSel.value !== mode) topSel.value = mode;

  const isFormApplicable = mode === 'sop2' || mode === 'sop';
  const viewFormLabel = document.getElementById('minViewFormLabel');
  const viewFormSeg = document.getElementById('minViewFormSeg');
  const viewSopBtn = document.getElementById('btnMinViewSop');
  const viewPosBtn = document.getElementById('btnMinViewPos');
  if (viewFormLabel) viewFormLabel.style.opacity = isFormApplicable ? '1' : '0.45';
  if (viewFormSeg) {
    viewFormSeg.classList.toggle('disabled-seg', !isFormApplicable);
    viewFormSeg.title = isFormApplicable
      ? 'Switch between Sum of Products (SOP) and Product of Sums (POS)'
      : 'SOP / POS switch applies to 2-Input and 2-4 Input (SOP / POS) gate styles';
  }
  if (viewSopBtn) {
    viewSopBtn.classList.toggle('active', form === 'sop');
    viewSopBtn.disabled = !isFormApplicable;
  }
  if (viewPosBtn) {
    viewPosBtn.classList.toggle('active', form === 'pos');
    viewPosBtn.disabled = !isFormApplicable;
  }

  if (!host) return;
  const styleNames = {
    opt: 'Minimized (Fewest Gates)',
    opt2: 'Minimized (2-Input Only)',
    sop2: `2-Input ${form.toUpperCase()} Gates`,
    sop: `2-4 Input Gates (${form.toUpperCase()})`,
    nand: 'NAND Gates Only',
    nor: 'NOR Gates Only'
  };

  const saved = a.drawnGateCount - totalMinGates;
  const compareHtml = state.appMode === 'circuit'
    ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:7px;background:var(--bg-elevated);border:1px solid var(--border-color);font-size:12px;">
        <span>Board: <strong class="mono">${a.drawnGateCount}</strong> gate${a.drawnGateCount === 1 ? '' : 's'} → ${esc(styleNames[mode])}: <strong class="mono" style="color:var(--accent);">${totalMinGates}</strong> gate${totalMinGates === 1 ? '' : 's'}</span>
        <span class="mono" style="font-size:11px;font-weight:700;color:${saved > 0 ? 'var(--wire-1)' : 'var(--text-muted)'};">
          ${saved > 0 ? `−${saved} gate${saved === 1 ? '' : 's'}` : 'Optimal'}
        </span>
      </div>`
    : `<div style="padding:8px 10px;border-radius:7px;background:var(--bg-elevated);border:1px solid var(--border-color);font-size:12px;">
        ${esc(styleNames[mode])}: <strong class="mono" style="color:var(--accent);">${totalMinGates}</strong> gate${totalMinGates === 1 ? '' : 's'}
      </div>`;

  const buildBtnLabel = mode === 'opt'
    ? 'Build Minimized → Board'
    : (mode === 'opt2'
      ? 'Build 2-Input → Board'
      : (mode === 'nand'
        ? 'Build NAND → Board'
        : (mode === 'nor'
          ? 'Build NOR → Board'
          : `Build ${form.toUpperCase()} → Board`)));

  const eqRows = trees.map(({ outObj: o, tree }) => {
    const mainEq = (mode === 'sop2' || mode === 'sop')
      ? (form === 'pos' ? o.posEq : o.sopEq)
      : formatTreeEquation(tree, a.varNames);
    const fullEq = `${o.label} = ${mainEq}`;
    const altLabel = (mode === 'sop2' || mode === 'sop')
      ? (form === 'pos' ? `SOP: ${o.sopEq}` : `POS: ${o.posEq}`)
      : (mainEq !== o.sopEq ? `SOP: ${o.sopEq}` : `POS: ${o.posEq}`);
    return `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:7px;background:var(--bg-elevated);border:1px solid var(--border-color);">
        <div style="display:flex;flex-direction:column;gap:4px;min-width:0;overflow-wrap:anywhere;">
          <div class="mono" style="font-size:12px;font-weight:700;color:var(--text-primary);">
            <span style="color:var(--accent);">${esc(o.label)}</span> = ${esc(mainEq)}
          </div>
          <div class="mono" style="font-size:11px;color:var(--text-muted);">
            ${esc(altLabel)}
          </div>
        </div>
        <button type="button" class="btn btn-sm" style="flex-shrink:0;" data-copy-eq="${esc(fullEq)}" data-copy-label="${esc(o.label)}" title="Copy equation to paste and edit in the Equation Bar">Copy</button>
      </div>`;
  }).join('');

  host.innerHTML = `
    <div class="card" style="display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <strong style="font-size:12.5px;">Hardware Minimization</strong>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <div class="segmented ${isFormApplicable ? '' : 'disabled-seg'}" title="${isFormApplicable ? 'Choose SOP or POS form to build the minimized circuit' : 'SOP / POS switch applies to 2-Input and 2-4 Input (SOP / POS) gate styles'}">
            <button id="btnMinTabSop" class="seg-btn mono ${form === 'sop' ? 'active' : ''}" ${isFormApplicable ? '' : 'disabled'}>SOP</button>
            <button id="btnMinTabPos" class="seg-btn mono ${form === 'pos' ? 'active' : ''}" ${isFormApplicable ? '' : 'disabled'}>POS</button>
          </div>
          <select id="minTabStyleSelect" class="select-ui" style="font-size:11.5px;padding:4px 8px;">
            <option value="opt" ${mode === 'opt' ? 'selected' : ''}>Minimized (Fewest Gates)</option>
            <option value="opt2" ${mode === 'opt2' ? 'selected' : ''}>Minimized (2-Input Only)</option>
            <option value="sop2" ${mode === 'sop2' ? 'selected' : ''}>2-Input Gates (SOP / POS)</option>
            <option value="sop" ${mode === 'sop' ? 'selected' : ''}>2-4 Input Gates (SOP / POS)</option>
            <option value="nand" ${mode === 'nand' ? 'selected' : ''}>NAND Gates Only</option>
            <option value="nor" ${mode === 'nor' ? 'selected' : ''}>NOR Gates Only</option>
          </select>
        </div>
      </div>
      ${compareHtml}
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button id="btnViewMinBoard" class="btn btn-sm btn-primary" style="flex:1;">View Minimized Schematic</button>
        <button id="btnBuildMinFromTab" class="btn btn-sm btn-success" style="flex:1;">${esc(buildBtnLabel)}</button>
      </div>
    </div>

    <div class="card" style="display:flex;flex-direction:column;gap:8px;">
      <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Minimized Boolean Equations — ${esc(styleNames[mode])}</div>
      ${eqRows}
    </div>`;

  document.getElementById('btnMinTabSop').addEventListener('click', () => { if (isFormApplicable) setMinForm('sop'); });
  document.getElementById('btnMinTabPos').addEventListener('click', () => { if (isFormApplicable) setMinForm('pos'); });
  document.getElementById('minTabStyleSelect').addEventListener('change', (e) => {
    state.implMode = e.target.value;
    const topSelEl = document.getElementById('implModeSelect');
    if (topSelEl) topSelEl.value = state.implMode;
    renderMinimizedPanel();
    renderVhdlPanel();
    if (state.leftTab === 'min') requestAnimationFrame(hooks.fitMin);
  });
  document.getElementById('btnViewMinBoard').addEventListener('click', () => hooks.switchLeftTab('min'));
  document.getElementById('btnBuildMinFromTab').addEventListener('click', hooks.buildMinimizedToBoard);
  host.querySelectorAll('[data-copy-eq]').forEach(btn => {
    btn.addEventListener('click', () => {
      const txt = btn.dataset.copyEq || '';
      const lbl = btn.dataset.copyLabel || 'minimized';
      const fallbackCopy = () => {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          const ok = document.execCommand('copy');
          if (ok) showToast(`Copied ${lbl} equation!`, 'ok');
          else showToast('Copy failed. Please select and copy manually.', 'warn');
        } catch (e) {
          showToast('Copy failed. Please select and copy manually.', 'warn');
        }
        ta.remove();
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(txt)
          .then(() => showToast(`Copied ${lbl} equation!`, 'ok'))
          .catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    });
  });
}

export function setMinForm(form) {
  if (state.implMode !== 'sop2' && state.implMode !== 'sop') return;
  state.minForm = form === 'pos' ? 'pos' : 'sop';
  renderMinimizedPanel();
  renderVhdlPanel();
  if (state.leftTab === 'min') requestAnimationFrame(hooks.fitMin);
}

export function getMinInputBits(a) {
  if (!a || !a.varNames) return [];
  if (state.appMode === 'circuit' && a.inputNodes && a.inputNodes.length === a.varNames.length) {
    return a.inputNodes.map(n => (n.value ? 1 : 0));
  }
  while (state.specSimBits.length < a.varNames.length) state.specSimBits.push(0);
  return state.specSimBits.slice(0, a.varNames.length).map(v => (v ? 1 : 0));
}

export function toggleMinInputBit(varIdx) {
  const a = state.analysis;
  if (!a || a.tooManyVars || varIdx < 0 || varIdx >= a.varNames.length) return;
  let bits;
  if (state.appMode === 'circuit' && a.inputNodes && a.inputNodes.length === a.varNames.length) {
    a.inputNodes[varIdx].value = a.inputNodes[varIdx].value ? 0 : 1;
    bits = a.inputNodes.map(n => (n.value ? 1 : 0));
  } else {
    while (state.specSimBits.length < a.varNames.length) state.specSimBits.push(0);
    state.specSimBits[varIdx] = state.specSimBits[varIdx] ? 0 : 1;
    bits = state.specSimBits.slice(0, a.varNames.length);
  }
  let row = 0;
  for (let i = 0; i < bits.length; i++) row = (row << 1) | (bits[i] ? 1 : 0);
  state.waveCursor = row;
  renderCircuitBoard();
  renderTruthTablePanel();
  renderMinimizedPanel();
  if (state.rightTab === 'wave') renderWaveformPanel();
}

// Render a crisp textbook-style CAD schematic of the minimized circuit with vertical input/complement bus rails
export function renderMinimizedPreviewSvg(a, trees, needInv, enableShare = false) {
  const svgEl = document.getElementById('minPreviewSvg');
  if (!svgEl) return;

  const railTopY = 58;
  const invRowY = 98;
  const rails = new Map();
  let curRailX = 52;

  a.varNames.forEach((v, idx) => {
    rails.set(`${idx}_0`, { x: curRailX, varIdx: idx, neg: false, key: `${idx}_0` });
    curRailX += 42;
    if (needInv.has(idx)) {
      rails.set(`${idx}_1`, { x: curRailX, varIdx: idx, neg: true, key: `${idx}_1` });
      curRailX += 40;
    } else {
      curRailX += 10;
    }
  });

  const firstGateX = Math.max(180, curRailX + 60);
  const colStepX = 220;
  const pNodes = [];
  const busTaps = [];
  const gateWires = [];
  const placedByKey = enableShare ? new Map() : null;
  let nextPid = 1;

  function addPNode(type, x, y, label, inCount = 2, col = 0) {
    const nd = { id: nextPid++, type, x, y, label: label || type, inCount, col };
    pNodes.push(nd);
    return nd;
  }

  function treeDepth(n) {
    if (!n || n.op === 'LIT' || n.op === 'CONST') return 0;
    if (n.arg) return 1 + treeDepth(n.arg);
    if (n.args) return 1 + Math.max(...n.args.map(treeDepth));
    return 1 + Math.max(treeDepth(n.left), treeDepth(n.right));
  }

  let maxDepth = 1;
  for (const item of trees) {
    maxDepth = Math.max(maxDepth, treeDepth(item.tree));
  }

  const colYs = new Map();
  function allocPY(col, targetY, h = 52) {
    const used = colYs.get(col) || [];
    let y = Math.max(invRowY + 46, Math.round(targetY / 10) * 10);
    while (used.some(u => !(y + h + 28 <= u.y || y >= u.y + u.h + 28))) {
      y += 20;
    }
    used.push({ y, h });
    colYs.set(col, used);
    return y;
  }

  let nextTermY = invRowY + 50;

  function placeP(n) {
    if (n.op === 'LIT') {
      const rail = rails.get(`${n.varIdx}_${n.neg ? 1 : 0}`);
      return { kind: 'rail', rail, y: nextTermY };
    }
    if (n.op === 'CONST') {
      const y = allocPY(0, nextTermY, 42);
      nextTermY = Math.max(nextTermY, y + 74);
      const nd = addPNode('CONST', firstGateX, y, String(n.val), 0, 0);
      return { kind: 'node', node: nd, y };
    }

    if (placedByKey) {
      const k = exprKey(n);
      if (placedByKey.has(k)) return placedByKey.get(k);
    }

    const col = treeDepth(n) - 1;
    const gx = firstGateX + col * colStepX;

    if (n.op === 'NAND_INV' || n.op === 'NOR_INV') {
      const ch = placeP(n.arg);
      const gType = n.op === 'NAND_INV' ? 'NAND' : 'NOR';
      const gDims = getNodeDims({ type: gType, inCount: 2 });
      const y = allocPY(col, ch.y, gDims.h);
      const g = addPNode(gType, gx, y, gType, 2, col);
      if (ch.kind === 'rail') {
        busTaps.push({ railKey: ch.rail.key, railX: ch.rail.x, toNode: g, toPin: 0 });
        busTaps.push({ railKey: ch.rail.key, railX: ch.rail.x, toNode: g, toPin: 1 });
      } else {
        gateWires.push({ fromNode: ch.node, toNode: g, toPin: 0 });
        gateWires.push({ fromNode: ch.node, toNode: g, toPin: 1 });
      }
      const res = { kind: 'node', node: g, y };
      if (placedByKey) placedByKey.set(exprKey(n), res);
      return res;
    }

    if (n.args) {
      const children = n.args.map(placeP);
      const nodeChildren = children.filter(c => c.kind === 'node');
      const baseY = nodeChildren.length
        ? (nodeChildren.reduce((s, c) => s + c.y, 0) / nodeChildren.length)
        : nextTermY;
      const gDims = getNodeDims({ type: n.op, inCount: children.length });
      const y = allocPY(col, baseY, gDims.h);
      if (!nodeChildren.length) nextTermY = Math.max(nextTermY, y + gDims.h + 28);
      const g = addPNode(n.op, gx, y, n.op, children.length, col);
      children.forEach((ch, idx) => {
        if (ch.kind === 'rail') {
          busTaps.push({ railKey: ch.rail.key, railX: ch.rail.x, toNode: g, toPin: idx });
        } else {
          gateWires.push({ fromNode: ch.node, toNode: g, toPin: idx });
        }
      });
      const res = { kind: 'node', node: g, y };
      if (placedByKey) placedByKey.set(exprKey(n), res);
      return res;
    }

    const L = placeP(n.left);
    const R = placeP(n.right);
    const nodeKids = [L, R].filter(c => c.kind === 'node');
    const baseY = nodeKids.length
      ? (nodeKids.reduce((s, c) => s + c.y, 0) / nodeKids.length)
      : nextTermY;
    const gDims = getNodeDims({ type: n.op, inCount: 2 });
    const y = allocPY(col, baseY, gDims.h);
    if (!nodeKids.length) nextTermY = Math.max(nextTermY, y + gDims.h + 28);
    const g = addPNode(n.op, gx, y, n.op, 2, col);
    const ordered = (L.kind === 'node' && R.kind === 'node' && L.y > R.y) ? [R, L] : [L, R];
    ordered.forEach((ch, idx) => {
      if (ch.kind === 'rail') {
        busTaps.push({ railKey: ch.rail.key, railX: ch.rail.x, toNode: g, toPin: idx });
      } else {
        gateWires.push({ fromNode: ch.node, toNode: g, toPin: idx });
      }
    });
    const res = { kind: 'node', node: g, y };
    if (placedByKey) placedByKey.set(exprKey(n), res);
    return res;
  }

  const outX = firstGateX + maxDepth * colStepX + 20;
  let nextOutY = invRowY + 50;
  for (const item of trees) {
    const drv = placeP(item.tree);
    const oy = Math.max(nextOutY, drv.kind === 'node' ? drv.y + 5 : nextOutY);
    nextOutY = oy + 78;
    const outNode = addPNode('OUTPUT', outX, oy, item.outObj.label, 1, maxDepth);
    if (drv.kind === 'rail') {
      busTaps.push({ railKey: drv.rail.key, railX: drv.rail.x, toNode: outNode, toPin: 0 });
    } else {
      gateWires.push({ fromNode: drv.node, toNode: outNode, toPin: 0 });
    }
  }

  // Compute canvas bounds & bottom of vertical bus rails
  let maxX = outX + 145;
  let maxY = 260;
  for (const n of pNodes) {
    const d = getNodeDims(n);
    maxX = Math.max(maxX, n.x + d.w + 54);
    maxY = Math.max(maxY, n.y + d.h + 48);
  }
  const railBottomY = maxY - 24;

  // Precompute non-overlapping vertical routing channels per destination column
  const wiresByDestCol = new Map();
  gateWires.forEach((w, idx) => {
    const p1 = getPinPos(w.fromNode, true, 0);
    const p2 = getPinPos(w.toNode, false, w.toPin);
    const destCol = w.toNode.col;
    if (!wiresByDestCol.has(destCol)) wiresByDestCol.set(destCol, []);
    wiresByDestCol.get(destCol).push({ w, idx, p1, p2 });
  });

  const wireTurnX = new Map();
  for (const [destCol, group] of wiresByDestCol.entries()) {
    // Sort wires top-to-bottom to minimize crossings
    group.sort((u, v) => (u.p1.y + u.p2.y) - (v.p1.y + v.p2.y) || u.p2.y - v.p2.y);
    const destX = group[0].p2.x;
    const maxLeft = Math.max(...group.map(g => g.p1.x)) + 16;
    const rightBound = destX - 16;
    const avail = Math.max(16, rightBound - maxLeft);
    const count = group.length;
    const step = count > 1 ? Math.min(12, avail / (count - 1)) : 0;
    const startX = rightBound - step * (count - 1);
    group.forEach((item, rank) => {
      wireTurnX.set(item.idx, Math.round(startX + rank * step));
    });
  }

  // Count fan-out per source node so multi-branch outputs show crisp junction dots
  const srcFanoutCount = new Map();
  for (const w of gateWires) {
    srcFanoutCount.set(w.fromNode.id, (srcFanoutCount.get(w.fromNode.id) || 0) + 1);
  }

  // Precompute upstream dependency cones for every node (for hover-to-trace highlighting)
  const incomingWiresByNode = new Map();
  gateWires.forEach((w, idx) => {
    if (!incomingWiresByNode.has(w.toNode.id)) incomingWiresByNode.set(w.toNode.id, []);
    incomingWiresByNode.get(w.toNode.id).push({ idx, fromId: w.fromNode.id });
  });
  const incomingTapsByNode = new Map();
  busTaps.forEach((tap, idx) => {
    if (!incomingTapsByNode.has(tap.toNode.id)) incomingTapsByNode.set(tap.toNode.id, []);
    incomingTapsByNode.get(tap.toNode.id).push({ idx, railKey: tap.railKey });
  });

  const upstreamCones = new Map();
  for (const startNode of pNodes) {
    const upNodes = new Set([startNode.id]);
    const upWires = new Set();
    const upTaps = new Set();
    const upRails = new Set();
    const stack = [startNode.id];

    while (stack.length) {
      const curId = stack.pop();
      for (const item of (incomingWiresByNode.get(curId) || [])) {
        upWires.add(item.idx);
        if (!upNodes.has(item.fromId)) {
          upNodes.add(item.fromId);
          stack.push(item.fromId);
        }
      }
      for (const tap of (incomingTapsByNode.get(curId) || [])) {
        upTaps.add(tap.idx);
        upRails.add(tap.railKey);
        if (tap.railKey.endsWith('_1')) {
          upRails.add(tap.railKey.replace('_1', '_0'));
        }
      }
    }
    upstreamCones.set(startNode.id, { upNodes, upWires, upTaps, upRails });
  }

  // Evaluate live 0/1 signal values across the minimized schematic DAG
  const inBits = getMinInputBits(a);
  const railVals = new Map();
  a.varNames.forEach((_, idx) => {
    const b = inBits[idx] ? 1 : 0;
    railVals.set(`${idx}_0`, b);
    railVals.set(`${idx}_1`, b ? 0 : 1);
  });

  const pNodeById = new Map(pNodes.map(n => [n.id, n]));
  const pInPins = new Map();
  for (const tap of busTaps) {
    if (!pInPins.has(tap.toNode.id)) pInPins.set(tap.toNode.id, new Map());
    pInPins.get(tap.toNode.id).set(tap.toPin, { kind: 'rail', railKey: tap.railKey });
  }
  for (const w of gateWires) {
    if (!pInPins.has(w.toNode.id)) pInPins.set(w.toNode.id, new Map());
    pInPins.get(w.toNode.id).set(w.toPin, { kind: 'node', fromId: w.fromNode.id });
  }

  const pNodeVals = new Map();
  const evalPNode = (nid) => {
    if (pNodeVals.has(nid)) return pNodeVals.get(nid);
    const n = pNodeById.get(nid);
    if (!n) return 0;
    if (n.type === 'CONST') {
      const v = Number(n.label) ? 1 : 0;
      pNodeVals.set(nid, v);
      return v;
    }
    const pinMap = pInPins.get(nid) || new Map();
    const nIn = getNodeInCount(n);
    const ins = [];
    for (let p = 0; p < nIn; p++) {
      const src = pinMap.get(p);
      if (!src) ins.push(0);
      else if (src.kind === 'rail') ins.push(railVals.get(src.railKey) ? 1 : 0);
      else ins.push(evalPNode(src.fromId));
    }
    const v = n.type === 'OUTPUT' ? (ins[0] ? 1 : 0) : evalGateLogic(n.type, ins);
    pNodeVals.set(nid, v);
    return v;
  };
  for (const n of pNodes) evalPNode(n.id);

  let svg = '';

  // Draw textbook vertical input & inverted-input bus rails with clickable 0/1 toggles
  a.varNames.forEach((v, idx) => {
    const mainRail = rails.get(`${idx}_0`);
    const invRail = rails.get(`${idx}_1`);
    const mainHigh = railVals.get(`${idx}_0`) === 1;
    const mainColor = mainHigh ? 'var(--wire-1)' : 'var(--wire-0)';
    const mainWidth = mainHigh ? 2.4 : 1.9;
    const badgeStroke = mainHigh ? 'var(--wire-1)' : 'var(--accent)';
    const badgeFill = mainHigh ? 'var(--wire-1-bg)' : 'var(--gate-fill)';

    // Clickable input toggle badge at top of vertical rail
    svg += `<g class="min-el min-rail" data-rail="${idx}_0">
      <line x1="${mainRail.x}" y1="52" x2="${mainRail.x}" y2="${railBottomY}" stroke="${mainColor}" stroke-width="${mainWidth}"/>
      <g class="min-rail-toggle" data-toggle-min-var="${idx}" style="cursor:pointer;pointer-events:all;">
        <title>Click to toggle ${esc(v)} (0 / 1)</title>
        <rect x="${mainRail.x - 17}" y="14" width="34" height="38" rx="6" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="2"/>
        <text x="${mainRail.x}" y="29" text-anchor="middle" font-family="monospace" font-size="11.5" font-weight="800" fill="${mainHigh ? 'var(--wire-1)' : 'var(--accent)'}">${esc(v)}</text>
        <text x="${mainRail.x}" y="45" text-anchor="middle" font-family="monospace" font-size="12" font-weight="800" fill="${mainHigh ? 'var(--wire-1)' : 'var(--text-secondary)'}">${mainHigh ? '1' : '0'}</text>
      </g>
    </g>`;

    if (invRail) {
      const invHigh = railVals.get(`${idx}_1`) === 1;
      const invColor = invHigh ? 'var(--wire-1)' : 'var(--wire-0)';
      const invWidth = invHigh ? 2.4 : 1.9;
      // Horizontal tap from main rail into a compact textbook inverter triangle + bubble feeding the inverted rail
      svg += `<g class="min-el min-rail" data-rail="${idx}_1">
        <circle cx="${mainRail.x}" cy="${railTopY + 10}" r="3.2" fill="${mainColor}"/>
        <path d="M ${mainRail.x} ${railTopY + 10} L ${invRail.x} ${railTopY + 10} L ${invRail.x} ${invRowY - 12}" fill="none" stroke="${mainColor}" stroke-width="${mainHigh ? 2.2 : 1.8}"/>
        <polygon points="${invRail.x - 10},${invRowY - 12} ${invRail.x + 10},${invRowY - 12} ${invRail.x},${invRowY + 8}" fill="var(--gate-fill)" stroke="var(--gate-stroke)" stroke-width="1.8" stroke-linejoin="round"/>
        <circle cx="${invRail.x}" cy="${invRowY + 11.5}" r="3.5" fill="var(--gate-fill)" stroke="${invColor}" stroke-width="1.8"/>
        <line x1="${invRail.x}" y1="${invRowY + 15}" x2="${invRail.x}" y2="${railBottomY}" stroke="${invColor}" stroke-width="${invWidth}"/>
        <text x="${invRail.x}" y="38" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" fill="${invHigh ? 'var(--wire-1)' : 'var(--text-secondary)'}">${esc(v)}'</text>
      </g>`;
    }
  });

  // Draw straight horizontal bus taps with live signal coloring & crisp textbook solder dots
  busTaps.forEach((tap, idx) => {
    const p2 = getPinPos(tap.toNode, false, tap.toPin);
    const high = railVals.get(tap.railKey) === 1;
    const stroke = high ? 'var(--wire-1)' : 'var(--wire-0)';
    const width = high ? '2.5' : '1.9';
    svg += `<g class="min-el min-tap" data-tap-idx="${idx}" data-base-stroke="${stroke}" data-base-width="${width}">
      <line class="min-tap-line" x1="${tap.railX}" y1="${p2.y}" x2="${p2.x}" y2="${p2.y}" stroke="${stroke}" stroke-width="${width}"/>
      <circle class="min-tap-dot" cx="${tap.railX}" cy="${p2.y}" r="3.4" fill="${stroke}"/>
    </g>`;
  });

  // Draw inter-stage orthogonal wires using dedicated per-corridor vertical channels
  gateWires.forEach((w, idx) => {
    const p1 = getPinPos(w.fromNode, true, 0);
    const p2 = getPinPos(w.toNode, false, w.toPin);
    const midX = wireTurnX.get(idx) ?? Math.round((p1.x + p2.x) / 2);
    const d = `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`;
    const hasFanout = (srcFanoutCount.get(w.fromNode.id) || 0) >= 2;
    const high = pNodeVals.get(w.fromNode.id) === 1;
    const stroke = high ? 'var(--wire-1)' : 'var(--wire-0)';
    const width = high ? '2.5' : '1.9';
    svg += `<g class="min-el min-wire" data-wire-idx="${idx}" data-base-stroke="${stroke}" data-base-width="${width}">
      <path class="min-wire-path" d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>
      ${hasFanout ? `<circle class="min-wire-dot" cx="${midX}" cy="${p1.y}" r="3.1" fill="${stroke}"/>` : ''}
    </g>`;
  });

  // Draw all gates, constants, and live output LEDs
  for (const n of pNodes) {
    const d = getNodeDims(n);
    if (n.type === 'OUTPUT') {
      const outHigh = pNodeVals.get(n.id) === 1;
      svg += `<g class="min-el min-node" data-node-id="${n.id}" transform="translate(${n.x},${n.y})" style="cursor:pointer;pointer-events:all;">
        <rect width="${d.w}" height="${d.h}" rx="7" fill="var(--gate-fill)" stroke="${outHigh ? 'var(--wire-1)' : 'var(--gate-stroke)'}" stroke-width="2"/>
        <circle cx="18" cy="${d.h / 2}" r="11" fill="${outHigh ? '#f59e0b' : 'var(--bg-elevated)'}" stroke="${outHigh ? '#d97706' : 'var(--border-strong)'}" stroke-width="2"/>
        <text x="18" y="${d.h / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="11" font-weight="800" fill="${outHigh ? '#0f172a' : 'var(--text-muted)'}">${outHigh ? '1' : '0'}</text>
        <text x="${d.w - 9}" y="${d.h / 2 + 4}" text-anchor="end" font-family="monospace" font-size="11.5" font-weight="700" fill="var(--gate-text)">${esc(n.label)}</text>
      </g>`;
    } else if (n.type === 'CONST') {
      const constHigh = pNodeVals.get(n.id) === 1;
      svg += `<g class="min-el min-node" data-node-id="${n.id}" transform="translate(${n.x},${n.y})" style="cursor:pointer;pointer-events:all;">
        <rect width="${d.w}" height="${d.h}" rx="7" fill="var(--gate-fill)" stroke="${constHigh ? 'var(--wire-1)' : 'var(--wire-0)'}" stroke-width="2"/>
        <text x="${d.w / 2}" y="${d.h / 2 + 4.5}" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="var(--gate-text)">${esc(n.label)}</text>
      </g>`;
    } else {
      svg += `<g class="min-el min-node" data-node-id="${n.id}" transform="translate(${n.x},${n.y})" style="cursor:pointer;pointer-events:all;">
        <rect x="0" y="0" width="${d.w}" height="${d.h}" fill="transparent" pointer-events="all"/>
        ${gateShapeSvg(n.type, d.w, d.h, getNodeInCount(n))}
      </g>`;
    }
  }

  svgEl.setAttribute('width', maxX);
  svgEl.setAttribute('height', maxY);
  svgEl.innerHTML = svg;

  // Bind clickable A–D input rail badges (prevent viewport pan on pointer/mouse down)
  svgEl.querySelectorAll('.min-rail-toggle').forEach(el => {
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('mousedown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMinInputBit(Number(el.dataset.toggleMinVar));
    });
  });

  // Interactive hover-to-trace upstream fan-in cone
  const allRails = Array.from(svgEl.querySelectorAll('.min-rail'));
  const allTaps = Array.from(svgEl.querySelectorAll('.min-tap'));
  const allWires = Array.from(svgEl.querySelectorAll('.min-wire'));
  const allNodes = Array.from(svgEl.querySelectorAll('.min-node'));

  const clearTrace = () => {
    allRails.forEach(el => { el.style.opacity = '1'; });
    allTaps.forEach(el => {
      el.style.opacity = '1';
      const bs = el.dataset.baseStroke || 'var(--wire-0)';
      const bw = el.dataset.baseWidth || '1.9';
      const ln = el.querySelector('.min-tap-line');
      const dt = el.querySelector('.min-tap-dot');
      if (ln) { ln.setAttribute('stroke', bs); ln.setAttribute('stroke-width', bw); }
      if (dt) { dt.setAttribute('fill', bs); }
    });
    allWires.forEach(el => {
      el.style.opacity = '1';
      const bs = el.dataset.baseStroke || 'var(--wire-0)';
      const bw = el.dataset.baseWidth || '1.9';
      const pt = el.querySelector('.min-wire-path');
      const dt = el.querySelector('.min-wire-dot');
      if (pt) { pt.setAttribute('stroke', bs); pt.setAttribute('stroke-width', bw); }
      if (dt) { dt.setAttribute('fill', bs); }
    });
    allNodes.forEach(el => { el.style.opacity = '1'; });
  };

  allNodes.forEach(nodeEl => {
    const nid = Number(nodeEl.dataset.nodeId);
    nodeEl.addEventListener('mouseenter', () => {
      const cone = upstreamCones.get(nid);
      if (!cone) return;
      allRails.forEach(el => {
        el.style.opacity = cone.upRails.has(el.dataset.rail) ? '1' : '0.16';
      });
      allTaps.forEach(el => {
        const hot = cone.upTaps.has(Number(el.dataset.tapIdx));
        const bs = el.dataset.baseStroke || 'var(--wire-0)';
        const bw = el.dataset.baseWidth || '1.9';
        el.style.opacity = hot ? '1' : '0.14';
        const ln = el.querySelector('.min-tap-line');
        const dt = el.querySelector('.min-tap-dot');
        if (ln) {
          ln.setAttribute('stroke', hot ? 'var(--accent)' : bs);
          ln.setAttribute('stroke-width', hot ? '2.7' : bw);
        }
        if (dt) {
          dt.setAttribute('fill', hot ? 'var(--accent)' : bs);
        }
      });
      allWires.forEach(el => {
        const hot = cone.upWires.has(Number(el.dataset.wireIdx));
        const bs = el.dataset.baseStroke || 'var(--wire-0)';
        const bw = el.dataset.baseWidth || '1.9';
        el.style.opacity = hot ? '1' : '0.14';
        const pt = el.querySelector('.min-wire-path');
        const dt = el.querySelector('.min-wire-dot');
        if (pt) {
          pt.setAttribute('stroke', hot ? 'var(--accent)' : bs);
          pt.setAttribute('stroke-width', hot ? '2.8' : bw);
        }
        if (dt) {
          dt.setAttribute('fill', hot ? 'var(--accent)' : bs);
        }
      });
      allNodes.forEach(el => {
        el.style.opacity = cone.upNodes.has(Number(el.dataset.nodeId)) ? '1' : '0.16';
      });
    });
    nodeEl.addEventListener('mouseleave', clearTrace);
  });
  svgEl.onmouseleave = clearTrace;
}


export function renderVhdlControls() {
  const subbar = document.getElementById('vhdlSubbar');
  const optsHost = document.getElementById('vhdlSubOpts');
  if (!subbar || !optsHost) return;

  subbar.classList.toggle('hidden', state.vhdlTab !== 'design');

  document.querySelectorAll('[data-vhdl-arch]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.vhdlArch === state.vhdlArch);
  });

  if (state.vhdlArch === 'dataflow') {
    optsHost.innerHTML = `<div class="segmented" title="Dataflow assignment syntax">
      <button class="seg-btn mono ${state.vhdlDataflowMode === 'bool' ? 'active' : ''}" data-vhdl-df="bool">Boolean (&lt;=)</button>
      <button class="seg-btn mono ${state.vhdlDataflowMode === 'when' ? 'active' : ''}" data-vhdl-df="when">when / else</button>
      <button class="seg-btn mono ${state.vhdlDataflowMode === 'with' ? 'active' : ''}" data-vhdl-df="with">with / select</button>
    </div>`;
    optsHost.querySelectorAll('[data-vhdl-df]').forEach(b => {
      b.addEventListener('click', () => {
        state.vhdlDataflowMode = b.dataset.vhdlDf;
        renderVhdlPanel();
      });
    });
  } else if (state.vhdlArch === 'behavioral') {
    optsHost.innerHTML = `<div class="segmented" title="Behavioral process statement style">
      <button class="seg-btn mono ${state.vhdlBehavMode === 'if' ? 'active' : ''}" data-vhdl-bh="if">if / else</button>
      <button class="seg-btn mono ${state.vhdlBehavMode === 'case' ? 'active' : ''}" data-vhdl-bh="case">case / when</button>
    </div>`;
    optsHost.querySelectorAll('[data-vhdl-bh]').forEach(b => {
      b.addEventListener('click', () => {
        state.vhdlBehavMode = b.dataset.vhdlBh;
        renderVhdlPanel();
      });
    });
  } else {
    optsHost.innerHTML = `<div class="segmented" title="Select which circuit to wire structurally">
      <button class="seg-btn ${state.vhdlStructSource === 'minimized' ? 'active' : ''}" data-vhdl-st="minimized">Minimized</button>
      <button class="seg-btn ${state.vhdlStructSource === 'board' ? 'active' : ''}" data-vhdl-st="board">Board Circuit</button>
    </div>`;
    optsHost.querySelectorAll('[data-vhdl-st]').forEach(b => {
      b.addEventListener('click', () => {
        state.vhdlStructSource = b.dataset.vhdlSt;
        renderVhdlPanel();
      });
    });
  }
}

export function renderVhdlPanel() {
  renderVhdlControls();
  const a = state.analysis;
  const pre = document.getElementById('vhdlCodePre');
  if (!pre) return;

  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    state.vhdlRaw.design = '-- Add 1 to 4 inputs and at least one output to generate VHDL.';
    state.vhdlRaw.tb = '-- Add 1 to 4 inputs and at least one output to generate a testbench.';
  } else {
    state.vhdlRaw.design = generateVhdlDesign(a, state);
    state.vhdlRaw.tb = generateVhdlTestbench(a, state);
  }

  const activeCode = state.vhdlTab === 'design' ? state.vhdlRaw.design : state.vhdlRaw.tb;
  pre.innerHTML = highlightVhdl(activeCode);
}


export function stopWavePlayback() {
  if (state.waveTimer) {
    clearInterval(state.waveTimer);
    state.waveTimer = null;
  }
  const btn = document.getElementById('btnWavePlay');
  if (btn) btn.textContent = '▶ Play';
}

export function simulateUnitDelayWaveforms(a, rowOrder) {
  const nVars = a.varNames.length;
  const cycles = rowOrder.length;
  const nodeMap = new Map(state.nodes.map(n => [n.id, n]));
  const inWires = new Map();
  for (const w of state.wires) {
    if (!inWires.has(w.to)) inWires.set(w.to, new Map());
    inWires.get(w.to).set(w.toPin, w.from);
  }
  const gateNodes = state.nodes.filter(n => !['INPUT', 'OUTPUT', '7SEG', 'CONST'].includes(n.type));
  const subSteps = Math.min(20, Math.max(10, gateNodes.length + 2));

  const readOutputs = (valMap) => a.outputs.map(o => {
    const pinMap = inWires.get(o.nodeId) || new Map();
    const pinIdx = o.segIdx === -1 ? 0 : o.segIdx;
    const srcId = pinMap.get(pinIdx);
    return srcId !== undefined && valMap.get(srcId) === 1 ? 1 : 0;
  });

  const makeOverrides = (rowIdx) => {
    const ov = new Map();
    for (let v = 0; v < nVars; v++) {
      ov.set(a.inputNodes[v].id, (rowIdx >> (nVars - 1 - v)) & 1);
    }
    return ov;
  };

  // Initialize cycle 0 in steady state (no bogus startup transients)
  const ev0 = evaluateCircuit(makeOverrides(rowOrder[0]));
  const curVals = new Map();
  for (const n of state.nodes) {
    if (n.type === 'CONST') curVals.set(n.id, n.value ? 1 : 0);
    else curVals.set(n.id, ev0.vals.get(n.id) === 1 ? 1 : 0);
  }

  const outTimelines = a.outputs.map(() => []);
  const hazards = [];
  const hazardMap = new Map();

  let prevFinal = readOutputs(curVals);
  a.outputs.forEach((_, oi) => {
    outTimelines[oi].push(new Array(subSteps).fill(prevFinal[oi]));
  });

  for (let c = 1; c < cycles; c++) {
    const rIdx = rowOrder[c];
    // Inputs switch immediately at start of cycle c; gates keep previous settled outputs for 1 unit tick
    for (let v = 0; v < nVars; v++) {
      curVals.set(a.inputNodes[v].id, (rIdx >> (nVars - 1 - v)) & 1);
    }

    const cycleSamples = a.outputs.map(() => []);
    for (let s = 0; s < subSteps; s++) {
      const snapOuts = readOutputs(curVals);
      snapOuts.forEach((val, oi) => cycleSamples[oi].push(val));

      const nextGateVals = new Map();
      for (const g of gateNodes) {
        const pinMap = inWires.get(g.id) || new Map();
        const nIn = getNodeInCount(g);
        const ins = [];
        for (let p = 0; p < nIn; p++) {
          const srcId = pinMap.get(p);
          ins.push(srcId !== undefined ? (curVals.get(srcId) === 1 ? 1 : 0) : 0);
        }
        nextGateVals.set(g.id, evalGateLogic(g.type, ins));
      }
      for (const [gid, gv] of nextGateVals.entries()) {
        curVals.set(gid, gv);
      }
    }

    const endOuts = readOutputs(curVals);
    a.outputs.forEach((_, oi) => {
      const samples = cycleSamples[oi];
      outTimelines[oi].push(samples);

      const startVal = prevFinal[oi];
      const endVal = samples[samples.length - 1];
      let transitions = 0;
      let last = startVal;
      for (let s = 0; s < samples.length; s++) {
        if (samples[s] !== last) {
          transitions++;
          last = samples[s];
        }
      }
      let kind = null;
      if (startVal === 1 && endVal === 1 && samples.includes(0)) kind = 'static-1';
      else if (startVal === 0 && endVal === 0 && samples.includes(1)) kind = 'static-0';
      else if (startVal !== endVal && transitions >= 3) kind = 'dynamic';

      if (kind) {
        const rec = { cycle: c, outIdx: oi, kind, samples };
        hazards.push(rec);
        hazardMap.set(`${oi}:${c}`, rec);
      }
    });
    prevFinal = endOuts;
  }

  return { subSteps, outTimelines, hazards, hazardMap };
}

export function buildWaveformData(a) {
  const nVars = a.varNames.length;
  const cycles = 1 << nVars;
  const rowOrder = [];
  for (let c = 0; c < cycles; c++) {
    rowOrder.push(c);
  }

  const inTracks = [];
  for (let v = 0; v < nVars; v++) {
    const arr = [];
    for (let c = 0; c < cycles; c++) {
      const r = rowOrder[c];
      arr.push((r >> (nVars - 1 - v)) & 1);
    }
    inTracks.push(arr);
  }

  const outTracks = a.outputs.map(() => []);
  for (let c = 0; c < cycles; c++) {
    const r = rowOrder[c];
    for (let oi = 0; oi < a.outputs.length; oi++) {
      outTracks[oi].push(normalizeBitVal(a.outputs[oi].values[r]));
    }
  }

  const canDelay = state.appMode === 'circuit' && a.inputNodes && a.inputNodes.length === nVars;
  const delayActive = Boolean(state.waveDelayMode && canDelay);
  const delayUnavailable = Boolean(state.waveDelayMode && !canDelay);
  const sim = delayActive ? simulateUnitDelayWaveforms(a, rowOrder) : null;

  return { cycles, rowOrder, inTracks, outTracks, delayActive, delayUnavailable, sim };
}

export function applyWaveCycleToBoard(cycleIdx) {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0) return;
  const wf = buildWaveformData(a);
  const c = ((cycleIdx % wf.cycles) + wf.cycles) % wf.cycles;
  state.waveCursor = c;

  if (state.appMode === 'circuit' && a.inputNodes.length === a.varNames.length) {
    for (let v = 0; v < a.varNames.length; v++) {
      a.inputNodes[v].value = wf.inTracks[v][c] ? 1 : 0;
    }
    renderCircuitBoard();
    renderTruthTablePanel();
    if (state.leftTab === 'min') renderMinimizedPanel();
  }
  renderWaveformPanel();
}

export function renderWaveformPanel() {
  const a = state.analysis;
  const host = document.getElementById('waveCanvasHost');
  const infoEl = document.getElementById('waveCursorInfo');
  const hintEl = document.getElementById('waveHint');
  const hazardBadge = document.getElementById('waveHazardBadge');
  if (!host) return;

  // Keep control active states in sync
  const bIdeal = document.getElementById('btnWaveIdeal');
  const bDelay = document.getElementById('btnWaveDelay');
  if (bIdeal && bDelay) {
    bIdeal.classList.toggle('active', !state.waveDelayMode);
    bDelay.classList.toggle('active', state.waveDelayMode);
  }

  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    stopWavePlayback();
    if (hazardBadge) hazardBadge.classList.add('hidden');
    host.innerHTML = `<div style="padding:28px;color:var(--text-muted);text-align:center;">
      ${a && a.tooManyVars
        ? 'Waveform Generator supports 1 to 4 inputs (A–D).'
        : 'Place at least one INPUT and OUTPUT (or 7-SEG) part on the Circuit Board to view live waveforms.'}
    </div>`;
    if (infoEl) infoEl.textContent = 'No signals';
    return;
  }

  const wf = buildWaveformData(a);
  if (state.waveCursor >= wf.cycles) state.waveCursor = 0;

  if (hazardBadge) {
    if (wf.delayActive && wf.sim) {
      const hzCount = wf.sim.hazards.length;
      hazardBadge.classList.remove('hidden');
      if (hzCount > 0) {
        hazardBadge.textContent = `${hzCount} hazard${hzCount === 1 ? '' : 's'}`;
        hazardBadge.style.background = 'var(--danger-soft)';
        hazardBadge.style.color = 'var(--danger)';
        hazardBadge.style.borderColor = 'rgba(220, 38, 38, 0.35)';
      } else {
        hazardBadge.textContent = 'Glitch-free';
        hazardBadge.style.background = 'var(--wire-1-bg)';
        hazardBadge.style.color = 'var(--wire-1)';
        hazardBadge.style.borderColor = 'rgba(4, 120, 87, 0.28)';
      }
    } else {
      hazardBadge.classList.add('hidden');
    }
  }

  const labelW = 82;
  const stepW = wf.cycles <= 4 ? 72 : (wf.cycles <= 8 ? 54 : 44);
  const topH = 28;
  const rowH = 38;
  const waveHiOff = 8;
  const waveLoOff = 29;
  const totalWaveW = wf.cycles * stepW;
  const totalRows = a.varNames.length + a.outputs.length;
  const svgW = labelW + totalWaveW + 16;
  const svgH = topH + totalRows * rowH + 14;

  let svg = `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display:block;user-select:none;">`;

  const curX = labelW + state.waveCursor * stepW;
  svg += `<rect x="${curX}" y="${topH}" width="${stepW}" height="${totalRows * rowH}" fill="var(--accent-soft)" opacity="0.55"/>`;

  svg += `<line x1="0" y1="${topH}" x2="${svgW}" y2="${topH}" stroke="var(--border-strong)" stroke-width="1.5"/>`;
  for (let c = 0; c <= wf.cycles; c++) {
    const x = labelW + c * stepW;
    svg += `<line x1="${x}" y1="${topH}" x2="${x}" y2="${topH + totalRows * rowH}" stroke="var(--border-strong)" stroke-width="1.05" stroke-opacity="${c === 0 ? '1' : '0.68'}" stroke-dasharray="${c === 0 ? 'none' : '3 3'}"/>`;
    if (c < wf.cycles) {
      svg += `<text x="${x + 4}" y="18" font-size="10" font-weight="600" fill="var(--text-muted)" font-family="monospace">${c * 10}ns</text>`;
    } else {
      svg += `<text x="${x - 2}" y="18" text-anchor="end" font-size="9.5" font-weight="600" fill="var(--text-muted)" font-family="monospace">${c * 10}ns</text>`;
    }
  }

  function drawTrack(rowIndex, name, tagText, bits, isInput, outIdx = -1) {
    const y0 = topH + rowIndex * rowH;
    const yHi = y0 + waveHiOff;
    const yLo = y0 + waveLoOff;
    const stroke = isInput ? 'var(--accent)' : 'var(--wire-1)';
    const fill = isInput ? 'var(--accent-soft)' : 'var(--wire-1-bg)';
    const useDelay = !isInput && wf.delayActive && wf.sim && outIdx >= 0;
    const isInOutSplit = isInput && rowIndex === a.varNames.length - 1;

    svg += `<line x1="0" y1="${y0 + rowH}" x2="${svgW}" y2="${y0 + rowH}" stroke="var(--border-strong)" stroke-width="${isInOutSplit ? '1.6' : '1.1'}" stroke-opacity="${isInOutSplit ? '1' : '0.82'}"/>`;
    svg += `<rect x="0" y="${y0 + 1}" width="${labelW - 2}" height="${rowH - 2}" fill="var(--bg-elevated)"/>`;
    svg += `<text x="10" y="${y0 + 17}" font-size="12" font-weight="700" fill="${stroke}" font-family="monospace">${esc(name)}</text>`;
    svg += `<text x="10" y="${y0 + 30}" font-size="9.5" font-weight="600" fill="var(--text-muted)" font-family="monospace">${esc(tagText)}</text>`;

    let pathD = '';
    let prevY = null;
    let hazardPaths = '';
    let hazardMarkers = '';

    for (let c = 0; c < wf.cycles; c++) {
      const xStart = labelW + c * stepW;
      const xEnd = xStart + stepW;

      if (useDelay) {
        const samples = wf.sim.outTimelines[outIdx][c];
        const subSteps = samples.length;
        const hz = wf.sim.hazardMap.get(`${outIdx}:${c}`);
        if (hz) {
          svg += `<rect x="${xStart}" y="${y0 + 1}" width="${stepW}" height="${rowH - 2}" fill="var(--danger-soft)" opacity="0.9"/>`;
        }
        let hzD = '';
        let hzPrevY = prevY;
        for (let s = 0; s < subSteps; s++) {
          const sx0 = xStart + (s / subSteps) * stepW;
          const sx1 = xStart + ((s + 1) / subSteps) * stepW;
          const val = samples[s] ? 1 : 0;
          const y = val ? yHi : yLo;
          if (val && !hz) {
            svg += `<rect x="${sx0.toFixed(1)}" y="${yHi}" width="${(sx1 - sx0).toFixed(1)}" height="${yLo - yHi}" fill="${fill}" opacity="0.65"/>`;
          }
          if (prevY === null) {
            pathD += (pathD ? ' ' : '') + `M ${sx0.toFixed(1)} ${y} L ${sx1.toFixed(1)} ${y}`;
          } else {
            if (y !== prevY) pathD += ` L ${sx0.toFixed(1)} ${y}`;
            pathD += ` L ${sx1.toFixed(1)} ${y}`;
          }
          if (hz) {
            if (hzPrevY === null) {
              hzD = `M ${sx0.toFixed(1)} ${y} L ${sx1.toFixed(1)} ${y}`;
            } else {
              if (y !== hzPrevY) hzD += ` L ${sx0.toFixed(1)} ${y}`;
              hzD += ` L ${sx1.toFixed(1)} ${y}`;
            }
            hzPrevY = y;
          }
          prevY = y;
        }
        const settled = samples[subSteps - 1] ? 1 : 0;
        svg += `<text x="${xStart + stepW / 2}" y="${y0 + 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${hz ? 'var(--danger)' : (settled ? stroke : 'var(--text-muted)')}" font-family="monospace" style="pointer-events:none;">${settled}</text>`;
        if (hz) {
          const hzLabel = hz.kind === 'static-1' ? 'Static-1 hazard' : (hz.kind === 'static-0' ? 'Static-0 hazard' : 'Dynamic hazard');
          hazardPaths += `<path d="${hzD}" fill="none" stroke="var(--danger)" stroke-width="2.6" stroke-linejoin="miter" style="pointer-events:none;"/>`;
          hazardMarkers += `<circle cx="${xStart + stepW / 2}" cy="${y0 + 6}" r="3.2" fill="var(--danger)" style="pointer-events:none;"/>`;
          svg += `<rect class="wave-hit-cell" data-wave-probe="${c}" x="${xStart}" y="${y0}" width="${stepW}" height="${rowH}" fill="transparent">
            <title>${esc(hzLabel)} at t=${c * 10}ns • Click to probe</title>
          </rect>`;
        } else {
          svg += `<rect class="wave-hit-cell" data-wave-probe="${c}" x="${xStart}" y="${y0}" width="${stepW}" height="${rowH}" fill="transparent">
            <title>Click to probe t=${c * 10}ns on Circuit Board</title>
          </rect>`;
        }
        continue;
      }

      const rawVal = normalizeBitVal(bits[c]);

      if (rawVal === 'X') {
        prevY = null;
        svg += `<rect x="${xStart}" y="${yHi}" width="${stepW}" height="${yLo - yHi}" fill="var(--edit-soft)" opacity="0.85"/>`;
        svg += `<line x1="${xStart}" y1="${yHi}" x2="${xEnd}" y2="${yHi}" stroke="var(--edit-color)" stroke-width="1.8" stroke-dasharray="4 3" style="pointer-events:none;"/>`;
        svg += `<line x1="${xStart}" y1="${yLo}" x2="${xEnd}" y2="${yLo}" stroke="var(--edit-color)" stroke-width="1.8" stroke-dasharray="4 3" style="pointer-events:none;"/>`;
        svg += `<text x="${xStart + stepW / 2}" y="${y0 + 22}" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--edit-color)" font-family="monospace" style="pointer-events:none;">X</text>`;
      } else {
        const val = rawVal ? 1 : 0;
        const y = val ? yHi : yLo;

        if (val) {
          svg += `<rect x="${xStart}" y="${yHi}" width="${stepW}" height="${yLo - yHi}" fill="${fill}" opacity="0.65"/>`;
        }

        if (prevY === null) {
          pathD += (pathD ? ' ' : '') + `M ${xStart} ${y} L ${xEnd} ${y}`;
        } else {
          if (y !== prevY) pathD += ` L ${xStart} ${y}`;
          pathD += ` L ${xEnd} ${y}`;
        }
        prevY = y;

        svg += `<text x="${xStart + stepW / 2}" y="${y0 + 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${val ? stroke : 'var(--text-muted)'}" font-family="monospace" style="pointer-events:none;">${val}</text>`;
      }

      svg += `<rect class="wave-hit-cell" data-wave-probe="${c}" x="${xStart}" y="${y0}" width="${stepW}" height="${rowH}" fill="transparent">
        <title>Click to probe t=${c * 10}ns on Circuit Board</title>
      </rect>`;
    }

    if (pathD) {
      svg += `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="miter" style="pointer-events:none;"/>`;
    }
    if (hazardPaths) svg += hazardPaths;
    if (hazardMarkers) svg += hazardMarkers;
  }

  a.varNames.forEach((vName, vIdx) => {
    drawTrack(vIdx, vName, 'IN', wf.inTracks[vIdx], true, -1);
  });
  a.outputs.forEach((outObj, oIdx) => {
    drawTrack(a.varNames.length + oIdx, outObj.label, 'OUT', wf.outTracks[oIdx], false, oIdx);
  });

  svg += `<line x1="${labelW}" y1="0" x2="${labelW}" y2="${svgH}" stroke="var(--border-strong)" stroke-width="1.2"/>`;
  svg += `<line x1="${curX}" y1="${topH}" x2="${curX}" y2="${topH + totalRows * rowH}" stroke="var(--edit-color)" stroke-width="2" style="pointer-events:none;"/>`;
  svg += `</svg>`;

  host.innerHTML = svg;

  if (infoEl) {
    const inHtml = a.varNames.map((v, i) => `${esc(v)}=${wf.inTracks[i][state.waveCursor]}`).join(' ');
    const outHtml = a.outputs.slice(0, 4).map((o, i) => {
      const ov = wf.outTracks[i][state.waveCursor];
      const oc = ov === 'X' ? 'var(--edit-color)' : 'var(--wire-1)';
      return `<span style="color:${oc};">${esc(o.label)}=${ov}</span>`;
    }).join(' ');
    const moreHtml = a.outputs.length > 4 ? `<span style="color:var(--text-muted);"> …</span>` : '';
    infoEl.innerHTML = `<span style="color:var(--text-secondary);">t=${state.waveCursor * 10}ns</span><span style="color:var(--text-muted);"> | </span><span style="color:var(--accent);">${inHtml}</span><span style="color:var(--text-muted);"> → </span>${outHtml}${moreHtml}`;
  }
  if (hintEl) {
    if (wf.delayUnavailable) hintEl.textContent = 'Gate delay requires Circuit Board mode (click Build Circuit)';
    else if (wf.delayActive) hintEl.textContent = '1 ns/gate unit delay • Click any slice to probe';
    else hintEl.textContent = 'Click any time slice to probe on Circuit Board';
  }

  host.querySelectorAll('[data-wave-probe]').forEach(el => {
    el.addEventListener('click', () => {
      applyWaveCycleToBoard(Number(el.dataset.waveProbe));
    });
  });
}
