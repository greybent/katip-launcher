// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { BaseProvider } from './base.js';
import { launchWebUrl } from './launch.js';

const ID_PREFIX = 'shortcut:';

/**
 * ShortcutsProvider — user-defined launch shortcuts.
 *
 * Two types:
 *   "open"   — standalone trigger, e.g. "cal" → opens the URL
 *   "search" — trigger + space + term, e.g. "aa mugs"; the term replaces
 *              {query} in the URL
 */
export class ShortcutsProvider extends BaseProvider {
    get id()       { return 'shortcuts'; }
    get label()    { return 'Shortcuts'; }
    get priority() { return 5; } // above windows, shown first

    query(text) {
        const trimmed = text.trim();
        if (!trimmed) return [];
        const lower   = trimmed.toLowerCase();
        const results = [];

        for (const sc of this.load()) {
            const label = sc.label || sc.trigger;
            const url   = sc.url ?? '';
            if (sc.type !== 'search') {
                if (lower === sc.trigger)
                    results.push(this._result(sc.trigger, sc.trigger, label, url));
            } else if (lower.startsWith(`${sc.trigger} `)) {
                const term = trimmed.slice(sc.trigger.length + 1).trim();
                results.push(this._result(`${sc.trigger}:${term}`, sc.trigger, `${label}: ${term}`,
                    url.replaceAll('{query}', () => encodeURIComponent(term))));
            }
        }
        return results;
    }

    fromPin(id) {
        if (!id.startsWith(ID_PREFIX)) return null;
        const query = id.slice(ID_PREFIX.length).replace(':', ' ');
        return this.query(query).find(r => r.id === id) ?? null;
    }

    load() {
        try {
            const parsed = JSON.parse(this._settings.get_string('shortcuts'));
            if (!Array.isArray(parsed)) return [];
            return parsed
                .map(sc => ({ ...sc, trigger: String(sc?.trigger ?? '').trim().toLowerCase() }))
                .filter(sc => sc.trigger);
        } catch (_e) {
            return [];
        }
    }

    _result(key, trigger, title, url) {
        return {
            id:         `${ID_PREFIX}${key}`,
            title,
            subtitle:   url,
            icon:       null,
            iconName:   'web-browser-symbolic',
            badgeLabel: trigger,
            badgeStyle: 'purple',
            activate:   () => launchWebUrl(url),
        };
    }
}
