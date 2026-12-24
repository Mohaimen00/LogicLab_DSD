// Pure IEEE 1164 VHDL (Dataflow, Behavioral, Structural) & self-checking testbench generator

import { SEG7_PINS, VHDL_RESERVED } from './constants.js';
import { esc, normalizeBitVal, getNodeInCount } from './utils.js';
import { buildMinimizedForest, exprKey } from './optimizer.js';

export function vhdlSafeId(raw, fallback) {
  let s = String(raw || '').replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+/, '');
  if (!s || /^[0-9]/.test(s)) s = `${fallback}_${s}`;
  s = s.replace(/_+/g, '_').replace(/_$/, '') || fallback;
  if (VHDL_RESERVED.has(s.toLowerCase())) s = `${s}_sig`;
  return s;
}

export function allocateVhdlPortIds(a) {
  const usedLower = new Set();
  const allocUnique = (raw, fallback) => {
    const base = vhdlSafeId(raw, fallback);
    let candidate = base;
    let suffix = 2;
    while (usedLower.has(candidate.toLowerCase()) || VHDL_RESERVED.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix++}`;
    }
    usedLower.add(candidate.toLowerCase());
    return candidate;
  };
  const inIds = a.varNames.map((v, i) => allocUnique(v, `in_${i}`));
  const outIds = a.outputs.map((o, i) => allocUnique(o.label, `out_${i}`));
  return { inIds, outIds, usedLower, allocUnique };
}

export function qmToVhdlExpr(qm, varIds) {
  if (qm.isConst) return qm.constVal ? "'1'" : "'0'";
  const terms = qm.implicants.map(imp => {
    const lits = [];
    for (let i = 0; i < imp.pattern.length; i++) {
      const ch = imp.pattern[i];
      if (ch === '-') continue;
      lits.push(ch === '1' ? varIds[i] : `(not ${varIds[i]})`);
    }
    if (lits.length === 0) return "'1'";
    if (lits.length === 1) return lits[0];
    return `(${lits.join(' and ')})`;
  });
  return terms.join(' or ');
}

export function qmToVhdlCond(qm, varIds) {
  if (qm.isConst) return qm.constVal ? 'true' : 'false';
  const terms = qm.implicants.map(imp => {
    const lits = [];
    for (let i = 0; i < imp.pattern.length; i++) {
      const ch = imp.pattern[i];
      if (ch === '-') continue;
      lits.push(`${varIds[i]} = '${ch}'`);
    }
    if (lits.length === 0) return 'true';
    if (lits.length === 1) return lits[0];
    return `(${lits.join(' and ')})`;
  });
  return terms.join(' or ');
}

export function getGateEntitySpec(type, nIn) {
  const k = type === 'NOT' ? 1 : Math.max(2, Math.min(4, Number(nIn) || 2));
  const name = type === 'NOT' ? 'INV_GATE' : `${type}${k}_GATE`;
  const inPorts = ['A', 'B', 'C', 'D'].slice(0, k);
  let expr = '';
  if (type === 'NOT') expr = 'not A';
  else if (type === 'AND') expr = inPorts.join(' and ');
  else if (type === 'OR') expr = inPorts.join(' or ');
  else if (type === 'NAND') expr = `not (${inPorts.join(' and ')})`;
  else if (type === 'NOR') expr = `not (${inPorts.join(' or ')})`;
  else if (type === 'XOR') expr = inPorts.join(' xor ');
  else if (type === 'XNOR') expr = `not (${inPorts.join(' xor ')})`;
  return { name, k, inPorts, expr };
}

export function buildStructuralData(a, inIds, outIds, usedLower = new Set(), ctx = {}) {
  const usedSpecs = new Map();
  const instances = [];
  const internalSigs = [];
  const directAssigns = [];
  let sigIdx = 1;
  let instIdx = 1;
  let subtitle = '';
  let emptyNote = '';

  const allocSig = () => {
    let s = `w${sigIdx++}`;
    while (usedLower.has(s.toLowerCase()) || VHDL_RESERVED.has(s.toLowerCase())) {
      s = `w${sigIdx++}`;
    }
    usedLower.add(s.toLowerCase());
    internalSigs.push(s);
    return s;
  };

  const registerGate = (type, nIn, inSigs, outSig) => {
    const spec = getGateEntitySpec(type, nIn);
    if (!usedSpecs.has(spec.name)) usedSpecs.set(spec.name, spec);
    instances.push({
      inst: `U${instIdx++}`,
      gateName: spec.name,
      inPorts: spec.inPorts,
      inSigs,
      outSig
    });
  };

  if (ctx.vhdlStructSource === 'board') {
    const styleDesc = 'Board Circuit';
    subtitle = `Structural (${styleDesc})`;

    if (ctx.appMode === 'spec') {
      emptyNote = 'Board Circuit is out of sync in Custom Table / Equation mode. Switch Source to "Minimized" or click "Build Circuit".';
      outIds.forEach(portName => {
        directAssigns.push(`  ${portName} <= '0';`);
      });
      return { usedSpecs, instances, internalSigs, directAssigns, subtitle, emptyNote };
    }

    const inputNodes = ctx.nodes
      .filter(n => n.type === 'INPUT')
      .sort((x, y) => x.label.localeCompare(y.label) || x.y - y.y);
    const nodeSig = new Map();
    inputNodes.forEach((nd, i) => {
      nodeSig.set(nd.id, inIds[i] || vhdlSafeId(nd.label, `in_${i}`));
    });
    for (const nd of ctx.nodes) {
      if (nd.type === 'CONST') {
        nodeSig.set(nd.id, nd.value ? "'1'" : "'0'");
      }
    }

    const inWires = new Map();
    for (const w of ctx.wires) {
      if (!inWires.has(w.to)) inWires.set(w.to, new Map());
      inWires.get(w.to).set(w.toPin, w.from);
    }

    const gateNodes = ctx.nodes
      .filter(n => !['INPUT', 'OUTPUT', '7SEG', 'CONST'].includes(n.type))
      .sort((x, y) => x.x - y.x || x.y - y.y);

    for (const g of gateNodes) {
      nodeSig.set(g.id, allocSig());
    }

    for (const g of gateNodes) {
      const nIn = getNodeInCount(g);
      const pinMap = inWires.get(g.id) || new Map();
      const inSigs = [];
      for (let p = 0; p < nIn; p++) {
        const srcId = pinMap.get(p);
        inSigs.push(srcId !== undefined && nodeSig.has(srcId) ? nodeSig.get(srcId) : "'0'");
      }
      registerGate(g.type, nIn, inSigs, nodeSig.get(g.id));
    }

    const outNodes = ctx.nodes
      .filter(n => n.type === 'OUTPUT' || n.type === '7SEG')
      .sort((x, y) => x.y - y.y || x.x - y.x);

    let outCursor = 0;
    for (const o of outNodes) {
      const pinMap = inWires.get(o.id) || new Map();
      if (o.type === 'OUTPUT') {
        const portName = outIds[outCursor++] || vhdlSafeId(o.label, `out_${outCursor}`);
        const srcId = pinMap.get(0);
        const drv = srcId !== undefined && nodeSig.has(srcId) ? nodeSig.get(srcId) : "'0'";
        directAssigns.push(`  ${portName} <= ${drv};`);
      } else {
        for (let p = 0; p < 7; p++) {
          const portName = outIds[outCursor++] || `seg_${SEG7_PINS[p]}`;
          const srcId = pinMap.get(p);
          const drv = srcId !== undefined && nodeSig.has(srcId) ? nodeSig.get(srcId) : "'0'";
          directAssigns.push(`  ${portName} <= ${drv};`);
        }
      }
    }
  } else {
    // Default: Structural from Minimized Circuit
    const styleNames = {
      opt: 'Minimized (Fewest Gates)',
      opt2: 'Minimized (2-Input Only)',
      sop2: '2-Input Gates',
      sop: '2-4 Input Gates (SOP / POS)',
      nand: 'NAND Only',
      nor: 'NOR Only'
    };
    subtitle = (ctx.implMode === 'sop2' || ctx.implMode === 'sop')
      ? `Structural (Minimized ${ctx.minForm.toUpperCase()} • ${styleNames[ctx.implMode]})`
      : `Structural (${styleNames[ctx.implMode] || 'Minimized'})`;

    const forest = buildMinimizedForest(a, ctx.implMode, ctx.minForm);
    const { trees, needInv, enableShare } = forest;

    const invSigMap = new Map();
    const invGateType = ctx.implMode === 'nand' ? 'NAND' : (ctx.implMode === 'nor' ? 'NOR' : 'NOT');
    a.varNames.forEach((_, idx) => {
      if (needInv.has(idx)) {
        const s = allocSig();
        invSigMap.set(idx, s);
        if (invGateType === 'NOT') {
          registerGate('NOT', 1, [inIds[idx]], s);
        } else {
          registerGate(invGateType, 2, [inIds[idx], inIds[idx]], s);
        }
      }
    });

    const sharedSigs = enableShare ? new Map() : null;

    const emitNode = (n, targetOutPort = null) => {
      if (!n || n.op === 'CONST') {
        const lit = n && n.val ? "'1'" : "'0'";
        if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${lit};`);
        return lit;
      }
      if (n.op === 'LIT') {
        const sig = n.neg ? invSigMap.get(n.varIdx) : inIds[n.varIdx];
        if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${sig};`);
        return sig;
      }
      if (sharedSigs) {
        const k = exprKey(n);
        if (sharedSigs.has(k)) {
          const existing = sharedSigs.get(k);
          if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${existing};`);
          return existing;
        }
      }
      if (n.op === 'NAND_INV' || n.op === 'NOR_INV') {
        const chSig = emitNode(n.arg, null);
        const outSig = (!sharedSigs && targetOutPort) ? targetOutPort : allocSig();
        const gType = n.op === 'NAND_INV' ? 'NAND' : 'NOR';
        registerGate(gType, 2, [chSig, chSig], outSig);
        if (sharedSigs) {
          sharedSigs.set(exprKey(n), outSig);
          if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${outSig};`);
        }
        return outSig;
      }
      if (n.args) {
        const chSigs = n.args.map(ch => emitNode(ch, null));
        const outSig = (!sharedSigs && targetOutPort) ? targetOutPort : allocSig();
        registerGate(n.op, chSigs.length, chSigs, outSig);
        if (sharedSigs) {
          sharedSigs.set(exprKey(n), outSig);
          if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${outSig};`);
        }
        return outSig;
      }
      const lSig = emitNode(n.left, null);
      const rSig = emitNode(n.right, null);
      const outSig = (!sharedSigs && targetOutPort) ? targetOutPort : allocSig();
      registerGate(n.op, 2, [lSig, rSig], outSig);
      if (sharedSigs) {
        sharedSigs.set(exprKey(n), outSig);
        if (targetOutPort) directAssigns.push(`  ${targetOutPort} <= ${outSig};`);
      }
      return outSig;
    };

    trees.forEach((item, oi) => {
      emitNode(item.tree, outIds[oi]);
    });
  }

  return { usedSpecs, instances, internalSigs, directAssigns, subtitle, emptyNote };
}

export function getActiveVhdlLabel(ctx = {}) {
  if (ctx.vhdlArch === 'dataflow') {
    const map = { bool: 'Dataflow (Boolean <=)', when: 'Dataflow (when / else)', with: 'Dataflow (with / select)' };
    return map[ctx.vhdlDataflowMode] || 'Dataflow';
  }
  if (ctx.vhdlArch === 'behavioral') {
    const map = { if: 'Behavioral (if / else)', case: 'Behavioral (case / when)' };
    return map[ctx.vhdlBehavMode] || 'Behavioral';
  }
  const src = ctx.vhdlStructSource === 'board' ? 'Board Circuit' : 'Minimized Circuit';
  return `Structural (${src})`;
}

export function generateVhdlDesign(a, ctx = {}) {
  const { inIds, outIds, usedLower, allocUnique } = allocateVhdlPortIds(a);
  const ports = [
    ...inIds.map(id => `    ${id.padEnd(10)} : in  STD_LOGIC`),
    ...outIds.map(id => `    ${id.padEnd(10)} : out STD_LOGIC`)
  ];
  const totalRows = 1 << a.varNames.length;
  const styleTitle = getActiveVhdlLabel(ctx);

  const commentHeader = [
    '-- ============================================================================',
    `-- LogicLab DSD — VHDL Design (${styleTitle})`,
    '-- Created with LogicLab DSD by Mohaimen00',
    '-- ============================================================================'
  ];

  const headerLines = [
    ...commentHeader,
    'library IEEE;',
    'use IEEE.STD_LOGIC_1164.ALL;',
    ''
  ];

  const entityLines = [
    'entity logiclab_design is',
    '  port (',
    ports.join(';\n'),
    '  );',
    'end entity logiclab_design;',
    ''
  ];

  // 1. DATAFLOW ARCHITECTURE
  if (ctx.vhdlArch === 'dataflow') {
    if (ctx.vhdlDataflowMode === 'when') {
      const assigns = a.outputs.map((o, i) => {
        if (o.qmSop.isConst) return `  ${outIds[i]} <= '${o.qmSop.constVal}';`;
        return `  ${outIds[i]} <= '1' when (${qmToVhdlCond(o.qmSop, inIds)}) else\n${' '.repeat(outIds[i].length + 5)}'0';`;
      });
      return [
        ...headerLines,
        ...entityLines,
        'architecture Dataflow of logiclab_design is',
        'begin',
        ...assigns,
        'end architecture Dataflow;'
      ].join('\n');
    }

    if (ctx.vhdlDataflowMode === 'with') {
      const nVars = inIds.length;
      const selId = allocUnique('sel', 'sel_vec');
      const selDecl = nVars === 1
        ? `  signal ${selId} : STD_LOGIC;`
        : `  signal ${selId} : STD_LOGIC_VECTOR(${nVars - 1} downto 0);`;
      const selAssign = `  ${selId} <= ${inIds.join(' & ')};`;
      const withBlocks = a.outputs.map((o, i) => {
        const rows = [];
        for (let r = 0; r < totalRows; r++) {
          const rv = normalizeBitVal(o.values[r]);
          const bit = rv === 'X' ? '-' : String(rv);
          const pat = nVars === 1
            ? `'${r}'`
            : `"${r.toString(2).padStart(nVars, '0')}"`;
          const prefix = r === 0 ? `  with ${selId} select\n    ${outIds[i]} <= ` : `            `;
          rows.push(`${prefix}'${bit}' when ${pat},`);
        }
        rows.push(`            '0' when others;`);
        return rows.join('\n');
      });

      return [
        ...headerLines,
        ...entityLines,
        'architecture Dataflow of logiclab_design is',
        selDecl,
        'begin',
        selAssign,
        '',
        withBlocks.join('\n\n'),
        'end architecture Dataflow;'
      ].join('\n');
    }

    // Default Dataflow: concurrent Boolean equations
    const assigns = a.outputs.map((o, i) => `  ${outIds[i]} <= ${qmToVhdlExpr(o.qmSop, inIds)};`);
    return [
      ...headerLines,
      ...entityLines,
      'architecture Dataflow of logiclab_design is',
      'begin',
      ...assigns,
      'end architecture Dataflow;'
    ].join('\n');
  }

  // 2. BEHAVIORAL ARCHITECTURE
  if (ctx.vhdlArch === 'behavioral') {
    const sensList = inIds.join(', ');

    if (ctx.vhdlBehavMode === 'case') {
      const nVars = inIds.length;
      const selId = nVars >= 2 ? allocUnique('sel', 'sel_vec') : '';
      const varDecl = nVars >= 2
        ? [`    variable ${selId} : STD_LOGIC_VECTOR(${nVars - 1} downto 0);`]
        : [];
      const varAssign = nVars >= 2
        ? [`    ${selId} := ${inIds.join(' & ')};`]
        : [];
      const caseTarget = nVars === 1 ? inIds[0] : selId;

      const whenLines = [];
      for (let r = 0; r < totalRows; r++) {
        const pat = nVars === 1
          ? `'${r}'`
          : `"${r.toString(2).padStart(nVars, '0')}"`;
        whenLines.push(`      when ${pat} =>`);
        a.outputs.forEach((o, i) => {
          const rv = normalizeBitVal(o.values[r]);
          const bit = rv === 'X' ? '-' : String(rv);
          whenLines.push(`        ${outIds[i]} <= '${bit}';`);
        });
      }
      whenLines.push('      when others =>');
      a.outputs.forEach((_, i) => {
        whenLines.push(`        ${outIds[i]} <= '0';`);
      });

      return [
        ...headerLines,
        ...entityLines,
        'architecture Behavioral of logiclab_design is',
        'begin',
        `  process(${sensList})`,
        ...varDecl,
        '  begin',
        ...varAssign,
        `    case ${caseTarget} is`,
        ...whenLines,
        '    end case;',
        '  end process;',
        'end architecture Behavioral;'
      ].join('\n');
    }

    // Behavioral: if / else process
    const ifBlocks = a.outputs.map((o, i) => {
      if (o.qmSop.isConst) {
        return `    ${outIds[i]} <= '${o.qmSop.constVal}';`;
      }
      return [
        `    if (${qmToVhdlCond(o.qmSop, inIds)}) then`,
        `      ${outIds[i]} <= '1';`,
        '    else',
        `      ${outIds[i]} <= '0';`,
        '    end if;'
      ].join('\n');
    });

    return [
      ...headerLines,
      ...entityLines,
      'architecture Behavioral of logiclab_design is',
      'begin',
      `  process(${sensList})`,
      '  begin',
      ifBlocks.join('\n\n'),
      '  end process;',
      'end architecture Behavioral;'
    ].join('\n');
  }

  // 3. STRUCTURAL ARCHITECTURE (Compact Gate Entities + Direct Instantiation)
  const st = buildStructuralData(a, inIds, outIds, usedLower, ctx);
  const gateDefs = [];

  for (const spec of st.usedSpecs.values()) {
    gateDefs.push([
      'library IEEE;',
      'use IEEE.STD_LOGIC_1164.ALL;',
      `entity ${spec.name} is`,
      `  port (${spec.inPorts.join(', ')} : in STD_LOGIC; Y : out STD_LOGIC);`,
      'end entity;',
      `architecture Gate of ${spec.name} is`,
      'begin',
      `  Y <= ${spec.expr};`,
      'end architecture;',
      ''
    ].join('\n'));
  }

  const sigLines = st.internalSigs.length > 0
    ? [`  signal ${st.internalSigs.join(', ')} : STD_LOGIC;`]
    : [];

  const instLines = st.instances.map(item => {
    const args = [...item.inSigs, item.outSig].join(', ');
    return `  ${item.inst}: entity work.${item.gateName} port map (${args});`;
  });

  const bodyLines = [];
  if (st.emptyNote) bodyLines.push(`  -- ${st.emptyNote}`);
  if (instLines.length > 0) bodyLines.push(...instLines);
  if (st.directAssigns.length > 0) {
    if (instLines.length > 0) bodyLines.push('');
    bodyLines.push(...st.directAssigns);
  }

  return [
    ...commentHeader,
    '',
    ...gateDefs,
    '-- Top-Level Design Entity',
    'library IEEE;',
    'use IEEE.STD_LOGIC_1164.ALL;',
    '',
    ...entityLines,
    'architecture Structural of logiclab_design is',
    ...sigLines,
    'begin',
    ...bodyLines,
    'end architecture Structural;'
  ].join('\n');
}

export function generateVhdlTestbench(a, ctx = {}) {
  const { inIds, outIds } = allocateVhdlPortIds(a);
  const totalRows = 1 << a.varNames.length;
  const targetLabel = getActiveVhdlLabel(ctx);

  const compPorts = [
    ...inIds.map(id => `      ${id.padEnd(10)} : in  STD_LOGIC`),
    ...outIds.map(id => `      ${id.padEnd(10)} : out STD_LOGIC`)
  ];
  const sigDecls = [
    ...inIds.map(id => `  signal tb_${id.padEnd(8)} : STD_LOGIC := '0';`),
    ...outIds.map(id => `  signal tb_${id.padEnd(8)} : STD_LOGIC;`)
  ];
  const portMaps = [
    ...inIds.map(id => `      ${id.padEnd(10)} => tb_${id}`),
    ...outIds.map(id => `      ${id.padEnd(10)} => tb_${id}`)
  ];

  const stimLines = [];
  for (let r = 0; r < totalRows; r++) {
    const bits = [];
    for (let v = 0; v < inIds.length; v++) {
      const bit = (r >> (inIds.length - 1 - v)) & 1;
      bits.push(`tb_${inIds[v]} <= '${bit}';`);
    }
    stimLines.push(`    -- Vector ${r}`);
    stimLines.push(`    ${bits.join(' ')}`);
    stimLines.push('    wait for 10 ns;');
    a.outputs.forEach((o, oi) => {
      const rv = normalizeBitVal(o.values[r]);
      if (rv === 'X') {
        stimLines.push(`    -- ${outIds[oi]} is don't-care (X) at vector ${r} (skipped)`);
      } else {
        stimLines.push(`    assert tb_${outIds[oi]} = '${rv}' report "Mismatch on ${outIds[oi]} at vector ${r}" severity error;`);
      }
    });
  }

  return [
    '-- ============================================================================',
    '-- LogicLab DSD — Exhaustive 2^N Self-Checking VHDL Testbench',
    `-- Compatible with: ${targetLabel}`,
    '-- Created with LogicLab DSD by Mohaimen00',
    '-- ============================================================================',
    'library IEEE;',
    'use IEEE.STD_LOGIC_1164.ALL;',
    '',
    'entity tb_logiclab_design is',
    'end entity tb_logiclab_design;',
    '',
    'architecture Sim of tb_logiclab_design is',
    '  component logiclab_design is',
    '    port (',
    compPorts.join(';\n'),
    '    );',
    '  end component;',
    '',
    ...sigDecls,
    'begin',
    '  UUT: logiclab_design',
    '    port map (',
    portMaps.join(',\n'),
    '    );',
    '',
    '  stim_proc: process',
    '  begin',
    ...stimLines,
    '    report "All test vectors passed!" severity note;',
    '    wait;',
    '  end process;',
    'end architecture Sim;'
  ].join('\n');
}

export function highlightVhdl(code) {
  const kwSet = new Set([
    'library', 'use', 'entity', 'is', 'port', 'in', 'out', 'end', 'architecture',
    'of', 'begin', 'signal', 'component', 'map', 'process', 'wait', 'for',
    'assert', 'report', 'severity', 'and', 'or', 'not', 'nand', 'nor', 'xor',
    'xnor', 'all', 'error', 'note',
    'when', 'else', 'with', 'select', 'if', 'then', 'elsif', 'case',
    'variable', 'others', 'downto'
  ]);
  const typeSet = new Set(['IEEE', 'STD_LOGIC', 'STD_LOGIC_1164', 'STD_LOGIC_VECTOR', 'ns']);
  const tokenRe = /'[^']*'|"[^"]*"|\b[a-zA-Z_][a-zA-Z0-9_]*\b/g;

  return code.split('\n').map(line => {
    const cIdx = line.indexOf('--');
    const codePart = cIdx >= 0 ? line.slice(0, cIdx) : line;
    const commentPart = cIdx >= 0 ? line.slice(cIdx) : '';

    let out = '';
    let last = 0;
    let m;
    tokenRe.lastIndex = 0;
    while ((m = tokenRe.exec(codePart)) !== null) {
      if (m.index > last) out += esc(codePart.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith("'") || tok.startsWith('"')) {
        out += `<span class="vhdl-lit">${esc(tok)}</span>`;
      } else if (kwSet.has(tok.toLowerCase())) {
        out += `<span class="vhdl-kw">${esc(tok)}</span>`;
      } else if (typeSet.has(tok)) {
        out += `<span class="vhdl-type">${esc(tok)}</span>`;
      } else {
        out += esc(tok);
      }
      last = m.index + tok.length;
    }
    if (last < codePart.length) out += esc(codePart.slice(last));
    if (commentPart) out += `<span class="vhdl-comment">${esc(commentPart)}</span>`;
    return out;
  }).join('\n');
}
