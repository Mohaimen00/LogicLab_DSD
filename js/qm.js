// Exact Quine-McCluskey minimizer with don't-care (X) & MRV cyclic-core support

export function countLiterals(pattern) {
  let c = 0;
  for (let i = 0; i < pattern.length; i++) if (pattern[i] !== '-') c++;
  return c;
}

export function patternCovers(pattern, minterm, nVars) {
  for (let i = 0; i < nVars; i++) {
    const ch = pattern[i];
    if (ch === '-') continue;
    const bit = (minterm >> (nVars - 1 - i)) & 1;
    if (bit !== Number(ch)) return false;
  }
  return true;
}

export function patternToMinterms(pattern, nVars) {
  const res = [];
  const total = 1 << nVars;
  for (let m = 0; m < total; m++) {
    if (patternCovers(pattern, m, nVars)) res.push(m);
  }
  return res;
}

export function runQuineMcCluskey(targetMinterms, nVars, dontCareMinterms = []) {
  const total = 1 << nVars;
  const targetSet = new Set(targetMinterms);
  const cleanTargets = Array.from(targetSet);
  const allAllowed = Array.from(new Set([...cleanTargets, ...dontCareMinterms]));

  if (cleanTargets.length === 0) {
    return { isConst: true, constVal: 0, implicants: [] };
  }
  if (allAllowed.length === total) {
    return { isConst: true, constVal: 1, implicants: [] };
  }

  // Group all allowed minterms (targets + don't-cares) by count of 1s
  let groups = new Map();
  for (const m of allAllowed) {
    const bin = m.toString(2).padStart(nVars, '0');
    const ones = (bin.match(/1/g) || []).length;
    if (!groups.has(ones)) groups.set(ones, new Map());
    groups.get(ones).set(bin, new Set([m]));
  }

  const primeImplicants = new Map();

  while (groups.size > 0) {
    const nextGroups = new Map();
    const combined = new Set();
    const keys = Array.from(groups.keys()).sort((a, b) => a - b);

    for (let ki = 0; ki < keys.length; ki++) {
      const k1 = keys[ki];
      const k2 = k1 + 1;
      const g1 = groups.get(k1);
      const g2 = groups.get(k2);
      if (!g2) continue;

      for (const [p1, s1] of g1.entries()) {
        for (const [p2, s2] of g2.entries()) {
          let diffIdx = -1;
          let diffs = 0;
          for (let i = 0; i < nVars; i++) {
            if (p1[i] !== p2[i]) {
              diffs++;
              diffIdx = i;
              if (diffs > 1) break;
            }
          }
          if (diffs === 1) {
            combined.add(p1);
            combined.add(p2);
            const np = p1.slice(0, diffIdx) + '-' + p1.slice(diffIdx + 1);
            const merged = new Set([...s1, ...s2]);
            const ones = (np.match(/1/g) || []).length;
            if (!nextGroups.has(ones)) nextGroups.set(ones, new Map());
            nextGroups.get(ones).set(np, merged);
          }
        }
      }
    }

    for (const g of groups.values()) {
      for (const [pat, mset] of g.entries()) {
        if (!combined.has(pat)) primeImplicants.set(pat, mset);
      }
    }
    groups = nextGroups;
  }

  // Only keep prime implicants that cover at least one required target minterm
  const piList = Array.from(primeImplicants.entries())
    .map(([pattern, mset]) => {
      const minterms = Array.from(mset).sort((a, b) => a - b);
      const coveredTargets = minterms.filter(m => targetSet.has(m));
      return {
        pattern,
        minterms,
        coveredTargets,
        lits: countLiterals(pattern)
      };
    })
    .filter(pi => pi.coveredTargets.length > 0);

  // Essential prime implicants over required target minterms only
  const chosen = [];
  const covered = new Set();

  for (const m of cleanTargets) {
    const covering = piList.filter(pi => pi.coveredTargets.includes(m));
    if (covering.length === 1 && !chosen.includes(covering[0])) {
      chosen.push(covering[0]);
      covering[0].coveredTargets.forEach(x => covered.add(x));
    }
  }

  const remaining = cleanTargets.filter(m => !covered.has(m));
  if (remaining.length > 0) {
    const cand = piList
      .filter(pi => !chosen.includes(pi) && pi.coveredTargets.some(m => !covered.has(m)))
      .sort((a, b) => b.coveredTargets.length - a.coveredTargets.length || a.lits - b.lits);
    let bestPick = null;
    let bestScore = Infinity;

    function search(remSet, curPick, curLits) {
      if (remSet.size === 0) {
        const score = curPick.length * 100 + curLits;
        if (score < bestScore) {
          bestScore = score;
          bestPick = [...curPick];
        }
        return;
      }
      if (curPick.length * 100 + curLits >= bestScore) return;

      // MRV: pick the uncovered target minterm covered by the fewest candidate PIs
      let bestCovers = null;
      for (const m of remSet) {
        const covers = cand.filter(pi => pi.coveredTargets.includes(m));
        if (!bestCovers || covers.length < bestCovers.length) {
          bestCovers = covers;
          if (bestCovers.length <= 1) break;
        }
      }
      if (!bestCovers || bestCovers.length === 0) return;

      for (const pi of bestCovers) {
        const nextRem = new Set(remSet);
        pi.coveredTargets.forEach(m => nextRem.delete(m));
        curPick.push(pi);
        search(nextRem, curPick, curLits + pi.lits);
        curPick.pop();
      }
    }

    search(new Set(remaining), [], 0);
    if (bestPick) chosen.push(...bestPick);
  }

  chosen.sort((a, b) => a.lits - b.lits || a.pattern.localeCompare(b.pattern));
  return { isConst: false, constVal: null, implicants: chosen };
}

export function formatTerm(pattern, varNames, mode = 'sop') {
  const parts = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '-') continue;
    const v = varNames[i];
    if (mode === 'sop') {
      parts.push(ch === '1' ? v : `${v}'`);
    } else {
      // POS maxterm: 0 -> A, 1 -> A'
      parts.push(ch === '0' ? v : `${v}'`);
    }
  }
  if (parts.length === 0) return mode === 'sop' ? '1' : '0';
  return mode === 'sop' ? parts.join('·') : `(${parts.join(' + ')})`;
}

export function formatEquation(qm, varNames, mode = 'sop') {
  if (qm.isConst) {
    if (mode === 'sop') return String(qm.constVal);
    return qm.constVal === 1 ? '0' : '1';
  }
  const terms = qm.implicants.map(imp => formatTerm(imp.pattern, varNames, mode));
  return mode === 'sop' ? terms.join(' + ') : terms.join(' · ');
}
