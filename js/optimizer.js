// Pure multi-output logic optimizer (XOR/XNOR factoring, CSE & 6 gate styles)

import { normalizeBitVal } from './utils.js';
import { runQuineMcCluskey } from './qm.js';

export function buildBalancedTree(items, op) {
  if (!items || items.length === 0) return { op: 'CONST', val: op === 'AND' ? 1 : 0 };
  if (items.length === 1) return items[0];
  let layer = [...items];
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        next.push({ op, left: layer[i], right: layer[i + 1] });
      } else {
        next.push(layer[i]);
      }
    }
    layer = next;
  }
  return layer[0];
}

export function buildMinExprTree(outObj, varNames, mode, form = 'sop') {
  const usePos = form === 'pos' && (mode === 'sop2' || mode === 'sop');

  // NOR mode builds a clean NOR-of-NORs network from POS maxterms
  if (mode === 'nor') {
    const qm = outObj.qmPos;
    if (qm.isConst) return { op: 'CONST', val: qm.constVal === 1 ? 0 : 1 };
    const sumTrees = qm.implicants.map(imp => {
      const lits = [];
      for (let i = 0; i < imp.pattern.length; i++) {
        if (imp.pattern[i] === '-') continue;
        // POS: '0' -> V, '1' -> V'
        lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '1' });
      }
      if (lits.length === 1) {
        return qm.implicants.length === 1 ? lits[0] : { op: 'NOR_INV', arg: lits[0] };
      }
      return buildBalancedNor(lits);
    });
    if (sumTrees.length === 1) {
      const single = sumTrees[0];
      if (single.op === 'LIT') return single;
      return { op: 'NOR_INV', arg: single };
    }
    return buildBalancedNor(sumTrees);
  }

  // POS (Product of Sums) build path (only applies to sop / sop2 modes)
  if (usePos) {
    const qm = outObj.qmPos;
    if (qm.isConst) return { op: 'CONST', val: qm.constVal === 1 ? 0 : 1 };

    if (mode === 'sop') {
      const sumTrees = qm.implicants.map(imp => {
        const lits = [];
        for (let i = 0; i < imp.pattern.length; i++) {
          if (imp.pattern[i] === '-') continue;
          lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '1' });
        }
        return lits.length === 1 ? lits[0] : { op: 'OR_N', args: lits };
      });
      return sumTrees.length === 1 ? sumTrees[0] : { op: 'AND_N', args: sumTrees };
    }

    // Default 2-Input Gates in POS form: 2-input OR trees feeding a 2-input AND tree
    const sumTrees = qm.implicants.map(imp => {
      const lits = [];
      for (let i = 0; i < imp.pattern.length; i++) {
        if (imp.pattern[i] === '-') continue;
        lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '1' });
      }
      return buildBalancedTree(lits, 'OR');
    });
    return buildBalancedTree(sumTrees, 'AND');
  }

  // Default SOP (Sum of Products) build path
  const qm = outObj.qmSop;
  if (qm.isConst) return { op: 'CONST', val: qm.constVal };

  if (mode === 'sop') {
    const prodTrees = qm.implicants.map(imp => {
      const lits = [];
      for (let i = 0; i < imp.pattern.length; i++) {
        if (imp.pattern[i] === '-') continue;
        lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '0' });
      }
      return lits.length === 1 ? lits[0] : { op: 'AND_N', args: lits };
    });
    return prodTrees.length === 1 ? prodTrees[0] : { op: 'OR_N', args: prodTrees };
  }

  if (mode === 'nand') {
    const prodTrees = qm.implicants.map(imp => {
      const lits = [];
      for (let i = 0; i < imp.pattern.length; i++) {
        if (imp.pattern[i] === '-') continue;
        lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '0' });
      }
      if (lits.length === 1) {
        return qm.implicants.length === 1 ? lits[0] : { op: 'NAND_INV', arg: lits[0] };
      }
      return buildBalancedNand(lits);
    });
    if (prodTrees.length === 1) {
      const single = prodTrees[0];
      if (single.op === 'LIT') return single;
      return { op: 'NAND_INV', arg: single };
    }
    return buildBalancedNand(prodTrees);
  }

  // Default: 2-input SOP (sop2)
  const prodTrees = qm.implicants.map(imp => {
    const lits = [];
    for (let i = 0; i < imp.pattern.length; i++) {
      if (imp.pattern[i] === '-') continue;
      lits.push({ op: 'LIT', varIdx: i, neg: imp.pattern[i] === '0' });
    }
    return buildBalancedTree(lits, 'AND');
  });
  return buildBalancedTree(prodTrees, 'OR');
}

// Build exact 2-input NAND chain for product / sum-of-products terms
export function buildBalancedNand(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return { op: 'NAND', left: items[0], right: items[1] };
  // For >2 items: NAND(A,B) -> INV -> NAND(..., C)
  let acc = { op: 'NAND', left: items[0], right: items[1] };
  for (let i = 2; i < items.length; i++) {
    const pos = { op: 'NAND_INV', arg: acc };
    acc = { op: 'NAND', left: pos, right: items[i] };
  }
  return acc;
}

export function buildBalancedNor(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return { op: 'NOR', left: items[0], right: items[1] };
  let acc = { op: 'NOR', left: items[0], right: items[1] };
  for (let i = 2; i < items.length; i++) {
    const pos = { op: 'NOR_INV', arg: acc };
    acc = { op: 'NOR', left: pos, right: items[i] };
  }
  return acc;
}

export function normalizeMax4(node) {
  if (!node) return node;
  if (node.op === 'AND_N' || node.op === 'OR_N') {
    const normArgs = node.args.map(normalizeMax4);
    const baseOp = node.op === 'AND_N' ? 'AND' : 'OR';
    if (normArgs.length <= 4) return { op: baseOp, args: normArgs };
    let layer = normArgs;
    while (layer.length > 1) {
      const next = [];
      for (let i = 0; i < layer.length; i += 4) {
        const chunk = layer.slice(i, i + 4);
        next.push(chunk.length === 1 ? chunk[0] : { op: baseOp, args: chunk });
      }
      layer = next;
    }
    return layer[0];
  }
  if (node.arg) return { ...node, arg: normalizeMax4(node.arg) };
  if (node.left && node.right) return { ...node, left: normalizeMax4(node.left), right: normalizeMax4(node.right) };
  return node;
}

export function countGatesInMinTree(n, needInvSet) {
  if (!n || n.op === 'CONST') return 0;
  if (n.op === 'LIT') {
    if (n.neg && needInvSet) needInvSet.add(n.varIdx);
    return 0;
  }
  if (n.op === 'NAND_INV' || n.op === 'NOR_INV') {
    return 1 + countGatesInMinTree(n.arg, needInvSet);
  }
  if (n.args) {
    return 1 + n.args.reduce((sum, ch) => sum + countGatesInMinTree(ch, needInvSet), 0);
  }
  return 1 + countGatesInMinTree(n.left, needInvSet) + countGatesInMinTree(n.right, needInvSet);
}

// Canonical key for common sub-expression sharing (CSE) across outputs
export function exprKey(n) {
  if (!n) return 'null';
  if (n.op === 'CONST') return `C:${n.val ? 1 : 0}`;
  if (n.op === 'LIT') return `L:${n.varIdx}_${n.neg ? 1 : 0}`;
  if (n.op === 'NAND_INV' || n.op === 'NOR_INV' || n.op === 'NOT') {
    return `${n.op}(${exprKey(n.arg)})`;
  }
  const kids = n.args ? n.args.map(exprKey) : [exprKey(n.left), exprKey(n.right)];
  kids.sort();
  return `${n.op}(${kids.join(',')})`;
}

export function countForestStats(treeList, needInvOut = null, enableShare = false) {
  const seen = enableShare ? new Set() : null;
  const needInv = needInvOut || new Set();
  let gates = 0;
  let pins = 0;

  function walk(n) {
    if (!n || n.op === 'CONST') return;
    if (n.op === 'LIT') {
      if (n.neg) needInv.add(n.varIdx);
      return;
    }
    if (seen) {
      const k = exprKey(n);
      if (seen.has(k)) return;
      seen.add(k);
    }
    gates += 1;
    if (n.op === 'NAND_INV' || n.op === 'NOR_INV') {
      pins += 2;
      walk(n.arg);
    } else if (n.op === 'NOT') {
      pins += 1;
      walk(n.arg);
    } else if (n.args) {
      pins += n.args.length;
      n.args.forEach(walk);
    } else {
      pins += 2;
      walk(n.left);
      walk(n.right);
    }
  }

  for (const t of treeList) walk(t);
  gates += needInv.size;
  pins += needInv.size;
  return { gates, pins };
}

export function evalTreeMask(n, varMasks, fullMask) {
  if (!n || n.op === 'CONST') return (n && n.val) ? fullMask : 0;
  if (n.op === 'LIT') return n.neg ? (~varMasks[n.varIdx] & fullMask) : varMasks[n.varIdx];
  if (n.op === 'NAND_INV' || n.op === 'NOR_INV' || n.op === 'NOT') {
    return (~evalTreeMask(n.arg, varMasks, fullMask)) & fullMask;
  }
  const vals = n.args
    ? n.args.map(ch => evalTreeMask(ch, varMasks, fullMask))
    : [evalTreeMask(n.left, varMasks, fullMask), evalTreeMask(n.right, varMasks, fullMask)];
  switch (n.op) {
    case 'AND':  return vals.reduce((a, b) => a & b, fullMask);
    case 'NAND': return (~vals.reduce((a, b) => a & b, fullMask)) & fullMask;
    case 'OR':   return vals.reduce((a, b) => a | b, 0);
    case 'NOR':  return (~vals.reduce((a, b) => a | b, 0)) & fullMask;
    case 'XOR':  return vals.reduce((a, b) => a ^ b, 0);
    case 'XNOR': return (~vals.reduce((a, b) => a ^ b, 0)) & fullMask;
    default:     return 0;
  }
}

export function buildMaskFromValues(values) {
  let mask = 0;
  for (let i = 0; i < values.length; i++) {
    if (normalizeBitVal(values[i]) === 1) mask |= (1 << i);
  }
  return mask;
}

export function buildCareMasksFromValues(values) {
  let onMask = 0;
  let careMask = 0;
  for (let i = 0; i < values.length; i++) {
    const v = normalizeBitVal(values[i]);
    if (v !== 'X') {
      careMask |= (1 << i);
      if (v === 1) onMask |= (1 << i);
    }
  }
  return { onMask, careMask };
}

export function buildVarMasks(nVars) {
  const total = 1 << nVars;
  const masks = [];
  for (let v = 0; v < nVars; v++) {
    let m = 0;
    for (let r = 0; r < total; r++) {
      if ((r >> (nVars - 1 - v)) & 1) m |= (1 << r);
    }
    masks.push(m);
  }
  return masks;
}

export function maskToValues(mask, totalRows) {
  const arr = [];
  for (let r = 0; r < totalRows; r++) arr.push((mask >> r) & 1);
  return arr;
}

// Build candidate trees for a single output using full gate library (XOR/XNOR/NAND/NOR/AND/OR/NOT)
// Respects don't-care (X) rows via (onMask, careMask) invariants so every candidate matches all strict 0/1 rows.
export function buildOptimalCandidates(outObj, varNames, allowMultiIn, tieForm = 'sop') {
  const nVars = varNames.length;
  const totalRows = 1 << nVars;
  const fullMask = (1 << totalRows) - 1;
  const varMasks = buildVarMasks(nVars);
  const { onMask, careMask } = buildCareMasksFromValues(outObj.values);
  const matchesSpec = (mask) => ((mask ^ onMask) & careMask) === 0;
  const dcs = outObj.dontCares || [];

  const cands = [];
  const seen = new Set();

  const tryPush = (rawTree) => {
    if (!rawTree) return;
    const t = normalizeMax4(rawTree);
    if (!matchesSpec(evalTreeMask(t, varMasks, fullMask))) return;
    const k = exprKey(t);
    if (seen.has(k)) return;
    seen.add(k);
    cands.push(t);
  };

  // 1. Constants (all-X defaults to 0; 1+X -> 1; 0+X -> 0)
  if (onMask === 0) { tryPush({ op: 'CONST', val: 0 }); return cands; }
  if (onMask === careMask) { tryPush({ op: 'CONST', val: 1 }); return cands; }

  // 2. Single literal
  for (let v = 0; v < nVars; v++) {
    if (matchesSpec(varMasks[v])) { tryPush({ op: 'LIT', varIdx: v, neg: false }); return cands; }
    if (matchesSpec((~varMasks[v]) & fullMask)) { tryPush({ op: 'LIT', varIdx: v, neg: true }); return cands; }
  }

  // 3. Single NAND / NOR gate (complement is a single product or sum term, exploiting don't-cares)
  const invOnes = outObj.zeros || [];
  const invZeros = outObj.ones || [];
  const qmInvSop = runQuineMcCluskey(invOnes, nVars, dcs);
  if (!qmInvSop.isConst && qmInvSop.implicants.length === 1) {
    const pat = qmInvSop.implicants[0].pattern;
    const lits = [];
    for (let i = 0; i < pat.length; i++) {
      if (pat[i] !== '-') lits.push({ op: 'LIT', varIdx: i, neg: pat[i] === '0' });
    }
    if (lits.length === 2) tryPush({ op: 'NAND', left: lits[0], right: lits[1] });
    else if (allowMultiIn && lits.length >= 3 && lits.length <= 4) tryPush({ op: 'NAND', args: lits });
  }
  const qmInvPos = runQuineMcCluskey(invZeros, nVars, dcs);
  if (!qmInvPos.isConst && qmInvPos.implicants.length === 1) {
    const pat = qmInvPos.implicants[0].pattern;
    const lits = [];
    for (let i = 0; i < pat.length; i++) {
      if (pat[i] !== '-') lits.push({ op: 'LIT', varIdx: i, neg: pat[i] === '1' });
    }
    if (lits.length === 2) tryPush({ op: 'NOR', left: lits[0], right: lits[1] });
    else if (allowMultiIn && lits.length >= 3 && lits.length <= 4) tryPush({ op: 'NOR', args: lits });
  }

  // 4. Exact linear / parity functions (XOR & XNOR over subsets of variables)
  for (let sub = 1; sub < (1 << nVars); sub++) {
    const idxs = [];
    let pm = 0;
    for (let v = 0; v < nVars; v++) {
      if ((sub >> v) & 1) { idxs.push(v); pm ^= varMasks[v]; }
    }
    if (idxs.length < 2) continue;
    const lits = idxs.map(v => ({ op: 'LIT', varIdx: v, neg: false }));
    if (matchesSpec(pm)) {
      if (allowMultiIn && idxs.length <= 4) tryPush({ op: 'XOR', args: lits });
      tryPush(buildBalancedTree(lits, 'XOR'));
      if (idxs.length === 3) {
        // Add all 3 pairings so shared 2-input XOR (like A^B in Full Adder) can be reused
        tryPush({ op: 'XOR', left: { op: 'XOR', left: lits[0], right: lits[1] }, right: lits[2] });
        tryPush({ op: 'XOR', left: { op: 'XOR', left: lits[0], right: lits[2] }, right: lits[1] });
        tryPush({ op: 'XOR', left: { op: 'XOR', left: lits[1], right: lits[2] }, right: lits[0] });
      }
    } else if (matchesSpec((~pm) & fullMask)) {
      if (allowMultiIn && idxs.length <= 4) tryPush({ op: 'XNOR', args: lits });
      if (idxs.length === 2) {
        tryPush({ op: 'XNOR', left: lits[0], right: lits[1] });
      } else if (idxs.length === 3) {
        tryPush({ op: 'XNOR', left: { op: 'XOR', left: lits[0], right: lits[1] }, right: lits[2] });
        tryPush({ op: 'XNOR', left: { op: 'XOR', left: lits[0], right: lits[2] }, right: lits[1] });
        tryPush({ op: 'XNOR', left: { op: 'XOR', left: lits[1], right: lits[2] }, right: lits[0] });
      } else {
        const tail = buildBalancedTree(lits.slice(0, -1), 'XOR');
        tryPush({ op: 'XNOR', left: tail, right: lits[lits.length - 1] });
      }
    }
  }

  // 5. Shannon-Davio XOR / XNOR decomposition: f = v ^ g when f(v=1) == ~f(v=0) on all care pairs
  function synthSimpleSubMask(subOnMask, subCareMask) {
    if (subOnMask === 0) return { op: 'CONST', val: 0 };
    if (subOnMask === subCareMask) return { op: 'CONST', val: 1 };
    for (let v = 0; v < nVars; v++) {
      if (((varMasks[v] ^ subOnMask) & subCareMask) === 0) return { op: 'LIT', varIdx: v, neg: false };
      if ((((~varMasks[v] & fullMask) ^ subOnMask) & subCareMask) === 0) return { op: 'LIT', varIdx: v, neg: true };
    }
    const subVals = [];
    const ones = [];
    const zeros = [];
    const subDcs = [];
    for (let r = 0; r < totalRows; r++) {
      if (!((subCareMask >> r) & 1)) {
        subVals.push('X');
        subDcs.push(r);
      } else if ((subOnMask >> r) & 1) {
        subVals.push(1);
        ones.push(r);
      } else {
        subVals.push(0);
        zeros.push(r);
      }
    }
    const subOut = {
      values: subVals,
      qmSop: runQuineMcCluskey(ones, nVars, subDcs),
      qmPos: runQuineMcCluskey(zeros, nVars, subDcs)
    };
    const tSop = normalizeMax4(buildMinExprTree(subOut, varNames, allowMultiIn ? 'sop' : 'sop2', 'sop'));
    const tPos = normalizeMax4(buildMinExprTree(subOut, varNames, allowMultiIn ? 'sop' : 'sop2', 'pos'));
    const sSop = countForestStats([tSop], null, true);
    const sPos = countForestStats([tPos], null, true);
    return (sSop.gates * 1000 + sSop.pins <= sPos.gates * 1000 + sPos.pins) ? tSop : tPos;
  }

  for (let v = 0; v < nVars; v++) {
    const step = 1 << (nVars - 1 - v);
    let isLinearXor = true;
    let gOnMask = 0;
    let gCareMask = 0;
    for (let r = 0; r < totalRows; r++) {
      if ((r & step) === 0) {
        const r1 = r | step;
        const c0 = (careMask >> r) & 1;
        const c1 = (careMask >> r1) & 1;
        const b0 = (onMask >> r) & 1;
        const b1 = (onMask >> r1) & 1;
        if (c0 && c1) {
          if (b0 === b1) { isLinearXor = false; break; }
          gCareMask |= (1 << r) | (1 << r1);
          if (b0) gOnMask |= (1 << r) | (1 << r1);
        } else if (c0) {
          gCareMask |= (1 << r) | (1 << r1);
          if (b0) gOnMask |= (1 << r) | (1 << r1);
        } else if (c1) {
          gCareMask |= (1 << r) | (1 << r1);
          if (!b1) gOnMask |= (1 << r) | (1 << r1);
        }
      }
    }
    if (isLinearXor) {
      const gTree = synthSimpleSubMask(gOnMask, gCareMask);
      const invGTree = synthSimpleSubMask((~gOnMask) & gCareMask, gCareMask);
      tryPush({ op: 'XOR', left: { op: 'LIT', varIdx: v, neg: false }, right: gTree });
      tryPush({ op: 'XNOR', left: { op: 'LIT', varIdx: v, neg: false }, right: invGTree });
    }
  }

  // 6. Majority / Full-Adder Carry factored forms: (a&b) | ((a^b)&c)
  if (nVars >= 3) {
    for (let i = 0; i < nVars; i++) {
      for (let j = i + 1; j < nVars; j++) {
        for (let k = 0; k < nVars; k++) {
          if (k === i || k === j) continue;
          const majMask = (varMasks[i] & varMasks[j]) | ((varMasks[i] ^ varMasks[j]) & varMasks[k]);
          if (matchesSpec(majMask)) {
            tryPush({
              op: 'OR',
              left: { op: 'AND', left: { op: 'LIT', varIdx: i, neg: false }, right: { op: 'LIT', varIdx: j, neg: false } },
              right: {
                op: 'AND',
                left: { op: 'XOR', left: { op: 'LIT', varIdx: i, neg: false }, right: { op: 'LIT', varIdx: j, neg: false } },
                right: { op: 'LIT', varIdx: k, neg: false }
              }
            });
          }
        }
      }
    }
  }

  // 7. Standard SOP & POS candidates (respecting 2-input vs multi-input constraint)
  const baseOrder = tieForm === 'pos' ? ['pos', 'sop'] : ['sop', 'pos'];
  for (const f of baseOrder) {
    if (allowMultiIn) tryPush(buildMinExprTree(outObj, varNames, 'sop', f));
    tryPush(buildMinExprTree(outObj, varNames, 'sop2', f));
  }

  // Fallback safeguard: guarantee candidate list is never empty
  if (cands.length === 0) {
    cands.push(normalizeMax4(buildMinExprTree(outObj, varNames, allowMultiIn ? 'sop' : 'sop2', tieForm)));
  }

  // Keep top compact candidates per output (up to 6) while preserving XOR-sharing candidates
  cands.sort((a, b) => {
    const sa = countForestStats([a], null, true);
    const sb = countForestStats([b], null, true);
    return (sa.gates * 1000 + sa.pins) - (sb.gates * 1000 + sb.pins);
  });
  return cands.slice(0, 6);
}

// Build the minimized forest for all outputs (shared CSE when mode is 'opt' or 'opt2')
export function buildMinimizedForest(a, mode, form) {
  const enableShare = mode === 'opt' || mode === 'opt2';
  const needInv = new Set();

  if (!enableShare) {
    const trees = a.outputs.map(o => ({
      outObj: o,
      tree: normalizeMax4(buildMinExprTree(o, a.varNames, mode, form))
    }));
    const stats = countForestStats(trees.map(x => x.tree), needInv, false);
    return { trees, needInv, totalGates: stats.gates, enableShare: false };
  }

  const allowMultiIn = mode === 'opt';
  const candLists = a.outputs.map(o => buildOptimalCandidates(o, a.varNames, allowMultiIn, form));

  // Check total Cartesian combinations for exact joint minimization
  let totalCombos = 1;
  for (const list of candLists) {
    totalCombos *= Math.max(1, list.length);
    if (totalCombos > 96) break;
  }

  let bestTrees = null;

  if (totalCombos <= 96) {
    let bestScore = Infinity;
    const cur = [];
    function search(idx) {
      if (idx === candLists.length) {
        const st = countForestStats(cur, null, true);
        const score = st.gates * 1000 + st.pins;
        if (score < bestScore) {
          bestScore = score;
          bestTrees = [...cur];
        }
        return;
      }
      for (const c of candLists[idx]) {
        cur.push(c);
        search(idx + 1);
        cur.pop();
      }
    }
    search(0);
  } else {
    // Fast greedy CSE selection + 1 coordinate-descent pass for larger multi-output circuits (e.g. 7-SEG)
    bestTrees = candLists.map(list => list[0]);
    for (let pass = 0; pass < 2; pass++) {
      for (let oi = 0; oi < candLists.length; oi++) {
        let bestC = bestTrees[oi];
        let bestScore = Infinity;
        for (const c of candLists[oi]) {
          bestTrees[oi] = c;
          const st = countForestStats(bestTrees, null, true);
          const score = st.gates * 1000 + st.pins;
          if (score < bestScore) {
            bestScore = score;
            bestC = c;
          }
        }
        bestTrees[oi] = bestC;
      }
    }
  }

  const trees = a.outputs.map((o, idx) => ({ outObj: o, tree: bestTrees[idx] }));
  const stats = countForestStats(bestTrees, needInv, true);
  return { trees, needInv, totalGates: stats.gates, enableShare: true };
}

// Convert any synthesized expression tree into clean, readable Boolean notation
export function formatTreeEquation(tree, varNames) {
  const prec = (n) => {
    if (!n || n.op === 'CONST' || n.op === 'LIT') return 5;
    if (n.op === 'NOT' || n.op === 'NAND_INV' || n.op === 'NOR_INV' || n.op === 'NAND' || n.op === 'NOR' || n.op === 'XNOR') return 4;
    if (n.op === 'AND' || n.op === 'AND_N') return 3;
    if (n.op === 'XOR') return 2;
    return 1; // OR / OR_N
  };

  const render = (n, parentPrec = 0, parentOp = '') => {
    if (!n || n.op === 'CONST') return String(n && n.val ? 1 : 0);
    if (n.op === 'LIT') {
      const v = varNames[n.varIdx] ?? `X${n.varIdx}`;
      return n.neg ? `${v}'` : v;
    }
    if (n.op === 'NOT' || n.op === 'NAND_INV' || n.op === 'NOR_INV') {
      const ch = n.arg;
      if (ch && ch.op === 'LIT' && !ch.neg) {
        return `${varNames[ch.varIdx] ?? `X${ch.varIdx}`}'`;
      }
      if (ch && ch.op === 'CONST') return ch.val ? '0' : '1';
      return `(${render(ch, 0, '')})'`;
    }
    const kids = n.args ? n.args : [n.left, n.right];
    if (n.op === 'NAND') {
      const inner = kids.map(k => render(k, 3, 'AND')).join(' · ');
      return `(${inner})'`;
    }
    if (n.op === 'NOR') {
      const inner = kids.map(k => render(k, 1, 'OR')).join(' + ');
      return `(${inner})'`;
    }
    if (n.op === 'XNOR') {
      const inner = kids.map(k => render(k, 2, 'XOR')).join(' ⊕ ');
      return `(${inner})'`;
    }
    const myPrec = prec(n);
    const sep = (n.op === 'AND' || n.op === 'AND_N') ? ' · '
      : (n.op === 'XOR' ? ' ⊕ ' : ' + ');
    const txt = kids.map(k => render(k, myPrec, n.op)).join(sep);
    return myPrec < parentPrec ? `(${txt})` : txt;
  };

  return render(tree, 0, '');
}
