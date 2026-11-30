// Aritmética decimal exacta (BigInt con 12 decimales fijos). Sin flotantes en ningún cálculo de dinero.
const DIGITS = 12;
const SCALE = 10n ** BigInt(DIGITS);

function divRound(num, den) {
  // división entera con redondeo "half away from zero"
  if (den === 0n) throw new RangeError('División por cero');
  const neg = (num < 0n) !== (den < 0n);
  const n = num < 0n ? -num : num;
  const d = den < 0n ? -den : den;
  let q = n / d;
  const r = n % d;
  if (r * 2n >= d) q += 1n;
  return neg ? -q : q;
}

export class Dec {
  constructor(n) { this.n = n; Object.freeze(this); }

  static of(v) {
    if (v instanceof Dec) return v;
    if (typeof v === 'bigint') return new Dec(v * SCALE);
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new RangeError('Número no finito');
      v = String(v);
      if (/e/i.test(v)) v = Number(v).toFixed(DIGITS);
    }
    if (typeof v !== 'string') throw new TypeError('Valor decimal inválido');
    const s = v.trim();
    const m = /^([+-])?(\d+)(?:\.(\d*))?$/.exec(s);
    if (!m) throw new RangeError(`Decimal inválido: "${v}"`);
    const sign = m[1] === '-' ? -1n : 1n;
    const int = BigInt(m[2]);
    let frac = m[3] || '';
    let extra = 0n;
    if (frac.length > DIGITS) {
      extra = frac.charCodeAt(DIGITS) >= 53 ? 1n : 0n; // redondeo half-up del dígito 13
      frac = frac.slice(0, DIGITS);
    }
    frac = frac.padEnd(DIGITS, '0');
    return new Dec(sign * (int * SCALE + BigInt(frac || '0') + extra));
  }

  static zero() { return ZERO; }
  add(o) { return new Dec(this.n + Dec.of(o).n); }
  sub(o) { return new Dec(this.n - Dec.of(o).n); }
  mul(o) { return new Dec(divRound(this.n * Dec.of(o).n, SCALE)); }
  div(o) { return new Dec(divRound(this.n * SCALE, Dec.of(o).n)); }
  neg() { return new Dec(-this.n); }
  abs() { return this.n < 0n ? new Dec(-this.n) : this; }
  cmp(o) { const b = Dec.of(o).n; return this.n < b ? -1 : this.n > b ? 1 : 0; }
  eq(o) { return this.cmp(o) === 0; }
  lt(o) { return this.cmp(o) < 0; }
  gt(o) { return this.cmp(o) > 0; }
  lte(o) { return this.cmp(o) <= 0; }
  gte(o) { return this.cmp(o) >= 0; }
  isZero() { return this.n === 0n; }
  isNeg() { return this.n < 0n; }
  /** Número de decimales significativos (sin ceros a la derecha). */
  decimals() {
    const s = this.toString();
    const i = s.indexOf('.');
    return i < 0 ? 0 : s.length - i - 1;
  }

  /** Cadena exacta sin ceros sobrantes: "300", "0.123456789". */
  toString() {
    const neg = this.n < 0n;
    const abs = neg ? -this.n : this.n;
    const int = abs / SCALE;
    let frac = (abs % SCALE).toString().padStart(DIGITS, '0').replace(/0+$/, '');
    return (neg ? '-' : '') + int.toString() + (frac ? '.' + frac : '');
  }

  /** Redondea (half away from zero) a `dp` decimales y devuelve cadena con ceros fijos. */
  toFixed(dp = 2) {
    const factor = 10n ** BigInt(DIGITS - dp);
    const r = divRound(this.n, factor);
    const neg = r < 0n;
    const abs = neg ? -r : r;
    const p = 10n ** BigInt(dp);
    const int = abs / p;
    const frac = (abs % p).toString().padStart(dp, '0');
    const out = dp > 0 ? `${int}.${frac}` : `${int}`;
    return (neg && abs !== 0n ? '-' : '') + out;
  }

  toNumber() { return Number(this.toString()); }
  toJSON() { return this.toString(); }
}

const ZERO = new Dec(0n);
export const D = (v) => Dec.of(v);
export const ZERO_DEC = ZERO;

export function sum(list) {
  return list.reduce((a, b) => a.add(b), ZERO);
}
