// Safe arithmetic evaluator for the copilot's `calculate` tool (no eval).
// Supports numbers, + - * / % ^, parentheses, unary minus, and min/max/round/abs/sum/avg.
const FUNCS: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
  sum: (...a) => a.reduce((s, x) => s + x, 0),
  avg: (...a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN),
};

export function calculate(expr: string): number {
  const src = expr.replace(/,(?=\d{3}\b)/g, '').replace(/₹|inr/gi, '');
  let i = 0;
  const peek = () => src[i];
  const ws = () => { while (/\s/.test(src[i] || '')) i++; };
  const num = (): number => {
    ws(); const m = /^(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (!m) throw new Error(`Expected a number at "${src.slice(i, i + 10)}"`);
    i += m[0].length; return parseFloat(m[0]);
  };
  const atom = (): number => {
    ws();
    if (peek() === '(') { i++; const v = expr0(); ws(); if (src[i++] !== ')') throw new Error('Missing )'); return v; }
    if (peek() === '-') { i++; return -atom(); }
    if (peek() === '+') { i++; return atom(); }
    const fm = /^[a-z]+/i.exec(src.slice(i));
    if (fm) {
      const name = fm[0].toLowerCase(); const f = FUNCS[name];
      if (!f) throw new Error(`Unknown function ${name}`);
      i += fm[0].length; ws(); if (src[i++] !== '(') throw new Error(`Expected ( after ${name}`);
      const args: number[] = []; ws();
      if (peek() !== ')') { for (;;) { args.push(expr0()); ws(); if (peek() === ',') { i++; continue; } break; } }
      if (src[i++] !== ')') throw new Error('Missing )');
      return f(...args);
    }
    let v = num(); ws();
    if (peek() === '%') { // trailing percent: 45% -> 0.45
      const rest = src.slice(i + 1).trimStart();
      if (!rest || /^[)+\-*/,]/.test(rest)) { i++; v = v / 100; }
    }
    return v;
  };
  const power = (): number => { let v = atom(); ws(); while (peek() === '^') { i++; v = v ** atom(); ws(); } return v; };
  const term = (): number => {
    let v = power(); ws();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = src[i++]; const r = power();
      v = op === '*' ? v * r : op === '/' ? v / r : v % r; ws();
    }
    return v;
  };
  function expr0(): number { let v = term(); ws(); while (peek() === '+' || peek() === '-') { const op = src[i++]; const r = term(); v = op === '+' ? v + r : v - r; ws(); } return v; }
  const v = expr0(); ws();
  if (i < src.length) throw new Error(`Unexpected "${src.slice(i)}"`);
  if (!Number.isFinite(v)) throw new Error('Result is not a finite number (division by zero?)');
  return v;
}
