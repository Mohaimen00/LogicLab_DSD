// Constants, node dimensions & validation sets for LogicLab DSD

export const SEG7_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
export const MULTI_IN_TYPES = new Set(['AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR']);
export const LOOP_COLORS = [
  { stroke: '#2563eb', fill: 'rgba(37, 99, 235, 0.14)', dash: 'none' },
  { stroke: '#d97706', fill: 'rgba(217, 119, 6, 0.15)', dash: '6 4' },
  { stroke: '#059669', fill: 'rgba(5, 150, 105, 0.14)', dash: 'none' },
  { stroke: '#db2777', fill: 'rgba(219, 39, 119, 0.14)', dash: '5 3' },
  { stroke: '#7c3aed', fill: 'rgba(124, 58, 237, 0.14)', dash: 'none' },
  { stroke: '#0891b2', fill: 'rgba(8, 145, 178, 0.14)', dash: '6 4' }
];

export const NODE_DIMS = {
  INPUT:  { w: 92, h: 42 },
  CONST:  { w: 72, h: 40 },
  OUTPUT: { w: 92, h: 42 },
  NOT:    { w: 82, h: 48 },
  AND:    { w: 88, h: 52 },
  OR:     { w: 88, h: 52 },
  NAND:   { w: 92, h: 52 },
  NOR:    { w: 92, h: 52 },
  XOR:    { w: 92, h: 52 },
  XNOR:   { w: 96, h: 52 },
  '7SEG': { w: 122, h: 176 }
};

export const AUTOSAVE_KEY = 'logiclab_dsd_autosave_v1';
export const ALLOWED_NODE_TYPES = new Set(['INPUT', 'CONST', 'OUTPUT', '7SEG', 'AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR']);
export const ALLOWED_IMPL_MODES = new Set(['opt', 'opt2', 'sop2', 'sop', 'nand', 'nor']);

export const VHDL_RESERVED = new Set([
  'abs', 'access', 'after', 'alias', 'all', 'and', 'architecture', 'array',
  'assert', 'attribute', 'begin', 'block', 'body', 'buffer', 'bus', 'case',
  'component', 'configuration', 'constant', 'disconnect', 'downto', 'else',
  'elsif', 'end', 'entity', 'exit', 'file', 'for', 'function', 'generate',
  'generic', 'group', 'guarded', 'if', 'impure', 'in', 'inertial', 'inout',
  'is', 'label', 'library', 'linkage', 'literal', 'loop', 'map', 'mod',
  'nand', 'new', 'next', 'nor', 'not', 'null', 'of', 'on', 'open', 'or',
  'others', 'out', 'package', 'port', 'postponed', 'procedure', 'process',
  'pure', 'range', 'record', 'register', 'reject', 'rem', 'report', 'return',
  'rol', 'ror', 'select', 'severity', 'signal', 'shared', 'sla', 'sll', 'sra',
  'srl', 'subtype', 'then', 'to', 'transport', 'type', 'unaffected', 'units',
  'until', 'use', 'variable', 'wait', 'when', 'while', 'with', 'xnor', 'xor',
  'ieee', 'work', 'std_logic', 'std_logic_vector', 'std_logic_1164',
  'logiclab_design', 'tb_logiclab_design'
]);
