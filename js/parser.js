// Pure natural-word & symbolic Boolean equation parser

import { evalGateLogic } from './utils.js';

export function parseBooleanEquation(rawText, boardInputLabels = []) {
  let text = (rawText || '').trim();
  if (!text) return { ok: false, error: 'Empty equation' };
  // Strip optional leading assignment prefix such as "F =" or "Out1 ="
  text = text.replace(/^[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*/, '').trim();
  if (!text) return { ok: false, error: 'Empty equation' };

  // Allow current renamed board INPUT labels (sorted longest-first) alongside standard A–D
  const boardLabelMap = new Map();
  const sortedLabels = [...boardInputLabels].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const lbl of sortedLabels) {
    const key = lbl.toLowerCase();
    if (!['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor'].includes(key)) {
      boardLabelMap.set(key, lbl);
    }
  }

  // Tokenize words, variables, symbols
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(' || ch === ')') { tokens.push({ type: ch, raw: ch }); i++; continue; }
    if (ch === '+' || ch === '|' || ch === '∨') { tokens.push({ type: 'OR', raw: ch }); i++; continue; }
    if (ch === '*' || ch === '·' || ch === '•' || ch === '&' || ch === '∧') { tokens.push({ type: 'AND', raw: ch }); i++; continue; }
    if (ch === '^' || ch === '⊕') { tokens.push({ type: 'XOR', raw: ch }); i++; continue; }
    if (ch === '⊙') { tokens.push({ type: 'XNOR', raw: ch }); i++; continue; }
    if (ch === '↑') { tokens.push({ type: 'NAND', raw: ch }); i++; continue; }
    if (ch === '↓') { tokens.push({ type: 'NOR', raw: ch }); i++; continue; }
    if (ch === '!' || ch === '~' || ch === '¬') { tokens.push({ type: 'NOT', raw: ch }); i++; continue; }
    if (ch === "'") { tokens.push({ type: 'POST_NOT', raw: "'" }); i++; continue; }
    if (ch === '0' || ch === '1') { tokens.push({ type: 'CONST', val: Number(ch), raw: ch }); i++; continue; }

    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /[a-zA-Z0-9_]/.test(text[j])) j++;
      const word = text.slice(i, j);
      const up = word.toUpperCase();
      const low = word.toLowerCase();
      if (['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR'].includes(up)) {
        tokens.push({ type: up, raw: word });
      } else if (boardLabelMap.has(low)) {
        tokens.push({ type: 'VAR', name: boardLabelMap.get(low), raw: word });
      } else if (/^[A-D]+$/i.test(word)) {
        // Allow implicit product like AB or ABC
        for (const letter of word.toUpperCase()) {
          tokens.push({ type: 'VAR', name: letter, raw: letter });
        }
      } else {
        return { ok: false, error: `Use inputs A–D or board labels (unknown "${word}")` };
      }
      i = j;
      continue;
    }
    return { ok: false, error: `Unexpected "${ch}"` };
  }

  // Insert implicit AND between adjacent operands, e.g., A B, A' B, ) (, A (
  const expanded = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    if (k > 0) {
      const prev = tokens[k - 1];
      const prevEndsVal = prev.type === 'VAR' || prev.type === 'CONST' || prev.type === ')' || prev.type === 'POST_NOT';
      const curStartsVal = cur.type === 'VAR' || cur.type === 'CONST' || cur.type === '(' || cur.type === 'NOT';
      if (prevEndsVal && curStartsVal) {
        expanded.push({ type: 'AND', raw: '·' });
      }
    }
    expanded.push(cur);
  }

  // Recursive descent parser: OR/NOR -> XOR/XNOR -> AND/NAND -> UNARY NOT -> PRIMARY + POST_NOT
  let pos = 0;
  const peek = () => expanded[pos];
  const consume = () => expanded[pos++];

  function parseOr() {
    let node = parseXor();
    while (peek() && (peek().type === 'OR' || peek().type === 'NOR')) {
      const op = consume().type;
      const right = parseXor();
      node = { op, left: node, right };
    }
    return node;
  }
  function parseXor() {
    let node = parseAnd();
    while (peek() && (peek().type === 'XOR' || peek().type === 'XNOR')) {
      const op = consume().type;
      const right = parseAnd();
      node = { op, left: node, right };
    }
    return node;
  }
  function parseAnd() {
    let node = parseUnary();
    while (peek() && (peek().type === 'AND' || peek().type === 'NAND')) {
      const op = consume().type;
      const right = parseUnary();
      node = { op, left: node, right };
    }
    return node;
  }
  function parseUnary() {
    if (peek() && peek().type === 'NOT') {
      consume();
      return { op: 'NOT', arg: parseUnary() };
    }
    return parsePostfix();
  }
  function parsePostfix() {
    let node = parsePrimary();
    while (peek() && peek().type === 'POST_NOT') {
      consume();
      node = { op: 'NOT', arg: node };
    }
    return node;
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('Incomplete expression');
    if (tk.type === 'VAR') { consume(); return { op: 'VAR', name: tk.name }; }
    if (tk.type === 'CONST') { consume(); return { op: 'CONST', val: tk.val }; }
    if (tk.type === '(') {
      consume();
      const inner = parseOr();
      if (!peek() || peek().type !== ')') throw new Error('Missing ")"');
      consume();
      return inner;
    }
    throw new Error(`Unexpected "${tk.raw}"`);
  }

  try {
    const ast = parseOr();
    if (pos < expanded.length) throw new Error(`Unexpected "${expanded[pos].raw}"`);
    const varsSet = new Set();
    (function collect(n) {
      if (!n) return;
      if (n.op === 'VAR') varsSet.add(n.name);
      if (n.arg) collect(n.arg);
      if (n.left) collect(n.left);
      if (n.right) collect(n.right);
    })(ast);

    const varNames = Array.from(varsSet).sort();
    if (varNames.length === 0) varNames.push('A');

    function pretty(n, isRoot = false) {
      if (n.op === 'VAR') return n.name;
      if (n.op === 'CONST') return String(n.val);
      if (n.op === 'NOT') {
        if (n.arg.op === 'VAR' || n.arg.op === 'CONST') return `${pretty(n.arg)}'`;
        return `(${pretty(n.arg)})'`;
      }
      if (n.op === 'NAND') return `(${pretty(n.left)} · ${pretty(n.right)})'`;
      if (n.op === 'NOR') return `(${pretty(n.left)} + ${pretty(n.right)})'`;
      if (n.op === 'XNOR') return `(${pretty(n.left)} ⊕ ${pretty(n.right)})'`;
      const symMap = { AND: ' · ', OR: ' + ', XOR: ' ⊕ ' };
      const s = `${pretty(n.left)}${symMap[n.op] || ' '}${pretty(n.right)}`;
      return isRoot ? s : `(${s})`;
    }

    function evalAst(n, env) {
      if (n.op === 'VAR') return env[n.name] ? 1 : 0;
      if (n.op === 'CONST') return n.val ? 1 : 0;
      if (n.op === 'NOT') return evalAst(n.arg, env) ? 0 : 1;
      const L = evalAst(n.left, env);
      const R = evalAst(n.right, env);
      return evalGateLogic(n.op, [L, R]);
    }

    return { ok: true, ast, varNames, pretty: pretty(ast, true), evalAst };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
