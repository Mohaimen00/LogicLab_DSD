// LogicLab DSD — Main Entry Point, Actions, Presets, Gestures & UI Event Bindings

import { MULTI_IN_TYPES, NODE_DIMS } from './constants.js';
import { snap, getNodeInCount, getNodeDims, getPinPos, computeOrthogonalPath } from './utils.js';
import { parseBooleanEquation } from './parser.js';
import { exprKey, buildMinimizedForest } from './optimizer.js';
import {
  state, hooks, showToast, cloneCircuit, pushUndo, updateUndoButtons,
  nextAvailableLabel, addNode, createsCycle, addWire, wireCommutative, wireMultiCommutative,
  updateGatePinCountUI, runAnalysis
} from './state.js';
import {
  applyCamera, renderBoardWires, renderCircuitBoard,
  renderTruthTablePanel, renderKMapsPanel, renderMinimizedPanel,
  setMinForm, renderVhdlPanel, stopWavePlayback,
  buildWaveformData, applyWaveCycleToBoard, renderWaveformPanel
} from './renderers.js';
import {
  serializeProject, scheduleAutosave, validateAndLoadProject, tryRestoreAutosave,
  downloadTextFile, exportSvgAsPng,
  buildBoardExportSvg, buildMinExportSvg, buildTruthTableExportSvg, buildKmapExportSvg, buildWaveExportSvg
} from './persistence.js';

function getBoardInputLabels() {
  return state.nodes.filter(n => n.type === 'INPUT' && n.label).map(n => n.label);
}

function doUndo() {
  if (!state.undoStack.length) return;
  state.redoStack.push(cloneCircuit());
  const prev = state.undoStack.pop();
  state.nodes = prev.nodes;
  state.wires = prev.wires;
  state.nextId = prev.nextId;
  state.nextWireId = prev.nextWireId;
  state.selectedNodes.clear();
  state.selectedWireId = null;
  state.appMode = 'circuit';
  state.customSpec = null;
  updateUndoButtons();
  onCircuitChanged();
}

function doRedo() {
  if (!state.redoStack.length) return;
  state.undoStack.push(cloneCircuit());
  const next = state.redoStack.pop();
  state.nodes = next.nodes;
  state.wires = next.wires;
  state.nextId = next.nextId;
  state.nextWireId = next.nextWireId;
  state.selectedNodes.clear();
  state.selectedWireId = null;
  state.appMode = 'circuit';
  state.customSpec = null;
  updateUndoButtons();
  onCircuitChanged();
}


function setGatePinCount(newCount) {
  const clamped = Math.max(2, Math.min(4, Number(newCount) || 2));
  state.defaultGateInputs = clamped;

  const targets = Array.from(state.selectedNodes)
    .map(id => state.nodes.find(n => n.id === id))
    .filter(n => n && MULTI_IN_TYPES.has(n.type) && getNodeInCount(n) !== clamped);

  if (targets.length > 0) {
    pushUndo();
    for (const nd of targets) {
      nd.inCount = clamped;
      state.wires = state.wires.filter(w => !(w.to === nd.id && w.toPin >= clamped));
    }
    onCircuitChanged();
    showToast(`Updated ${targets.length} selected gate${targets.length > 1 ? 's' : ''} to ${clamped}-input.`, 'ok');
  } else {
    updateGatePinCountUI();
  }
}

function deleteSelection() {
  if (state.selectedNodes.size === 0 && state.selectedWireId === null) return;
  pushUndo();
  if (state.selectedNodes.size > 0) {
    const delSet = new Set(state.selectedNodes);
    state.nodes = state.nodes.filter(n => !delSet.has(n.id));
    state.wires = state.wires.filter(w => !delSet.has(w.from) && !delSet.has(w.to));
    state.selectedNodes.clear();
  }
  if (state.selectedWireId !== null) {
    state.wires = state.wires.filter(w => w.id !== state.selectedWireId);
    state.selectedWireId = null;
  }
  state.appMode = 'circuit';
  state.customSpec = null;
  onCircuitChanged();
}

function selectAllNodes() {
  if (!state.nodes.length) return;
  state.selectedNodes = new Set(state.nodes.map(n => n.id));
  state.selectedWireId = null;
  renderCircuitBoard();
}

function copySelection() {
  if (state.selectedNodes.size === 0) return false;
  const sel = state.selectedNodes;
  state.clipboard = {
    nodes: state.nodes.filter(n => sel.has(n.id)).map(n => ({ ...n })),
    wires: state.wires.filter(w => sel.has(w.from) && sel.has(w.to)).map(w => ({ ...w }))
  };
  showToast(`Copied ${state.clipboard.nodes.length} part${state.clipboard.nodes.length === 1 ? '' : 's'}.`, 'ok');
  return true;
}

function pasteClipboard(offset = 30) {
  if (!state.clipboard || !state.clipboard.nodes.length) return false;
  pushUndo();
  const idMap = new Map();
  const newSelected = new Set();
  let existingInputs = state.nodes.filter(n => n.type === 'INPUT').length;
  let skippedInputs = 0;

  for (const src of state.clipboard.nodes) {
    if (src.type === 'INPUT') {
      if (existingInputs >= 4) { skippedInputs++; continue; }
      existingInputs++;
    }
    const opts = { value: src.value ? 1 : 0 };
    if (MULTI_IN_TYPES.has(src.type)) opts.inCount = src.inCount || 2;
    if (src.type === 'CONST') opts.label = String(src.value ? 1 : 0);
    else if (src.type === '7SEG') opts.label = '7SEG';
    else if (src.type === 'INPUT' || src.type === 'OUTPUT') opts.label = nextAvailableLabel(src.type);
    const created = addNode(src.type, src.x + offset, src.y + offset, opts);
    if (created) {
      idMap.set(src.id, created.id);
      newSelected.add(created.id);
    }
  }

  if (newSelected.size === 0) {
    state.undoStack.pop();
    updateUndoButtons();
    if (skippedInputs > 0) showToast('LogicLab DSD supports 1 to 4 inputs (A, B, C, D).', 'warn');
    return false;
  }

  for (const w of state.clipboard.wires) {
    const nf = idMap.get(w.from);
    const nt = idMap.get(w.to);
    if (nf !== undefined && nt !== undefined) {
      addWire(nf, nt, w.toPin, true);
    }
  }

  state.selectedNodes = newSelected;
  state.selectedWireId = null;
  state.appMode = 'circuit';
  state.customSpec = null;
  onCircuitChanged();
  if (skippedInputs > 0) {
    showToast(`Pasted ${newSelected.size} part${newSelected.size === 1 ? '' : 's'} (skipped ${skippedInputs} input${skippedInputs === 1 ? '' : 's'}: max 4).`, 'warn');
  }
  return true;
}


function drawEquationToBoard(parsed) {
  pushUndo();
  state.nodes = [];
  state.wires = [];
  state.nextId = 1;
  state.selectedNodes.clear();
  state.selectedWireId = null;

  const inMap = new Map();
  parsed.varNames.forEach((v, idx) => {
    inMap.set(v, addNode('INPUT', 50, 70 + idx * 100, { label: v, exactPos: true }));
  });

  function astDepth(n) {
    if (n.op === 'VAR' || n.op === 'CONST') return 0;
    if (n.arg) return 1 + astDepth(n.arg);
    return 1 + Math.max(astDepth(n.left), astDepth(n.right));
  }

  const colYs = new Map();
  function allocY(col, targetY) {
    const used = colYs.get(col) || [];
    let y = Math.max(50, snap(targetY));
    while (used.some(uy => Math.abs(uy - y) < 80)) y += 80;
    used.push(y);
    colYs.set(col, used);
    return y;
  }

  let maxDepth = 0;
  function placeAst(n) {
    if (n.op === 'VAR') return inMap.get(n.name);
    if (n.op === 'CONST') {
      return addNode('CONST', 200, allocY(0, 70), { label: String(n.val), value: n.val, exactPos: true });
    }
    const d = astDepth(n);
    maxDepth = Math.max(maxDepth, d);
    const col = d - 1;
    const gx = 210 + col * 165;

    if (n.op === 'NOT') {
      const ch = placeAst(n.arg);
      const g = addNode('NOT', gx, allocY(col, ch.y), { exactPos: true });
      addWire(ch.id, g.id, 0, true);
      return g;
    }
    const L = placeAst(n.left);
    const R = placeAst(n.right);
    const g = addNode(n.op, gx, allocY(col, (L.y + R.y) / 2), { inCount: 2, exactPos: true });
    wireCommutative(L, R, g);
    return g;
  }

  const root = placeAst(parsed.ast);
  let maxRightX = 0;
  for (const n of state.nodes) {
    const d = getNodeDims(n);
    maxRightX = Math.max(maxRightX, n.x + d.w);
  }
  const outY = Math.round(root.y + (getNodeDims(root).h - NODE_DIMS.OUTPUT.h) / 2);
  const outNode = addNode('OUTPUT', snap(maxRightX + 80), outY, { label: 'F', exactPos: true });
  addWire(root.id, outNode.id, 0, true);

  state.appMode = 'circuit';
  state.customSpec = null;
  onCircuitChanged();
  switchLeftTab('drawn');
  requestAnimationFrame(fitDrawn);
  showToast(`Drew exact circuit for ${parsed.pretty}`, 'ok');
}

function buildMinimizedToBoard() {
  const a = state.analysis;
  if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
    showToast('Nothing to build yet. Add inputs and outputs first.', 'warn');
    return;
  }
  pushUndo();
  state.nodes = [];
  state.wires = [];
  state.nextId = 1;
  state.selectedNodes.clear();
  state.selectedWireId = null;

  const mode = state.implMode;
  const form = state.minForm;
  const invGateType = mode === 'nand' ? 'NAND' : (mode === 'nor' ? 'NOR' : 'NOT');

  const forest = buildMinimizedForest(a, mode, form);
  const { trees, needInv, enableShare } = forest;

  const inNodes = [];
  const invNodes = new Map();
  a.varNames.forEach((v, idx) => {
    const y = 60 + idx * 100;
    const nd = addNode('INPUT', 50, y, { label: v, exactPos: true });
    inNodes.push(nd);
    if (needInv.has(idx)) {
      const inv = addNode(invGateType, 190, y + 36, { inCount: invGateType === 'NOT' ? 1 : 2, exactPos: true });
      addWire(nd.id, inv.id, 0, true);
      if (invGateType !== 'NOT') addWire(nd.id, inv.id, 1, true);
      invNodes.set(idx, inv);
    }
  });

  function treeDepth(n) {
    if (!n || n.op === 'LIT' || n.op === 'CONST') return 0;
    if (n.arg) return 1 + treeDepth(n.arg);
    if (n.args) return 1 + Math.max(...n.args.map(treeDepth));
    return 1 + Math.max(treeDepth(n.left), treeDepth(n.right));
  }

  const colYs = new Map();
  function allocY(col, targetY) {
    const used = colYs.get(col) || [];
    let y = Math.max(50, snap(targetY));
    while (used.some(uy => Math.abs(uy - y) < 88)) y += 88;
    used.push(y);
    colYs.set(col, used);
    return y;
  }

  const baseX = needInv.size > 0 ? 340 : 210;
  const placedByKey = enableShare ? new Map() : null;
  let maxCol = 0;

  function placeTree(n) {
    if (n.op === 'CONST') {
      const y = allocY(0, 60);
      const nd = addNode('CONST', baseX, y, { label: String(n.val), value: n.val, exactPos: true });
      return { id: nd.id, y: nd.y };
    }
    if (n.op === 'LIT') {
      const nd = n.neg ? invNodes.get(n.varIdx) : inNodes[n.varIdx];
      return { id: nd.id, y: nd.y };
    }
    if (placedByKey) {
      const k = exprKey(n);
      if (placedByKey.has(k)) return placedByKey.get(k);
    }

    const col = treeDepth(n) - 1;
    maxCol = Math.max(maxCol, col + 1);
    const gx = baseX + col * 170;

    if (n.op === 'NAND_INV' || n.op === 'NOR_INV') {
      const child = placeTree(n.arg);
      const y = allocY(col, child.y);
      const gType = n.op === 'NAND_INV' ? 'NAND' : 'NOR';
      const g = addNode(gType, gx, y, { inCount: 2, exactPos: true });
      addWire(child.id, g.id, 0, true);
      addWire(child.id, g.id, 1, true);
      const res = { id: g.id, y };
      if (placedByKey) placedByKey.set(exprKey(n), res);
      return res;
    }

    if (n.args) {
      const children = n.args.map(placeTree);
      const avgY = children.reduce((sum, ch) => sum + ch.y, 0) / children.length;
      const y = allocY(col, avgY);
      const g = addNode(n.op, gx, y, { inCount: children.length, exactPos: true });
      wireMultiCommutative(children.map(ch => ch.id), g);
      const res = { id: g.id, y };
      if (placedByKey) placedByKey.set(exprKey(n), res);
      return res;
    }

    const L = placeTree(n.left);
    const R = placeTree(n.right);
    const y = allocY(col, (L.y + R.y) / 2);
    const g = addNode(n.op, gx, y, { inCount: 2, exactPos: true });
    wireCommutative(L.id, R.id, g);
    const res = { id: g.id, y };
    if (placedByKey) placedByKey.set(exprKey(n), res);
    return res;
  }

  const placedOutputs = [];
  for (const item of trees) {
    const drv = placeTree(item.tree);
    placedOutputs.push({ item, drv });
  }

  let maxRightX = 0;
  for (const n of state.nodes) {
    const d = getNodeDims(n);
    maxRightX = Math.max(maxRightX, n.x + d.w);
  }
  const outX = snap(maxRightX + 80);
  let nextOutY = 40;
  const segGroups = new Map();
  for (const entry of placedOutputs) {
    const gid = entry.item.outObj.segGroupId;
    const sidx = entry.item.outObj.segIdx;
    if (gid !== null && gid !== undefined && sidx >= 0 && sidx < 7) {
      if (!segGroups.has(gid)) segGroups.set(gid, new Map());
      segGroups.get(gid).set(sidx, entry.drv);
    }
  }
  const emittedSegGroups = new Set();

  for (const { item, drv } of placedOutputs) {
    const gid = item.outObj.segGroupId;
    const sidx = item.outObj.segIdx;
    if (gid !== null && gid !== undefined && sidx >= 0 && sidx < 7 && segGroups.has(gid) && segGroups.get(gid).size === 7) {
      if (emittedSegGroups.has(gid)) continue;
      emittedSegGroups.add(gid);
      const pinMap = segGroups.get(gid);
      let sumY = 0;
      for (let p = 0; p < 7; p++) {
        const dObj = pinMap.get(p);
        const dNode = state.nodes.find(n => n.id === dObj.id);
        const dH = dNode ? getNodeDims(dNode).h : 52;
        sumY += dObj.y + dH / 2;
      }
      const avgY = sumY / 7;
      const alignedY = Math.round(avgY - NODE_DIMS['7SEG'].h / 2);
      const oy = Math.max(nextOutY, alignedY);
      nextOutY = oy + NODE_DIMS['7SEG'].h + 44;
      const disp = addNode('7SEG', outX, oy, { exactPos: true });
      for (let p = 0; p < 7; p++) {
        addWire(pinMap.get(p).id, disp.id, p, true);
      }
      continue;
    }

    const drvNode = state.nodes.find(n => n.id === drv.id);
    const drvH = drvNode ? getNodeDims(drvNode).h : 52;
    const alignedY = Math.round(drv.y + (drvH - NODE_DIMS.OUTPUT.h) / 2);
    const oy = Math.max(nextOutY, alignedY);
    nextOutY = oy + 76;
    const oNode = addNode('OUTPUT', outX, oy, { label: item.outObj.label, exactPos: true });
    addWire(drv.id, oNode.id, 0, true);
  }

  state.appMode = 'circuit';
  state.customSpec = null;
  onCircuitChanged();
  switchLeftTab('drawn');
  requestAnimationFrame(fitDrawn);
  showToast(
    mode === 'opt'
      ? 'Built Minimized (Fewest Gates) circuit on Circuit Board.'
      : (mode === 'opt2'
        ? 'Built Minimized (2-Input Only) circuit on Circuit Board.'
        : (mode === 'sop'
          ? `Built simplified multi-input ${form.toUpperCase()} circuit on Circuit Board.`
          : `Built simplified ${form.toUpperCase()} circuit on Circuit Board.`)),
    'ok'
  );
}


function onAnalysisUpdated() {
  runAnalysis();
  renderTruthTablePanel();
  renderKMapsPanel();
  renderMinimizedPanel();
  renderWaveformPanel();
  renderVhdlPanel();
  scheduleAutosave();
}

function onCircuitChanged() {
  renderCircuitBoard();
  onAnalysisUpdated();
}

function fitDrawn() {
  const vp = document.getElementById('drawnViewport');
  const world = document.getElementById('drawnWorld');
  if (!state.nodes.length) {
    state.camDrawn.x = 40;
    state.camDrawn.y = 40;
    state.camDrawn.scale = 1;
    applyCamera(world, state.camDrawn);
    return;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of state.nodes) {
    const d = getNodeDims(n);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + d.w);
    maxY = Math.max(maxY, n.y + d.h);
  }
  const pad = 60;
  const bw = Math.max(120, maxX - minX + pad * 2);
  const bh = Math.max(120, maxY - minY + pad * 2);
  const scale = Math.min(1.15, Math.max(0.35, Math.min(vp.clientWidth / bw, vp.clientHeight / bh)));
  state.camDrawn.scale = scale;
  state.camDrawn.x = (vp.clientWidth - (maxX - minX) * scale) / 2 - minX * scale;
  state.camDrawn.y = (vp.clientHeight - (maxY - minY) * scale) / 2 - minY * scale;
  applyCamera(world, state.camDrawn);
}

function fitMin() {
  const vp = document.getElementById('minViewport');
  const world = document.getElementById('minWorld');
  const svg = document.getElementById('minPreviewSvg');
  const sw = Number(svg.getAttribute('width')) || 600;
  const sh = Number(svg.getAttribute('height')) || 400;
  const scale = Math.min(1.1, Math.max(0.3, Math.min((vp.clientWidth - 40) / sw, (vp.clientHeight - 40) / sh)));
  state.camMin.scale = scale;
  state.camMin.x = (vp.clientWidth - sw * scale) / 2;
  state.camMin.y = (vp.clientHeight - sh * scale) / 2;
  applyCamera(world, state.camMin);
}


function loadPreset(key) {
  stopWavePlayback();
  state.waveCursor = 0;
  state.waveDelayMode = false;
  if (state.nodes.length > 0) pushUndo();
  state.nodes = [];
  state.wires = [];
  state.nextId = 1;
  state.selectedNodes.clear();
  state.selectedWireId = null;
  state.wiring = null;
  state.appMode = 'circuit';
  state.customSpec = null;

  if (key === 'redundant') {
    // 6 gates implementing F = A + (B & C) redundantly: (A & B') + (A & B) + (B & C)
    const A = addNode('INPUT', 50, 60, { label: 'A', value: 1, exactPos: true });
    const B = addNode('INPUT', 50, 170, { label: 'B', value: 0, exactPos: true });
    const C = addNode('INPUT', 50, 280, { label: 'C', value: 1, exactPos: true });

    const notB = addNode('NOT', 200, 120, { exactPos: true });
    const and1 = addNode('AND', 340, 70, { inCount: 2, exactPos: true });
    const and2 = addNode('AND', 340, 170, { inCount: 2, exactPos: true });
    const and3 = addNode('AND', 340, 270, { inCount: 2, exactPos: true });
    const or1  = addNode('OR',  500, 115, { inCount: 2, exactPos: true });
    const or2  = addNode('OR',  640, 185, { inCount: 2, exactPos: true });
    const F    = addNode('OUTPUT', 790, 190, { label: 'F', exactPos: true });

    addWire(B.id, notB.id, 0, true);
    wireCommutative(A, notB, and1);
    wireCommutative(A, B, and2);
    wireCommutative(B, C, and3);
    wireCommutative(and1, and2, or1);
    wireCommutative(or1, and3, or2);
    addWire(or2.id, F.id, 0, true);
  } else if (key === 'half_adder') {
    const A = addNode('INPUT', 60, 80, { label: 'A', value: 1, exactPos: true });
    const B = addNode('INPUT', 60, 200, { label: 'B', value: 1, exactPos: true });
    const x = addNode('XOR', 250, 80, { inCount: 2, exactPos: true });
    const a = addNode('AND', 250, 195, { inCount: 2, exactPos: true });
    const S = addNode('OUTPUT', 430, 85, { label: 'Sum', exactPos: true });
    const C = addNode('OUTPUT', 430, 200, { label: 'Cout', exactPos: true });
    wireCommutative(A, B, x);
    wireCommutative(A, B, a);
    addWire(x.id, S.id, 0, true);
    addWire(a.id, C.id, 0, true);
  } else if (key === 'full_adder') {
    const A   = addNode('INPUT', 50, 60, { label: 'A', value: 1, exactPos: true });
    const B   = addNode('INPUT', 50, 160, { label: 'B', value: 0, exactPos: true });
    const Cin = addNode('INPUT', 50, 260, { label: 'C', value: 1, exactPos: true });
    const x1  = addNode('XOR', 220, 90, { inCount: 2, exactPos: true });
    const x2  = addNode('XOR', 410, 120, { inCount: 2, exactPos: true });
    const a1  = addNode('AND', 220, 210, { inCount: 2, exactPos: true });
    const a2  = addNode('AND', 410, 240, { inCount: 2, exactPos: true });
    const o1  = addNode('OR',  580, 230, { inCount: 2, exactPos: true });
    const Sum = addNode('OUTPUT', 730, 125, { label: 'Sum', exactPos: true });
    const Co  = addNode('OUTPUT', 730, 235, { label: 'Cout', exactPos: true });
    wireCommutative(A, B, x1);
    wireCommutative(x1, Cin, x2);
    wireCommutative(A, B, a1);
    wireCommutative(x1, Cin, a2);
    wireCommutative(a1, a2, o1);
    addWire(x2.id, Sum.id, 0, true);
    addWire(o1.id, Co.id, 0, true);
  } else if (key === 'mux2') {
    const S  = addNode('INPUT', 50, 60, { label: 'A', value: 0, exactPos: true });
    const D0 = addNode('INPUT', 50, 160, { label: 'B', value: 1, exactPos: true });
    const D1 = addNode('INPUT', 50, 260, { label: 'C', value: 0, exactPos: true });
    const nS = addNode('NOT', 200, 60, { exactPos: true });
    const a0 = addNode('AND', 350, 100, { inCount: 2, exactPos: true });
    const a1 = addNode('AND', 350, 220, { inCount: 2, exactPos: true });
    const o1 = addNode('OR',  520, 160, { inCount: 2, exactPos: true });
    const Y  = addNode('OUTPUT', 680, 165, { label: 'Y', exactPos: true });
    addWire(S.id, nS.id, 0, true);
    wireCommutative(nS, D0, a0);
    wireCommutative(S, D1, a1);
    wireCommutative(a0, a1, o1);
    addWire(o1.id, Y.id, 0, true);
  } else if (key === 'bcd7seg') {
    // 4-bit BCD (A=MSB..D=LSB) to 7-SEG Display (digits 0-9) using compact multi-input gates!
    const A = addNode('INPUT', 40, 40,  { label: 'A', value: 0, exactPos: true });
    const B = addNode('INPUT', 40, 150, { label: 'B', value: 1, exactPos: true });
    const C = addNode('INPUT', 40, 260, { label: 'C', value: 0, exactPos: true });
    const D = addNode('INPUT', 40, 370, { label: 'D', value: 1, exactPos: true }); // Starts showing digit 5!

    const nB = addNode('NOT', 175, 190, { exactPos: true });
    const nC = addNode('NOT', 175, 300, { exactPos: true });
    const nD = addNode('NOT', 175, 410, { exactPos: true });
    addWire(B.id, nB.id, 0, true);
    addWire(C.id, nC.id, 0, true);
    addWire(D.id, nD.id, 0, true);

    // Shared product terms
    const BD    = addNode('AND', 320, 50,  { inCount: 2, exactPos: true }); wireCommutative(B, D, BD);
    const nBnD  = addNode('AND', 320, 130, { inCount: 2, exactPos: true }); wireCommutative(nB, nD, nBnD);
    const CnD   = addNode('AND', 320, 210, { inCount: 2, exactPos: true }); wireCommutative(C, nD, CnD);
    const nCnD  = addNode('AND', 320, 290, { inCount: 2, exactPos: true }); wireCommutative(nC, nD, nCnD);
    const CD    = addNode('AND', 320, 370, { inCount: 2, exactPos: true }); wireCommutative(C, D, CD);
    const BnC   = addNode('AND', 320, 450, { inCount: 2, exactPos: true }); wireCommutative(B, nC, BnC);
    const BnD   = addNode('AND', 320, 530, { inCount: 2, exactPos: true }); wireCommutative(B, nD, BnD);
    const nBC   = addNode('AND', 320, 610, { inCount: 2, exactPos: true }); wireCommutative(nB, C, nBC);
    const BnCD  = addNode('AND', 320, 690, { inCount: 3, exactPos: true }); wireMultiCommutative([B, nC, D], BnCD);

    // Segment OR gates (using 2-, 3-, and 4-input OR gates!)
    const segA = addNode('OR', 520, 40,  { inCount: 4, exactPos: true }); wireMultiCommutative([A, C, BD, nBnD], segA);
    const segB = addNode('OR', 520, 145, { inCount: 3, exactPos: true }); wireMultiCommutative([nB, nCnD, CD], segB);
    const segC = addNode('OR', 520, 240, { inCount: 3, exactPos: true }); wireMultiCommutative([B, nC, D], segC);
    const segD = addNode('OR', 520, 335, { inCount: 4, exactPos: true }); wireMultiCommutative([A, nBnD, CnD, BnCD], segD);
    const segD2 = addNode('OR', 660, 335, { inCount: 2, exactPos: true }); wireCommutative(segD, nBC, segD2);
    const segE = addNode('OR', 520, 440, { inCount: 2, exactPos: true }); wireCommutative(nBnD, CnD, segE);
    const segF = addNode('OR', 520, 530, { inCount: 4, exactPos: true }); wireMultiCommutative([A, nCnD, BnC, BnD], segF);
    const segG = addNode('OR', 520, 635, { inCount: 4, exactPos: true }); wireMultiCommutative([A, BnC, nBC, CnD], segG);

    const disp = addNode('7SEG', 820, 260, { exactPos: true });
    addWire(segA.id,  disp.id, 0, true);
    addWire(segB.id,  disp.id, 1, true);
    addWire(segC.id,  disp.id, 2, true);
    addWire(segD2.id, disp.id, 3, true);
    addWire(segE.id,  disp.id, 4, true);
    addWire(segF.id,  disp.id, 5, true);
    addWire(segG.id,  disp.id, 6, true);
  }

  onCircuitChanged();
  requestAnimationFrame(fitDrawn);
}


function switchLeftTab(tab) {
  state.leftTab = tab;
  document.querySelectorAll('.ltab-btn').forEach(b => b.classList.toggle('active', b.dataset.ltab === tab));
  document.getElementById('viewDrawn').classList.toggle('hidden', tab !== 'drawn');
  document.getElementById('viewMin').classList.toggle('hidden', tab !== 'min');
  if (tab === 'min') {
    renderMinimizedPanel();
    requestAnimationFrame(fitMin);
  }
}

function switchRightTab(tab) {
  if (tab !== 'wave') stopWavePlayback();
  state.rightTab = tab;
  document.querySelectorAll('.rtab-btn').forEach(b => b.classList.toggle('active', b.dataset.rtab === tab));
  document.getElementById('rtab-truth').classList.toggle('hidden', tab !== 'truth');
  document.getElementById('rtab-kmap').classList.toggle('hidden', tab !== 'kmap');
  document.getElementById('rtab-min').classList.toggle('hidden', tab !== 'min');
  document.getElementById('rtab-wave').classList.toggle('hidden', tab !== 'wave');
  document.getElementById('rtab-vhdl').classList.toggle('hidden', tab !== 'vhdl');
  if (tab === 'wave') renderWaveformPanel();
}

// Smooth Trackpad (2-finger pan & pinch-zoom), Touch Pinch-Zoom & Pointer Pan/Box-Select
function setupViewport(vpId, worldId, camObj, allowBoxSelect) {
  const vp = document.getElementById(vpId);
  const world = document.getElementById(worldId);
  const touchPts = new Map();
  let lastPinchDist = null;
  let lastPinchMid = null;
  let activePan = null;

  const zoomAt = (mx, my, factor) => {
    const nextScale = Math.min(2.2, Math.max(0.3, camObj.scale * factor));
    camObj.x = mx - (mx - camObj.x) * (nextScale / camObj.scale);
    camObj.y = my - (my - camObj.y) * (nextScale / camObj.scale);
    camObj.scale = nextScale;
    applyCamera(world, camObj);
  };

  // Prevent native browser pinch-zoom on Safari/macOS trackpads
  vp.addEventListener('gesturestart', (e) => e.preventDefault());
  vp.addEventListener('gesturechange', (e) => e.preventDefault());

  // Trackpad & mouse wheel: pinch-zoom (ctrlKey), 2-finger pan, or discrete mouse-wheel zoom
  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (e.ctrlKey) {
      // Trackpad pinch-to-zoom or Ctrl + mouse wheel
      const factor = Math.max(0.82, Math.min(1.22, Math.exp(-e.deltaY * 0.01)));
      zoomAt(mx, my, factor);
    } else if (e.deltaX !== 0 || (e.deltaMode === 0 && Math.abs(e.deltaY) < 40)) {
      // Laptop trackpad two-finger scroll pan
      camObj.x -= e.deltaX;
      camObj.y -= e.deltaY;
      applyCamera(world, camObj);
    } else {
      // Discrete mouse wheel zoom anchored at cursor
      const factor = Math.exp(-Math.sign(e.deltaY) * 0.11);
      zoomAt(mx, my, factor);
    }
  }, { passive: false });

  const clearActivePan = () => {
    if (activePan) {
      window.removeEventListener('pointermove', activePan.onMove);
      window.removeEventListener('pointerup', activePan.onUp);
      window.removeEventListener('pointercancel', activePan.onUp);
      activePan = null;
    }
    vp.classList.remove('panning');
  };

  vp.addEventListener('pointerdown', (e) => {
    const isTouch = e.pointerType === 'touch';
    if (!isTouch && e.button !== 0 && e.button !== 1) return;

    const rect = vp.getBoundingClientRect();
    if (isTouch) {
      touchPts.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });
      if (touchPts.size === 2) {
        clearActivePan();
        const pts = Array.from(touchPts.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        lastPinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        return;
      }
    }

    // Ctrl+Drag or Shift+Drag on empty board -> marquee box multi-select
    if (allowBoxSelect && !isTouch && e.button === 0 && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      const box = document.getElementById('marqueeBox');
      const boxPointerId = e.pointerId;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      vp.classList.add('box-selecting');
      box.classList.remove('hidden');
      box.style.left = sx + 'px';
      box.style.top = sy + 'px';
      box.style.width = '0px';
      box.style.height = '0px';

      function onBoxMove(me) {
        if (me.pointerId !== boxPointerId) return;
        const cx = me.clientX - rect.left;
        const cy = me.clientY - rect.top;
        const x0 = Math.min(sx, cx), y0 = Math.min(sy, cy);
        const bw = Math.abs(cx - sx), bh = Math.abs(cy - sy);
        box.style.left = x0 + 'px';
        box.style.top = y0 + 'px';
        box.style.width = bw + 'px';
        box.style.height = bh + 'px';
      }
      function onBoxUp(ue) {
        if (ue.pointerId !== boxPointerId) return;
        window.removeEventListener('pointermove', onBoxMove);
        window.removeEventListener('pointerup', onBoxUp);
        window.removeEventListener('pointercancel', onBoxUp);
        vp.classList.remove('box-selecting');
        box.classList.add('hidden');

        const cx = ue.clientX - rect.left;
        const cy = ue.clientY - rect.top;
        const wx0 = (Math.min(sx, cx) - camObj.x) / camObj.scale;
        const wy0 = (Math.min(sy, cy) - camObj.y) / camObj.scale;
        const wx1 = (Math.max(sx, cx) - camObj.x) / camObj.scale;
        const wy1 = (Math.max(sy, cy) - camObj.y) / camObj.scale;

        if (!ue.ctrlKey && !ue.metaKey) state.selectedNodes.clear();
        for (const n of state.nodes) {
          const d = getNodeDims(n);
          if (n.x + d.w >= wx0 && n.x <= wx1 && n.y + d.h >= wy0 && n.y <= wy1) {
            state.selectedNodes.add(n.id);
          }
        }
        state.selectedWireId = null;
        renderCircuitBoard();
      }
      window.addEventListener('pointermove', onBoxMove);
      window.addEventListener('pointerup', onBoxUp);
      window.addEventListener('pointercancel', onBoxUp);
      return;
    }

    // Click while magnetically snapped to a compatible pin -> connect immediately!
    if (allowBoxSelect && !isTouch && e.button === 0 && state.wiring && state.magnetTarget && !(e.ctrlKey || e.metaKey)) {
      const target = state.magnetTarget;
      const fromId = state.wiring.isOut ? state.wiring.nodeId : target.nodeId;
      const toId = state.wiring.isOut ? target.nodeId : state.wiring.nodeId;
      const toPin = state.wiring.isOut ? target.pinIdx : state.wiring.pinIdx;
      e.stopPropagation();
      pushUndo();
      if (addWire(fromId, toId, toPin)) {
        state.appMode = 'circuit';
        state.customSpec = null;
        state.wiring = null;
        state.magnetTarget = null;
        onCircuitChanged();
      } else {
        state.undoStack.pop();
        updateUndoButtons();
        state.wiring = null;
        state.magnetTarget = null;
        renderCircuitBoard();
      }
      return;
    }

    // Clear active selection only if something is selected (avoid unnecessary DOM rebuild on pan)
    if (allowBoxSelect && (isTouch || e.button === 0)) {
      if (state.selectedNodes.size > 0 || state.selectedWireId !== null || state.wiring !== null) {
        state.selectedNodes.clear();
        state.selectedWireId = null;
        state.wiring = null;
        state.magnetTarget = null;
        renderCircuitBoard();
      }
    }

    clearActivePan();
    vp.classList.add('panning');
    const panPointerId = e.pointerId;
    const panStartX = e.clientX - camObj.x;
    const panStartY = e.clientY - camObj.y;

    const onPanMove = (pe) => {
      if (pe.pointerId !== panPointerId || touchPts.size >= 2) return;
      camObj.x = pe.clientX - panStartX;
      camObj.y = pe.clientY - panStartY;
      applyCamera(world, camObj);
    };
    const onPanUp = (ue) => {
      if (ue.pointerId !== panPointerId) return;
      clearActivePan();
    };
    activePan = { onMove: onPanMove, onUp: onPanUp };
    window.addEventListener('pointermove', onPanMove);
    window.addEventListener('pointerup', onPanUp);
    window.addEventListener('pointercancel', onPanUp);
  });

  // Two-finger touch pinch-zoom & live temporary wire preview
  vp.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && touchPts.has(e.pointerId)) {
      const rect = vp.getBoundingClientRect();
      touchPts.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });
      if (touchPts.size === 2 && lastPinchDist && lastPinchMid) {
        const pts = Array.from(touchPts.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        camObj.x += mid.x - lastPinchMid.x;
        camObj.y += mid.y - lastPinchMid.y;
        zoomAt(mid.x, mid.y, dist / lastPinchDist);
        lastPinchDist = dist;
        lastPinchMid = mid;
        return;
      }
    }
    if (allowBoxSelect && state.wiring) {
      const tmp = document.getElementById('tempWirePath');
      if (!tmp) return;
      const srcNode = state.nodes.find(n => n.id === state.wiring.nodeId);
      if (!srcNode) return;
      const p1 = getPinPos(srcNode, state.wiring.isOut, state.wiring.pinIdx);
      const rect = vp.getBoundingClientRect();
      const rawP2 = {
        x: (e.clientX - rect.left - camObj.x) / camObj.scale,
        y: (e.clientY - rect.top - camObj.y) / camObj.scale
      };

      // Magnetic snap to nearest compatible pin (deactivated while holding Ctrl)
      const clearMagnetUI = () => {
        document.querySelectorAll('.pin.magnet-target').forEach(el => el.classList.remove('magnet-target'));
      };
      let p2 = rawP2;
      if (!(e.ctrlKey || e.metaKey)) {
        const hit = findMagnetPin(rawP2.x, rawP2.y, state.wiring, 28);
        if (hit) {
          p2 = { x: hit.x, y: hit.y };
          state.magnetTarget = { nodeId: hit.nodeId, isOut: hit.isOut, pinIdx: hit.pinIdx };
          clearMagnetUI();
          const pinEl = document.querySelector(`.pin[data-pin-node="${hit.nodeId}"][data-pin-out="${hit.isOut ? '1' : '0'}"][data-pin-idx="${hit.pinIdx}"]`);
          if (pinEl) pinEl.classList.add('magnet-target');
        } else {
          state.magnetTarget = null;
          clearMagnetUI();
        }
      } else {
        state.magnetTarget = null;
        clearMagnetUI();
      }

      tmp.setAttribute('d', state.wiring.isOut ? computeOrthogonalPath(p1, p2) : computeOrthogonalPath(p2, p1));
    }
  });

  const endTouch = (e) => {
    if (touchPts.has(e.pointerId)) {
      touchPts.delete(e.pointerId);
      if (touchPts.size < 2) {
        lastPinchDist = null;
        lastPinchMid = null;
      }
    }
  };
  vp.addEventListener('pointerup', endTouch);
  vp.addEventListener('pointercancel', endTouch);
}

function findMagnetPin(wx, wy, wiring, radius = 28) {
  if (!wiring) return null;
  let best = null;
  let bestDist = radius;
  const wantOut = !wiring.isOut;

  for (const n of state.nodes) {
    if (n.id === wiring.nodeId) continue;
    if (wantOut) {
      if (n.type === 'OUTPUT' || n.type === '7SEG') continue;
      const pos = getPinPos(n, true, 0);
      const d = Math.hypot(pos.x - wx, pos.y - wy);
      if (d < bestDist && !createsCycle(n.id, wiring.nodeId)) {
        bestDist = d;
        best = { nodeId: n.id, isOut: true, pinIdx: 0, x: pos.x, y: pos.y };
      }
    } else {
      if (n.type === 'INPUT' || n.type === 'CONST') continue;
      const nIn = getNodeInCount(n);
      if (createsCycle(wiring.nodeId, n.id)) continue;
      for (let p = 0; p < nIn; p++) {
        const pos = getPinPos(n, false, p);
        const d = Math.hypot(pos.x - wx, pos.y - wy);
        if (d < bestDist) {
          bestDist = d;
          best = { nodeId: n.id, isOut: false, pinIdx: p, x: pos.x, y: pos.y };
        }
      }
    }
  }
  return best;
}

// Draggable split-pane resizer between Circuit Board (left) and Analysis Panel (right)
function setupPaneResizer() {
  const resizer = document.getElementById('paneResizer');
  const workspace = document.querySelector('.workspace');
  const rightPane = document.querySelector('.right-pane');
  if (!resizer || !workspace || !rightPane) return;

  const applyWidth = (clientX) => {
    const rect = workspace.getBoundingClientRect();
    const minRight = 280;
    const maxRight = Math.max(320, rect.width - 240);
    const target = Math.min(maxRight, Math.max(minRight, rect.right - clientX));
    rightPane.style.flex = `0 0 ${Math.round(target)}px`;
    rightPane.style.maxWidth = 'none';
  };

  const startDrag = (isTouch) => {
    resizer.classList.add('dragging');
    document.body.classList.add('resizing-panes');

    const onMove = (e) => {
      if (isTouch && e.touches && e.touches.length) {
        e.preventDefault();
        applyWidth(e.touches[0].clientX);
      } else if (!isTouch) {
        applyWidth(e.clientX);
      }
    };

    const onEnd = () => {
      resizer.classList.remove('dragging');
      document.body.classList.remove('resizing-panes');
      window.removeEventListener(isTouch ? 'touchmove' : 'mousemove', onMove);
      window.removeEventListener(isTouch ? 'touchend' : 'mouseup', onEnd);
    };

    window.addEventListener(isTouch ? 'touchmove' : 'mousemove', onMove, isTouch ? { passive: false } : false);
    window.addEventListener(isTouch ? 'touchend' : 'mouseup', onEnd);
  };

  resizer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    startDrag(false);
  });

  resizer.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 1) {
      e.preventDefault();
      startDrag(true);
    }
  }, { passive: false });

  // Double-click the divider to snap back to the default balanced split
  resizer.addEventListener('dblclick', () => {
    rightPane.style.flex = '';
    rightPane.style.maxWidth = '';
  });
}

// Bind All UI Controls
function bindUiEvents() {
  setupPaneResizer();
  setupViewport('drawnViewport', 'drawnWorld', state.camDrawn, true);
  setupViewport('minViewport', 'minWorld', state.camMin, false);

  document.querySelectorAll('.ltab-btn').forEach(b => b.addEventListener('click', () => switchLeftTab(b.dataset.ltab)));
  document.querySelectorAll('.rtab-btn').forEach(b => b.addEventListener('click', () => switchRightTab(b.dataset.rtab)));

  document.getElementById('presetSelect').addEventListener('change', (e) => loadPreset(e.target.value));
  document.getElementById('btnReloadPreset').addEventListener('click', () => {
    loadPreset(document.getElementById('presetSelect').value);
  });
  document.getElementById('btnUndo').addEventListener('click', doUndo);
  document.getElementById('btnRedo').addEventListener('click', doRedo);
  document.getElementById('btnDeleteSel').addEventListener('click', deleteSelection);

  document.getElementById('btnClear').addEventListener('click', () => {
    stopWavePlayback();
    if (!state.nodes.length) return;
    pushUndo();
    state.nodes = [];
    state.wires = [];
    state.selectedNodes.clear();
    state.selectedWireId = null;
    state.wiring = null;
    state.appMode = 'circuit';
    state.customSpec = null;
    onCircuitChanged();
  });

  // Theme toggle
  const themeBtn = document.getElementById('btnTheme');
  themeBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const nxt = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', nxt);
    themeBtn.textContent = nxt === 'light' ? '🌙 Dark' : '☀ Light';
    scheduleAutosave();
  });

  // Save / Load JSON project files
  document.getElementById('btnSaveJson').addEventListener('click', () => {
    const json = JSON.stringify(serializeProject(), null, 2);
    downloadTextFile('logiclab-circuit.json', json, 'application/json;charset=utf-8');
    showToast('Saved logiclab-circuit.json', 'ok');
  });
  const loadJsonInput = document.getElementById('loadJsonInput');
  document.getElementById('btnLoadJson').addEventListener('click', () => {
    loadJsonInput.value = '';
    loadJsonInput.click();
  });
  loadJsonInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const res = validateAndLoadProject(parsed, { pushHistory: true, applyTheme: false });
        if (!res.ok) {
          showToast(res.error || 'Could not load project file.', 'err');
        } else {
          const note = res.skippedWires > 0 ? ` (${res.skippedWires} invalid wire${res.skippedWires === 1 ? '' : 's'} skipped)` : '';
          showToast(`Loaded ${file.name}${note}`, 'ok');
        }
      } catch (err) {
        showToast('Invalid JSON file.', 'err');
      }
    };
    reader.onerror = () => showToast('Failed to read file.', 'err');
    reader.readAsText(file);
  });

  // Lab-report PNG figure exports (2x resolution with theme selector modal)
  const pngExportModal = document.getElementById('pngExportModal');
  const pngExportTitle = document.getElementById('pngExportTitle');
  let pendingPngExport = null;

  const closePngExportModal = () => {
    pendingPngExport = null;
    pngExportModal.classList.add('hidden');
  };

  const openPngExportModal = (builder, baseName, title, emptyMsg) => {
    if (!builder('current')) { showToast(emptyMsg, 'warn'); return; }
    pendingPngExport = { builder, baseName, title };
    pngExportTitle.textContent = `Export PNG — ${title}`;
    pngExportModal.classList.remove('hidden');
  };

  document.getElementById('btnClosePngExport').addEventListener('click', closePngExportModal);
  document.getElementById('btnCancelPngExport').addEventListener('click', closePngExportModal);
  pngExportModal.addEventListener('click', (e) => { if (e.target === pngExportModal) closePngExportModal(); });
  pngExportModal.querySelectorAll('[data-export-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!pendingPngExport) return;
      const themeMode = btn.dataset.exportTheme || 'current';
      const suffix = themeMode === 'print-color' ? '-print-color' : (themeMode === 'print-bw' ? '-print-bw' : '');
      const svg = pendingPngExport.builder(themeMode);
      const filename = `${pendingPngExport.baseName}${suffix}.png`;
      closePngExportModal();
      if (svg) exportSvgAsPng(svg, filename, 2);
      else showToast('Nothing available to export.', 'warn');
    });
  });

  const bindPngExport = (pngBtnId, builder, baseName, title, emptyMsg) => {
    document.getElementById(pngBtnId).addEventListener('click', () => {
      openPngExportModal(builder, baseName, title, emptyMsg);
    });
  };
  bindPngExport('btnExportDrawnPng', buildBoardExportSvg, 'logiclab-board', 'Circuit Board', 'Add parts to the board before exporting.');
  bindPngExport('btnExportMinPng', buildMinExportSvg, 'logiclab-minimized', 'Minimized Circuit', 'No minimized schematic available to export.');
  bindPngExport('btnExportTruthPng', buildTruthTableExportSvg, 'logiclab-truthtable', 'Truth Table', 'No truth table available to export.');
  bindPngExport('btnExportKmapPng', buildKmapExportSvg, 'logiclab-kmap', 'K-Map', 'No K-Map available to export.');
  bindPngExport('btnExportWavePng', buildWaveExportSvg, 'logiclab-waveform', 'Timing Waveform', 'No waveform available to export.');

  // Multi-input gate pin count selector (2-In / 3-In / 4-In)
  document.querySelectorAll('[data-gate-pins]').forEach(btn => {
    btn.addEventListener('click', () => setGatePinCount(Number(btn.dataset.gatePins)));
  });

  // Palette add parts
  document.querySelectorAll('[data-add]').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.add;
      if (type === 'INPUT' && state.nodes.filter(n => n.type === 'INPUT').length >= 4) {
        showToast('LogicLab DSD supports 1 to 4 inputs (A, B, C, D).', 'warn');
        return;
      }
      const vp = document.getElementById('drawnViewport');
      const dims = NODE_DIMS[type] || { w: 88, h: 52 };
      const cx = (vp.clientWidth / 2 - state.camDrawn.x) / state.camDrawn.scale - dims.w / 2;
      const cy = (vp.clientHeight / 2 - state.camDrawn.y) / state.camDrawn.scale - dims.h / 2;
      const jitter = (state.nodes.length % 5) * 20;
      pushUndo();
      const addOpts = MULTI_IN_TYPES.has(type) ? { inCount: state.defaultGateInputs } : {};
      const nd = addNode(type, cx + jitter, cy + jitter, addOpts);
      if (!nd) { state.undoStack.pop(); updateUndoButtons(); return; }
      state.selectedNodes.clear();
      state.selectedNodes.add(nd.id);
      state.appMode = 'circuit';
      state.customSpec = null;
      onCircuitChanged();
    });
  });

  // Equation bar live preview + Draw / Fill Table actions
  const eqInput = document.getElementById('eqInput');
  const eqPreview = document.getElementById('eqPreview');
  eqInput.addEventListener('input', () => {
    const val = eqInput.value.trim();
    if (!val) { eqPreview.classList.add('hidden'); return; }
    const res = parseBooleanEquation(val, getBoardInputLabels());
    eqPreview.classList.remove('hidden');
    if (res.ok) {
      eqPreview.classList.remove('err');
      eqPreview.textContent = '→ ' + res.pretty;
    } else {
      eqPreview.classList.add('err');
      eqPreview.textContent = res.error;
    }
  });

  eqInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) document.getElementById('btnFillTable').click();
      else document.getElementById('btnDrawEq').click();
    }
  });

  document.getElementById('btnDrawEq').addEventListener('click', () => {
    const res = parseBooleanEquation(eqInput.value, getBoardInputLabels());
    if (!res.ok) { showToast(res.error, 'err'); return; }
    drawEquationToBoard(res);
  });

  document.getElementById('btnFillTable').addEventListener('click', () => {
    const res = parseBooleanEquation(eqInput.value, getBoardInputLabels());
    if (!res.ok) { showToast(res.error, 'err'); return; }
    const total = 1 << res.varNames.length;
    const values = [];
    for (let r = 0; r < total; r++) {
      const env = {};
      res.varNames.forEach((v, i) => { env[v] = (r >> (res.varNames.length - 1 - i)) & 1; });
      values.push(res.evalAst(res.ast, env) ? 1 : 0);
    }
    state.customSpec = { varNames: res.varNames, outputs: [{ label: 'F', values }] };
    state.appMode = 'spec';
    onAnalysisUpdated();
    switchRightTab('truth');
    showToast(`Filled Truth Table for ${res.pretty}`, 'ok');
  });

  // Zoom & Fit buttons
  document.getElementById('btnZoomInDrawn').addEventListener('click', () => {
    state.camDrawn.scale = Math.min(2.2, state.camDrawn.scale * 1.15);
    applyCamera(document.getElementById('drawnWorld'), state.camDrawn);
  });
  document.getElementById('btnZoomOutDrawn').addEventListener('click', () => {
    state.camDrawn.scale = Math.max(0.3, state.camDrawn.scale / 1.15);
    applyCamera(document.getElementById('drawnWorld'), state.camDrawn);
  });
  document.getElementById('btnFitDrawn').addEventListener('click', fitDrawn);

  document.getElementById('btnZoomInMin').addEventListener('click', () => {
    state.camMin.scale = Math.min(2.2, state.camMin.scale * 1.15);
    applyCamera(document.getElementById('minWorld'), state.camMin);
  });
  document.getElementById('btnZoomOutMin').addEventListener('click', () => {
    state.camMin.scale = Math.max(0.3, state.camMin.scale / 1.15);
    applyCamera(document.getElementById('minWorld'), state.camMin);
  });
  document.getElementById('btnFitMin').addEventListener('click', fitMin);

  // Minimized view form (SOP / POS), gate style & build button
  document.getElementById('btnMinViewSop').addEventListener('click', () => setMinForm('sop'));
  document.getElementById('btnMinViewPos').addEventListener('click', () => setMinForm('pos'));
  document.getElementById('implModeSelect').addEventListener('change', (e) => {
    state.implMode = e.target.value;
    renderMinimizedPanel();
    renderVhdlPanel();
    if (state.leftTab === 'min') requestAnimationFrame(fitMin);
  });
  document.getElementById('btnBuildMinToBoard').addEventListener('click', buildMinimizedToBoard);

  // K-Map SOP / POS toggle
  document.getElementById('btnKmapSop').addEventListener('click', () => {
    state.kmapMode = 'sop';
    document.getElementById('btnKmapSop').classList.add('active');
    document.getElementById('btnKmapPos').classList.remove('active');
    renderKMapsPanel();
    scheduleAutosave();
  });
  document.getElementById('btnKmapPos').addEventListener('click', () => {
    state.kmapMode = 'pos';
    document.getElementById('btnKmapPos').classList.add('active');
    document.getElementById('btnKmapSop').classList.remove('active');
    renderKMapsPanel();
    scheduleAutosave();
  });

  // Waveform timing mode & playback controls
  document.getElementById('btnWaveIdeal').addEventListener('click', () => {
    state.waveDelayMode = false;
    renderWaveformPanel();
    scheduleAutosave();
  });
  document.getElementById('btnWaveDelay').addEventListener('click', () => {
    state.waveDelayMode = true;
    renderWaveformPanel();
    scheduleAutosave();
  });
  document.getElementById('btnWavePlay').addEventListener('click', () => {
    if (state.waveTimer) {
      stopWavePlayback();
      return;
    }
    const a = state.analysis;
    if (!a || a.tooManyVars || a.varNames.length === 0 || a.outputs.length === 0) {
      showToast('Add inputs and outputs first to play the waveform.', 'warn');
      return;
    }
    document.getElementById('btnWavePlay').textContent = '⏸ Pause';
    applyWaveCycleToBoard(state.waveCursor);
    state.waveTimer = setInterval(() => {
      const curA = state.analysis;
      if (!curA || curA.tooManyVars || curA.varNames.length === 0) {
        stopWavePlayback();
        return;
      }
      const wf = buildWaveformData(curA);
      applyWaveCycleToBoard((state.waveCursor + 1) % wf.cycles);
    }, 850);
  });

  // VHDL tabs, modeling styles, copy & download
  document.getElementById('btnVhdlDesign').addEventListener('click', () => {
    state.vhdlTab = 'design';
    document.getElementById('btnVhdlDesign').classList.add('active');
    document.getElementById('btnVhdlTb').classList.remove('active');
    renderVhdlPanel();
  });
  document.getElementById('btnVhdlTb').addEventListener('click', () => {
    state.vhdlTab = 'tb';
    document.getElementById('btnVhdlTb').classList.add('active');
    document.getElementById('btnVhdlDesign').classList.remove('active');
    renderVhdlPanel();
  });
  document.querySelectorAll('[data-vhdl-arch]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.vhdlArch = btn.dataset.vhdlArch;
      renderVhdlPanel();
    });
  });
  document.getElementById('btnCopyVhdl').addEventListener('click', () => {
    const label = state.vhdlTab === 'design' ? 'design.vhd' : 'testbench.vhd';
    const txt = state.vhdlTab === 'design' ? state.vhdlRaw.design : state.vhdlRaw.tb;
    const fallbackCopy = () => {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        const ok = document.execCommand('copy');
        if (ok) showToast(`Copied ${label}!`, 'ok');
        else showToast('Copy failed. Please select and copy manually.', 'warn');
      } catch (e) {
        showToast('Copy failed. Please select and copy manually.', 'warn');
      }
      ta.remove();
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(txt)
        .then(() => showToast(`Copied ${label}!`, 'ok'))
        .catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  });
  document.getElementById('btnDownloadVhdl').addEventListener('click', () => {
    const fname = state.vhdlTab === 'design' ? 'design.vhd' : 'testbench.vhd';
    const txt = state.vhdlTab === 'design' ? state.vhdlRaw.design : state.vhdlRaw.tb;
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fname;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${fname}`, 'ok');
  });

  // Rename modal
  const renameModal = document.getElementById('renameModal');
  const closeRename = () => {
    state.renamingNodeId = null;
    renameModal.classList.add('hidden');
  };
  renameModal.addEventListener('click', (e) => { if (e.target === renameModal) closeRename(); });
  const saveRename = () => {
    const nd = state.nodes.find(n => n.id === state.renamingNodeId);
    const clean = document.getElementById('renameInput').value.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 10);
    if (nd && clean) {
      if (nd.type === 'INPUT' || nd.type === 'OUTPUT') {
        const clash = state.nodes.some(other =>
          other.id !== nd.id &&
          (other.type === 'INPUT' || other.type === 'OUTPUT') &&
          other.label.toLowerCase() === clean.toLowerCase()
        );
        if (clash) {
          showToast(`Signal name "${clean}" is already in use.`, 'warn');
          const inp = document.getElementById('renameInput');
          inp.focus();
          inp.select();
          return;
        }
      }
      pushUndo();
      nd.label = clean;
      onCircuitChanged();
    }
    closeRename();
  };
  document.getElementById('btnCloseRename').addEventListener('click', closeRename);
  document.getElementById('btnCancelRename').addEventListener('click', closeRename);
  document.getElementById('btnSaveRename').addEventListener('click', saveRename);
  document.getElementById('renameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveRename();
    if (e.key === 'Escape') closeRename();
  });

  // Guide modal
  const guideModal = document.getElementById('guideModal');
  document.getElementById('btnGuide').addEventListener('click', () => guideModal.classList.remove('hidden'));
  document.getElementById('btnCloseGuide').addEventListener('click', () => guideModal.classList.add('hidden'));
  guideModal.addEventListener('click', (e) => { if (e.target === guideModal) guideModal.classList.add('hidden'); });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape') {
      state.wiring = null;
      state.magnetTarget = null;
      guideModal.classList.add('hidden');
      closePngExportModal();
      closeRename();
      renderCircuitBoard();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      doRedo();
    } else if (state.leftTab === 'drawn' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      selectAllNodes();
    } else if (state.leftTab === 'drawn' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      if (copySelection()) e.preventDefault();
    } else if (state.leftTab === 'drawn' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      if (pasteClipboard()) e.preventDefault();
    } else if (state.leftTab === 'drawn' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      if (copySelection()) {
        e.preventDefault();
        pasteClipboard(30);
      }
    }
  });
}

// Initialize application once DOM is loaded
window.addEventListener('load', () => {
  bindUiEvents();
  if (!tryRestoreAutosave()) {
    loadPreset('redundant');
  }
});

// Wire callback hooks so sub-modules never need circular imports
hooks.onCircuitChanged = onCircuitChanged;
hooks.onAnalysisUpdated = onAnalysisUpdated;
hooks.buildMinimizedToBoard = buildMinimizedToBoard;
hooks.switchLeftTab = switchLeftTab;
hooks.fitMin = fitMin;
hooks.fitDrawn = fitDrawn;
hooks.scheduleAutosave = scheduleAutosave;
