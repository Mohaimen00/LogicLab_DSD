// Application state, undo/redo history, node/wire graph, evaluator & analysis engine

import { MULTI_IN_TYPES, SEG7_PINS } from './constants.js';
import { snap, getNodeInCount, evalGateLogic, normalizeBitVal } from './utils.js';
import { runQuineMcCluskey, formatEquation } from './qm.js';

export const state = {
  nodes: [],          // { id, type, x, y, label, value, inCount? }
  wires: [],          // { id, from, to, toPin }
  nextId: 1,
  nextWireId: 1,
  selectedNodes: new Set(),
  selectedWireId: null,
  wiring: null,       // { nodeId, isOut, pinIdx }
  magnetTarget: null, // { nodeId, isOut, pinIdx } when magnetically snapped during wiring
  defaultGateInputs: 2, // 2 | 3 | 4
  leftTab: 'drawn',   // 'drawn' | 'min'
  rightTab: 'truth',  // 'truth' | 'kmap' | 'min' | 'wave' | 'vhdl'
  vhdlTab: 'design',  // 'design' | 'tb'
  vhdlArch: 'dataflow',          // 'dataflow' | 'behavioral' | 'structural'
  vhdlDataflowMode: 'bool',      // 'bool' | 'when' | 'with'
  vhdlBehavMode: 'if',           // 'if' | 'case'
  vhdlStructSource: 'minimized', // 'minimized' | 'board'
  implMode: 'opt',    // 'opt' | 'opt2' | 'sop2' | 'sop' | 'nand' | 'nor'
  minForm: 'sop',     // 'sop' | 'pos'
  kmapMode: 'sop',    // 'sop' | 'pos'
  waveCursor: 0,
  waveTimer: null,
  waveDelayMode: false,
  selectedOutIdx: 0,
  hotTermIdx: -1,
  appMode: 'circuit', // 'circuit' | 'spec'
  customSpec: null,   // { varNames, outputs: [{ label, values }] }
  specSimBits: [],    // Live 0/1 probe bits when simulating in spec mode
  analysis: null,
  vhdlRaw: { design: '', tb: '' },
  undoStack: [],
  redoStack: [],
  clipboard: null,
  camDrawn: { x: 40, y: 40, scale: 1 },
  camMin: { x: 40, y: 40, scale: 1 },
  renamingNodeId: null
};


// Callback registry populated by main.js to avoid circular imports
export const hooks = {
  onCircuitChanged: () => {},
  onAnalysisUpdated: () => {},
  buildMinimizedToBoard: () => {},
  switchLeftTab: () => {},
  fitMin: () => {},
  fitDrawn: () => {},
  scheduleAutosave: () => {}
};

export function showToast(msg, kind = 'info') {
  const host = document.getElementById('toastHost');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  }, 2500);
}

export function cloneCircuit() {
  return {
    nodes: state.nodes.map(n => ({ ...n })),
    wires: state.wires.map(w => ({ ...w })),
    nextId: state.nextId,
    nextWireId: state.nextWireId
  };
}

export function pushUndo() {
  state.undoStack.push(cloneCircuit());
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
  updateUndoButtons();
}

export function updateUndoButtons() {
  document.getElementById('btnUndo').disabled = state.undoStack.length === 0;
  document.getElementById('btnRedo').disabled = state.redoStack.length === 0;
}

export function nextAvailableLabel(type) {
  if (type === 'INPUT') {
    const used = new Set(state.nodes.filter(n => n.type === 'INPUT').map(n => n.label));
    for (const ch of ['A', 'B', 'C', 'D']) {
      if (!used.has(ch)) return ch;
    }
    return 'IN' + state.nextId;
  }
  if (type === 'OUTPUT') {
    const used = new Set(state.nodes.filter(n => n.type === 'OUTPUT').map(n => n.label));
    for (const ch of ['F', 'Y', 'Z', 'Out', 'F1', 'F2', 'F3']) {
      if (!used.has(ch)) return ch;
    }
    return 'F' + state.nextId;
  }
  if (type === '7SEG') return '7SEG';
  if (type === 'CONST') return '0';
  return type;
}

export function addNode(type, x, y, opts = {}) {
  if (type === 'INPUT' && state.nodes.filter(n => n.type === 'INPUT').length >= 4) {
    showToast('LogicLab DSD supports 1 to 4 inputs (A, B, C, D).', 'warn');
    return null;
  }
  const val = opts.value ? 1 : 0;
  const nd = {
    id: state.nextId++,
    type,
    x: opts.exactPos ? Math.round(x) : snap(x),
    y: opts.exactPos ? Math.round(y) : snap(y),
    label: opts.label || (type === 'CONST' ? String(val) : nextAvailableLabel(type)),
    value: val
  };
  if (MULTI_IN_TYPES.has(type)) {
    nd.inCount = Math.max(2, Math.min(4, Number(opts.inCount) || 2));
  }
  state.nodes.push(nd);
  return nd;
}

export function createsCycle(fromId, toId) {
  if (fromId === toId) return true;
  const adj = new Map();
  for (const w of state.wires) {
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
}

export function addWire(fromId, toId, toPin, silent = false) {
  const src = state.nodes.find(n => n.id === fromId);
  const dst = state.nodes.find(n => n.id === toId);
  if (!src || !dst) return false;
  if (src.type === 'OUTPUT' || src.type === '7SEG') return false;
  if (dst.type === 'INPUT' || dst.type === 'CONST') return false;
  if (toPin < 0 || toPin >= getNodeInCount(dst)) return false;
  if (createsCycle(fromId, toId)) {
    if (!silent) showToast('Feedback loops are blocked (combinational logic only).', 'warn');
    return false;
  }
  // Replace any existing wire driving the exact same destination pin
  state.wires = state.wires.filter(w => !(w.to === toId && w.toPin === toPin));
  state.wires.push({ id: state.nextWireId++, from: fromId, to: toId, toPin });
  return true;
}

export function wireCommutative(srcA, srcB, gateNode) {
  const nodeA = typeof srcA === 'number' ? state.nodes.find(n => n.id === srcA) : srcA;
  const nodeB = typeof srcB === 'number' ? state.nodes.find(n => n.id === srcB) : srcB;
  if (nodeA && nodeB && nodeA.y > nodeB.y) {
    addWire(nodeB.id, gateNode.id, 0, true);
    addWire(nodeA.id, gateNode.id, 1, true);
  } else if (nodeA && nodeB) {
    addWire(nodeA.id, gateNode.id, 0, true);
    addWire(nodeB.id, gateNode.id, 1, true);
  }
}

// Wire 2..4 sources into a multi-input commutative gate ordered top-to-bottom to avoid crossings
export function wireMultiCommutative(srcIds, gateNode) {
  const items = srcIds.map(sid => {
    const nd = typeof sid === 'number' ? state.nodes.find(n => n.id === sid) : sid;
    return { id: nd ? nd.id : sid, y: nd ? nd.y : 0 };
  }).sort((a, b) => a.y - b.y);
  items.forEach((item, idx) => addWire(item.id, gateNode.id, idx, true));
}

export function updateGatePinCountUI() {
  let activePins = state.defaultGateInputs;
  if (state.selectedNodes.size === 1) {
    const onlyId = Array.from(state.selectedNodes)[0];
    const nd = state.nodes.find(n => n.id === onlyId);
    if (nd && MULTI_IN_TYPES.has(nd.type)) {
      activePins = getNodeInCount(nd);
    }
  }
  document.querySelectorAll('[data-gate-pins]').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.gatePins) === activePins);
  });
}

export function evaluateCircuit(inputOverrides = null) {
  const nodeMap = new Map(state.nodes.map(n => [n.id, n]));
  const inWires = new Map();
  for (const w of state.wires) {
    if (!inWires.has(w.to)) inWires.set(w.to, new Map());
    inWires.get(w.to).set(w.toPin, w.from);
  }

  const vals = new Map();
  const segVals = new Map();
  const visiting = new Set();

  function evalNode(id) {
    if (vals.has(id)) return vals.get(id);
    if (visiting.has(id)) return 0;
    const n = nodeMap.get(id);
    if (!n) return 0;
    if (n.type === 'INPUT') {
      const v = inputOverrides && inputOverrides.has(id) ? (inputOverrides.get(id) ? 1 : 0) : (n.value ? 1 : 0);
      vals.set(id, v);
      return v;
    }
    if (n.type === 'CONST') {
      const v = n.value ? 1 : 0;
      vals.set(id, v);
      return v;
    }
    visiting.add(id);
    const pinMap = inWires.get(id) || new Map();
    const nIn = getNodeInCount(n);
    const ins = [];
    for (let i = 0; i < nIn; i++) {
      const srcId = pinMap.get(i);
      ins.push(srcId !== undefined ? evalNode(srcId) : 0);
    }
    visiting.delete(id);

    if (n.type === 'OUTPUT') {
      const v = ins[0] ? 1 : 0;
      vals.set(id, v);
      return v;
    }
    if (n.type === '7SEG') {
      segVals.set(id, ins);
      vals.set(id, ins.some(v => v === 1) ? 1 : 0);
      return vals.get(id);
    }
    const out = evalGateLogic(n.type, ins);
    vals.set(id, out);
    return out;
  }

  for (const n of state.nodes) evalNode(n.id);
  return { vals, segVals };
}


export function runAnalysis() {
  let varNames = [];
  let inputNodes = [];
  let outputs = [];
  let drawnGateCount = 0;
  let tooManyVars = false;

  if (state.appMode === 'spec' && state.customSpec) {
    varNames = [...state.customSpec.varNames];
    outputs = state.customSpec.outputs.map(o => ({
      label: o.label,
      values: o.values.map(normalizeBitVal),
      segIdx: o.segIdx ?? -1,
      segGroupId: o.segGroupId ?? null
    }));
  } else {
    inputNodes = state.nodes
      .filter(n => n.type === 'INPUT')
      .sort((a, b) => a.label.localeCompare(b.label) || a.y - b.y);
    varNames = inputNodes.map(n => n.label);
    drawnGateCount = state.nodes.filter(n => !['INPUT', 'OUTPUT', '7SEG', 'CONST'].includes(n.type)).length;

    if (varNames.length > 4) {
      tooManyVars = true;
    } else if (varNames.length > 0) {
      const outNodes = state.nodes
        .filter(n => n.type === 'OUTPUT' || n.type === '7SEG')
        .sort((a, b) => a.y - b.y || a.x - b.x);

      const seg7Count = outNodes.filter(o => o.type === '7SEG').length;
      let seg7Idx = 0;

      const totalRows = 1 << varNames.length;
      const outLists = [];
      for (const o of outNodes) {
        if (o.type === 'OUTPUT') {
          outLists.push({ nodeId: o.id, segIdx: -1, segGroupId: null, label: o.label, values: [] });
        } else {
          seg7Idx++;
          const prefix = seg7Count > 1 ? `seg${seg7Idx}` : 'seg';
          for (let p = 0; p < 7; p++) {
            outLists.push({ nodeId: o.id, segIdx: p, segGroupId: o.id, label: `${prefix}_${SEG7_PINS[p]}`, values: [] });
          }
        }
      }

      for (let r = 0; r < totalRows; r++) {
        const ov = new Map();
        for (let v = 0; v < varNames.length; v++) {
          ov.set(inputNodes[v].id, (r >> (varNames.length - 1 - v)) & 1);
        }
        const ev = evaluateCircuit(ov);
        for (const item of outLists) {
          if (item.segIdx === -1) {
            item.values.push(ev.vals.get(item.nodeId) ? 1 : 0);
          } else {
            const arr = ev.segVals.get(item.nodeId) || [0, 0, 0, 0, 0, 0, 0];
            item.values.push(arr[item.segIdx] ? 1 : 0);
          }
        }
      }
      outputs = outLists;
    }
  }

  // Run exact Quine-McCluskey (SOP & POS, with don't-care X support) for every output
  const nVars = varNames.length;
  const analyzedOutputs = tooManyVars ? [] : outputs.map(o => {
    const ones = [];
    const zeros = [];
    const dontCares = [];
    o.values.forEach((raw, idx) => {
      const val = normalizeBitVal(raw);
      if (val === 'X') dontCares.push(idx);
      else if (val === 1) ones.push(idx);
      else zeros.push(idx);
    });
    const qmSop = runQuineMcCluskey(ones, nVars, dontCares);
    const qmPos = runQuineMcCluskey(zeros, nVars, dontCares);
    return {
      ...o,
      ones,
      zeros,
      dontCares,
      qmSop,
      qmPos,
      sopEq: formatEquation(qmSop, varNames, 'sop'),
      posEq: formatEquation(qmPos, varNames, 'pos')
    };
  });

  if (state.selectedOutIdx >= analyzedOutputs.length) state.selectedOutIdx = 0;

  state.analysis = {
    varNames,
    inputNodes,
    outputs: analyzedOutputs,
    drawnGateCount,
    tooManyVars
  };
}
