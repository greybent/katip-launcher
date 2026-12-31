// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import St from 'gi://St';
import { BaseProvider } from './base.js';
import { evaluate, convertUnits, formatNumber } from './calcEngine.js';

const DECIMAL_COMMA = (1.5).toLocaleString().includes(',');

// Survives launcher closes, so the previous result can be offered again.
let _lastCalculation = null;

const copy = text => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);

/**
 * CalculatorProvider — math expressions and unit conversion.
 *
 * Enter puts a result back into the search box so a calculation can continue
 * from it; Ctrl+Enter or Ctrl+C copies it. Conversions are copied on Enter.
 */
export class CalculatorProvider extends BaseProvider {
    get id()       { return 'calculator'; }
    get label()    { return 'Calculator'; }
    get priority() { return 40; }

    query(text) {
        const expr = text.trim();
        if (!expr) return [];

        const conversion = convertUnits(expr, DECIMAL_COMMA);
        if (conversion) {
            const copyResult = () => copy(conversion.result);
            return [{
                id:           'calculator:convert',
                title:        conversion.result,
                subtitle:     `${conversion.label} · Enter to copy`,
                icon:         null,
                iconName:     'accessories-calculator-symbolic',
                badgeLabel:   'calc',
                badgeStyle:   'amber',
                activate:     copyResult,
                activateCopy: copyResult,
            }];
        }

        const value = evaluate(expr, DECIMAL_COMMA);
        if (value === null) return [];

        const result  = formatNumber(value);
        const results = [this._result('result', result, expr, 'calc', 'amber',
            () => { _lastCalculation = { expr, result }; })];
        if (_lastCalculation && _lastCalculation.result !== result) {
            results.push(this._result('prev', _lastCalculation.result,
                `prev: ${_lastCalculation.expr}`, 'prev', 'gray', () => {}));
        }
        return results;
    }

    _result(kind, value, subtitle, badgeLabel, badgeStyle, activate) {
        return {
            id:               `calculator:${kind}`,
            title:            value,
            subtitle,
            icon:             null,
            iconName:         'accessories-calculator-symbolic',
            badgeLabel,
            badgeStyle,
            activate,
            activateFill:     value,
            activateCopy:     () => copy(value),
            activateAlt:      () => copy(value),
            activateAltLabel: 'Copy',
        };
    }
}
