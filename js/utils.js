// Pure helpers, 3-valued bit normalization, geometry & gate logic

import { NODE_DIMS, MULTI_IN_TYPES } from './constants.js';

export function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isDontCare(v) {
  return v === 'X' || v === 'x' || v === '-';
}

export function normalizeBitVal(v) {
  return isDontCare(v) ? 'X' : (v ? 1 : 0);
}

export function cycleBitVal(v) {
  const cur = normalizeBitVal(v);
  if (cur === 0) return 1;
  if (cur === 1) return 'X';
  return 0;
}

export function snap(val) {
  return Math.round(val / 10) * 10;
}

export function getNodeInCount(n) {
  if (n.type === 'INPUT' || n.type === 'CONST') return 0;
  if (n.type === 'OUTPUT' || n.type === 'NOT') return 1;
  if (n.type === '7SEG') return 7;
  return Math.max(2, Math.min(4, Number(n.inCount) || 2));
}

export function getNodeDims(n) {
  const base = NODE_DIMS[n.type] || { w: 88, h: 52 };
  if (MULTI_IN_TYPES.has(n.type)) {
    const cnt = getNodeInCount(n);
    const h = cnt === 2 ? 52 : (cnt === 3 ? 66 : 82);
    return { w: base.w, h };
  }
  return { w: base.w, h: base.h };
}

export function getPinPos(n, isOut, pinIdx = 0) {
  const { w, h } = getNodeDims(n);
  if (isOut) return { x: n.x + w, y: n.y + h / 2 };
  const nIn = getNodeInCount(n);
  if (n.type === '7SEG') {
    const pad = 18;
    const step = (h - pad * 2) / 6;
    return { x: n.x, y: n.y + pad + pinIdx * step };
  }
  if (nIn <= 1) return { x: n.x, y: n.y + h / 2 };
  return { x: n.x, y: n.y + (h / (nIn + 1)) * (pinIdx + 1) };
}

export function evalGateLogic(type, ins) {
  switch (type) {
    case 'NOT':  return ins[0] ? 0 : 1;
    case 'AND':  return ins.every(v => v === 1) ? 1 : 0;
    case 'NAND': return ins.every(v => v === 1) ? 0 : 1;
    case 'OR':   return ins.some(v => v === 1) ? 1 : 0;
    case 'NOR':  return ins.some(v => v === 1) ? 0 : 1;
    case 'XOR':  return ins.reduce((a, b) => a ^ b, 0);
    case 'XNOR': return ins.reduce((a, b) => a ^ b, 0) ? 0 : 1;
    default:     return 0;
  }
}

export function computeOrthogonalPath(p1, p2, laneOffset = 0) {
  const dx = p2.x - p1.x;
  if (dx >= 26) {
    const midX = Math.round(p1.x + dx * 0.5 + laneOffset);
    const clampedMid = Math.max(p1.x + 14, Math.min(p2.x - 14, midX));
    return `M ${p1.x} ${p1.y} L ${clampedMid} ${p1.y} L ${clampedMid} ${p2.y} L ${p2.x} ${p2.y}`;
  }
  // Route cleanly around when destination is left of source
  const padX = 24;
  const midY = Math.round((p1.y + p2.y) / 2 + (p1.y === p2.y ? 42 : 0) + laneOffset);
  return `M ${p1.x} ${p1.y} L ${p1.x + padX} ${p1.y} L ${p1.x + padX} ${midY} L ${p2.x - padX} ${midY} L ${p2.x - padX} ${p2.y} L ${p2.x} ${p2.y}`;
}

export function rowToWaveCycle(rowIdx, waveOrder = 'binary') {
  if (waveOrder !== 'gray') return rowIdx;
  let c = rowIdx;
  for (let mask = c >> 1; mask > 0; mask >>= 1) c ^= mask;
  return c;
}
