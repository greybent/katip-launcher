// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

/** Pinned results, stored in GSettings as a JSON array of {provider, id}. */
export class Pins {
    constructor(settings) {
        this._settings = settings;
    }

    list() {
        try {
            const parsed = JSON.parse(this._settings.get_string('pinned-results'));
            return Array.isArray(parsed)
                ? parsed.filter(p => typeof p?.provider === 'string' && typeof p?.id === 'string')
                : [];
        } catch (_e) {
            return [];
        }
    }

    toggle(provider, id) {
        const pins = this.list();
        const rest = pins.filter(p => p.id !== id);
        if (rest.length === pins.length) rest.push({ provider, id });
        this._settings.set_string('pinned-results', JSON.stringify(rest));
    }
}
