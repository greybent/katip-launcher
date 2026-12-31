// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

const FUNCTIONS = {
    sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor,
    ceil: Math.ceil, round: Math.round, sin: Math.sin,
    cos: Math.cos, tan: Math.tan, log2: Math.log2,
    log10: Math.log10, log: Math.log,
};
const CONSTANTS = { pi: Math.PI, e: Math.E };

const MAX_LENGTH = 200;
const MAX_DEPTH  = 100;

/**
 * Rewrite locale-style numbers to plain JS ones.
 * decimalComma=true:  1.234,56 → 1234.56   1,5 → 1.5
 * decimalComma=false: 1,234.56 → 1234.56   1,5 → 1.5
 */
export function normaliseNumbers(expr, decimalComma = false) {
    return expr.replace(/\d[\d.,]*\d/g, num => {
        if (!num.includes(',')) {
            return decimalComma && /^\d{1,3}(\.\d{3}){2,}$/.test(num)
                ? num.replaceAll('.', '') : num;
        }
        if (decimalComma) {
            if (/^\d{1,3}(\.\d{3})+,\d+$/.test(num) || /^\d+,\d+$/.test(num))
                return num.replaceAll('.', '').replace(',', '.');
        }
        if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(num)) return num.replaceAll(',', '');
        return /^\d+,\d+$/.test(num) ? num.replace(',', '.') : num;
    });
}

class Parser {
    constructor(src) {
        this._src   = src;
        this._pos   = 0;
        this._depth = 0;
    }

    run() {
        const value = this._addSub();
        if (this._pos !== this._src.length) throw new Error('unexpected input');
        return value;
    }

    _peek() { return this._src[this._pos]; }

    _addSub() {
        let left = this._mulDiv();
        while (this._peek() === '+' || this._peek() === '-') {
            const op = this._src[this._pos++];
            const right = this._mulDiv();
            left = op === '+' ? left + right : left - right;
        }
        return left;
    }

    _mulDiv() {
        let left = this._unary();
        for (;;) {
            const c = this._peek();
            if (c === '*' || c === '/' || c === '%') {
                this._pos++;
                const right = this._unary();
                if (c === '*') left *= right;
                else if (c === '/') left /= right;
                else left %= right;
            } else if (c !== undefined && /[a-z(]/.test(c)) {
                left *= this._pow(); // implicit: 2pi, 3(4+1)
            } else {
                return left;
            }
        }
    }

    // Unary minus binds weaker than ^, so -2^2 is -(2^2).
    _unary() {
        if (++this._depth > MAX_DEPTH) throw new Error('expression too deeply nested');
        try {
            if (this._peek() === '-') { this._pos++; return -this._unary(); }
            if (this._peek() === '+') { this._pos++; return this._unary(); }
            return this._pow();
        } finally {
            this._depth--;
        }
    }

    _pow() {
        const base = this._atom();
        if (this._peek() !== '^') return base;
        this._pos++;
        return Math.pow(base, this._unary()); // right-associative
    }

    _group() {
        this._pos++;
        const value = this._addSub();
        if (this._peek() !== ')') throw new Error('missing )');
        this._pos++;
        return value;
    }

    _atom() {
        if (this._peek() === '(') return this._group();

        const rest = this._src.slice(this._pos);
        const num = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/.exec(rest);
        if (num) {
            this._pos += num[0].length;
            return parseFloat(num[0]);
        }

        const fn = /^(sqrt|abs|floor|ceil|round|sin|cos|tan|log10|log2|log)(?=\()/.exec(rest);
        if (fn) {
            this._pos += fn[0].length;
            return FUNCTIONS[fn[0]](this._group());
        }

        const constant = /^(pi|e)/.exec(rest);
        if (constant) {
            this._pos += constant[0].length;
            return CONSTANTS[constant[0]];
        }
        throw new Error('unexpected input');
    }
}

/** Evaluate an expression; null when it is not one. */
export function evaluate(text, decimalComma = false) {
    if (text.length > MAX_LENGTH) return null;
    // A constant on its own is far more likely the start of a word.
    if (!/\d/.test(text) && !/\b(pi|sqrt|abs|floor|ceil|round|sin|cos|tan|log|log2|log10)\b/i.test(text))
        return null;

    const expr = normaliseNumbers(text.toLowerCase(), decimalComma)
        .replace(/^\s*(\S+)\s*%\s+of\s+(.+)$/, '($1)/100*($2)');
    // "1 2" must not silently become 12.
    if (/[\d.]\s+[\d.]/.test(expr)) return null;
    try {
        const value = new Parser(expr.replace(/\s+/g, '')).run();
        return Number.isFinite(value) ? value : null;
    } catch (_e) {
        return null;
    }
}

export function formatNumber(n, digits = 10) {
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
    return parseFloat(n.toPrecision(digits)).toString();
}

// unit → [dimension, factor to the dimension's base unit]
const UNITS = Object.create(null);
const define = (dimension, table) => {
    for (const [names, factor] of table)
        for (const name of names.split(' ')) UNITS[name] = [dimension, factor];
};
define('length', [
    ['mm', 0.001], ['cm', 0.01], ['m meter meters metre metres', 1], ['km', 1000],
    ['in inch inches', 0.0254], ['ft foot feet', 0.3048], ['yd yard yards', 0.9144],
    ['mi mile miles', 1609.344], ['nmi', 1852],
]);
define('mass', [
    ['mg', 0.001], ['g gram grams', 1], ['kg', 1000], ['t tonne tonnes', 1e6],
    ['oz ounce ounces', 28.349523125], ['lb lbs pound pounds', 453.59237], ['st stone', 6350.29318],
]);
define('speed', [
    ['m/s', 1], ['km/h kmh kph', 1 / 3.6], ['mph', 0.44704], ['kn knot knots', 1852 / 3600],
]);
define('volume', [
    ['ml', 0.001], ['cl', 0.01], ['l liter liters litre litres', 1],
    ['gal gallon gallons', 3.785411784], ['floz', 0.0295735295625],
    ['cup cups', 0.2365882365], ['pt pint pints', 0.473176473],
]);
define('data', [
    ['b byte bytes', 1], ['kb', 1024], ['mb', 1024 ** 2], ['gb', 1024 ** 3], ['tb', 1024 ** 4],
]);
define('pressure', [
    ['pa', 1], ['hpa mbar', 100], ['kpa', 1000], ['bar', 1e5], ['psi', 6894.757293168], ['atm', 101325],
]);
define('time', [
    ['s sec second seconds', 1], ['min minute minutes', 60], ['h hour hours', 3600],
    ['day days', 86400], ['week weeks', 604800],
]);

const TEMPERATURES = { __proto__: null, c: 'c', celsius: 'c', f: 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' };
const TO_CELSIUS   = { c: v => v, f: v => (v - 32) * 5 / 9, k: v => v - 273.15 };
const FROM_CELSIUS = { c: v => v, f: v => v * 9 / 5 + 32, k: v => v + 273.15 };

function convertValue(value, from, to) {
    if (TEMPERATURES[from] && TEMPERATURES[to])
        return FROM_CELSIUS[TEMPERATURES[to]](TO_CELSIUS[TEMPERATURES[from]](value));

    // Ounces are both mass and volume; the other unit decides.
    if (from === 'oz' && UNITS[to]?.[0] === 'volume') from = 'floz';
    if (to === 'oz' && UNITS[from]?.[0] === 'volume') to = 'floz';

    const a = UNITS[from];
    const b = UNITS[to];
    if (!a || !b || a[0] !== b[0]) return null;
    return value * a[1] / b[1];
}

/** "100 km to miles" → { result, label }, or null. */
export function convertUnits(text, decimalComma = false) {
    const m = /^(-?[\d.,]+)\s*°?([a-z][a-z/]*)\s+(?:to|in|as)\s+°?([a-z][a-z/]*)$/i.exec(text.trim());
    if (!m) return null;
    const value = Number(normaliseNumbers(m[1], decimalComma));
    if (!Number.isFinite(value)) return null;
    const converted = convertValue(value, m[2].toLowerCase(), m[3].toLowerCase());
    if (converted === null) return null;
    return {
        result: `${formatNumber(converted, 6)} ${m[3]}`,
        label:  `${m[1]} ${m[2]} → ${m[3]}`,
    };
}
