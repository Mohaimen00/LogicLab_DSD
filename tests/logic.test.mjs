// Pure ES module unit test suite for LogicLab DSD.
// Runs in both browsers (via tests/runner.html) and Node.js (`node tests/logic.test.mjs`).

import { runQuineMcCluskey, formatEquation } from '../js/qm.js';
import { parseBooleanEquation } from '../js/parser.js';
import {
  buildMinimizedForest, buildCareMasksFromValues, buildVarMasks, evalTreeMask
} from '../js/optimizer.js';
import {
  allocateVhdlPortIds, generateVhdlDesign, generateVhdlTestbench
} from '../js/vhdl.js';
import { rowToWaveCycle } from '../js/utils.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function assertEq(actual, expected, msg) {
  const sa = JSON.stringify(actual);
  const sb = JSON.stringify(expected);
  if (sa !== sb) throw new Error(`${msg} | got=${sa} expected=${sb}`);
}

export function runAllTests() {
  const results = [];
  const test = (name, fn) => {
    fn();
    results.push({ name, ok: true });
  };

  // 1. Quine-McCluskey & Don't-Care edge cases
  test('QM: all-X, 1+X, 0+X constant simplification', () => {
    for (let n = 1; n <= 4; n++) {
      const total = 1 << n;
      const allDcs = Array.from({ length: total }, (_, i) => i);
      const qAllX = runQuineMcCluskey([], n, allDcs);
      assertEq(qAllX.isConst, true, `allX n=${n} isConst`);
      assertEq(qAllX.constVal, 0, `allX n=${n} constVal`);

      const qOneX = runQuineMcCluskey([0], n, allDcs.slice(1));
      assertEq(qOneX.isConst, true, `oneX n=${n} isConst`);
      assertEq(qOneX.constVal, 1, `oneX n=${n} constVal`);
    }
  });

  test('QM: exact 4-var cyclic core finds 4 prime implicants', () => {
    const cyclic = [0, 1, 5, 7, 15, 14, 10, 8];
    const qm = runQuineMcCluskey(cyclic, 4, []);
    assertEq(qm.isConst, false, 'cyclic isConst');
    assertEq(qm.implicants.length, 4, 'cyclic exact min cover');
  });

  // 2. Fuzz test: 60 random 3/4-var 0/1/X truth tables across all 6 gate styles x 2 forms
  test('Optimizer: 60 random 0/1/X truth tables x 6 modes x 2 forms match care mask', () => {
    const modes = ['opt', 'opt2', 'sop2', 'sop', 'nand', 'nor'];
    const forms = ['sop', 'pos'];
    const vars = ['A', 'B', 'C', 'D'];
    let seed = 424242;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let t = 0; t < 60; t++) {
      const n = t < 20 ? 3 : 4;
      const total = 1 << n;
      const varNames = vars.slice(0, n);
      const values = [];
      const ones = [], zeros = [], dontCares = [];
      for (let r = 0; r < total; r++) {
        const p = rand();
        const v = p < 0.35 ? 0 : (p < 0.7 ? 1 : 'X');
        values.push(v);
        if (v === 1) ones.push(r);
        else if (v === 0) zeros.push(r);
        else dontCares.push(r);
      }
      const qmSop = runQuineMcCluskey(ones, n, dontCares);
      const qmPos = runQuineMcCluskey(zeros, n, dontCares);
      const a = {
        varNames,
        outputs: [{ label: 'F', values, ones, zeros, dontCares, qmSop, qmPos }]
      };
      const varMasks = buildVarMasks(n);
      const fullMask = (1 << total) - 1;
      const { onMask, careMask } = buildCareMasksFromValues(values);
      const oneSet = new Set(ones);

      if (!qmSop.isConst) {
        for (const imp of qmSop.implicants) {
          assert(imp.minterms.some(m => oneSet.has(m)), `pure-X PI in fuzz ${t}`);
        }
      }

      for (const mode of modes) {
        for (const form of forms) {
          const f = buildMinimizedForest(a, mode, form);
          const got = evalTreeMask(f.trees[0].tree, varMasks, fullMask);
          assertEq((got ^ onMask) & careMask, 0, `fuzz ${t} ${mode}/${form}`);
        }
      }
    }
  });

  // 3. Boolean equation parser
  test('Parser: keywords, implicit AND, F= prefix, renamed labels & errors', () => {
    const p1 = parseBooleanEquation("F = ((a and b) xor c)");
    assert(p1.ok, 'p1 ok');
    assertEq(p1.evalAst(p1.ast, { A: 1, B: 1, C: 1 }), 0, 'p1 eval 111');
    assertEq(p1.evalAst(p1.ast, { A: 1, B: 0, C: 1 }), 1, 'p1 eval 101');

    const p2 = parseBooleanEquation("Y = S' D0 + S D1", ['S', 'D0', 'D1']);
    assert(p2.ok, 'p2 ok');
    assertEq(p2.evalAst(p2.ast, { S: 0, D0: 1, D1: 0 }), 1, 'p2 mux S=0');
    assertEq(p2.evalAst(p2.ast, { S: 1, D0: 1, D1: 0 }), 0, 'p2 mux S=1');

    assertEq(parseBooleanEquation('').ok, false, 'empty error');
    assertEq(parseBooleanEquation('(A + B').ok, false, 'unbalanced paren');
    assertEq(parseBooleanEquation('A + UNKNOWN').ok, false, 'unknown var');
  });

  // 4. VHDL identifier sanitization, don't-care literals & testbench skip
  test('VHDL: reserved words, case/sel collisions, X literals & testbench sync', () => {
    const tricky = {
      varNames: ['in', 'select', 'sel', 'A'],
      outputs: [
        {
          label: 'a', values: Array(16).fill(0).map((v, i) => i === 0 ? 'X' : v),
          ones: [], zeros: Array.from({ length: 15 }, (_, i) => i + 1), dontCares: [0],
          qmSop: { isConst: true, constVal: 0, implicants: [] },
          qmPos: { isConst: true, constVal: 1, implicants: [] }
        },
        {
          label: 'SEL', values: Array(16).fill(1),
          ones: Array.from({ length: 16 }, (_, i) => i), zeros: [], dontCares: [],
          qmSop: { isConst: true, constVal: 1, implicants: [] },
          qmPos: { isConst: true, constVal: 0, implicants: [] }
        }
      ]
    };
    const { inIds, outIds } = allocateVhdlPortIds(tricky);
    const allLower = [...inIds, ...outIds].map(x => x.toLowerCase());
    assertEq(new Set(allLower).size, allLower.length, 'port IDs unique');
    assertEq(inIds[0], 'in_sig', 'reserved in');
    assertEq(inIds[1], 'select_sig', 'reserved select');

    const withCode = generateVhdlDesign(tricky, { vhdlArch: 'dataflow', vhdlDataflowMode: 'with' });
    assert(withCode.includes("'-' when \"0000\""), 'with/select don\'t-care literal');
    const selMatch = withCode.match(/signal\s+([a-zA-Z0-9_]+)\s*:\s*STD_LOGIC_VECTOR/);
    assert(selMatch && !allLower.includes(selMatch[1].toLowerCase()), 'sel collision avoided');

    const tbCode = generateVhdlTestbench(tricky, { vhdlArch: 'dataflow', vhdlDataflowMode: 'with' });
    assert(tbCode.includes("don't-care (X) at vector 0 (skipped)"), 'TB skips X assert');
    for (const pid of [...inIds, ...outIds]) {
      assert(tbCode.includes(`${pid.padEnd(10)} => tb_${pid}`), `TB matches port ${pid}`);
    }
  });

  // 5. Gray-code inverse helper
  test('Utils: rowToWaveCycle inverts binaryToGray for 1..4 variables', () => {
    for (let c = 0; c < 16; c++) {
      const g = c ^ (c >> 1);
      assertEq(rowToWaveCycle(g, 'gray'), c, `gray inverse c=${c}`);
      assertEq(rowToWaveCycle(c, 'binary'), c, `binary identity c=${c}`);
    }
  });

  return results;
}

// Auto-run when invoked directly under Node.js
if (typeof process !== 'undefined' && process.argv && process.argv[1] && process.argv[1].endsWith('logic.test.mjs')) {
  const res = runAllTests();
  for (const r of res) console.log(`PASS: ${r.name}`);
  console.log(`\n${res.length}/${res.length} tests passed.`);
}
