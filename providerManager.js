// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { Pins }                from './pins.js';
import { ShortcutsProvider }   from './providers/shortcuts.js';
import { SnippetsProvider }    from './providers/snippets.js';
import { CommandProvider }     from './providers/command.js';
import { WindowsProvider }     from './providers/windows.js';
import { PowerProvider }       from './providers/power.js';
import { ClipboardProvider }   from './providers/clipboard.js';
import { AppsProvider }        from './providers/apps.js';
import { RecentFilesProvider } from './providers/recentFiles.js';
import { FilesProvider }       from './providers/files.js';
import { SettingsProvider }    from './providers/settings.js';
import { ProcessProvider }     from './providers/process.js';
import { CalculatorProvider }  from './providers/calculator.js';
import { TimerProvider }       from './providers/timer.js';
import { WebProvider }         from './providers/web.js';

// Providers without a key have no toggle: they only respond to a keyword.
const REGISTRY = [
    { Cls: ShortcutsProvider },
    { Cls: SnippetsProvider },
    { Cls: CommandProvider },
    { Cls: SettingsProvider },
    { Cls: TimerProvider },
    { Cls: WindowsProvider,     key: 'enable-windows' },
    { Cls: PowerProvider,       key: 'enable-power' },
    { Cls: ClipboardProvider,   key: 'enable-clipboard' },
    { Cls: AppsProvider,        key: 'enable-apps' },
    { Cls: RecentFilesProvider, key: 'enable-recent-files' },
    { Cls: FilesProvider,       key: 'enable-files' },
    { Cls: ProcessProvider,     key: 'enable-process' },
    { Cls: CalculatorProvider,  key: 'enable-calculator' },
    { Cls: WebProvider,         key: 'enable-web' },
];

// Added to user-ordered providers so they sort after the keyword-driven ones,
// whose built-in priorities are all below 100.
const CUSTOM_ORDER_BASE = 1000;
const UNLISTED_BASE     = 2000;

export class ProviderManager {
    constructor(settings, clipboardHistory) {
        this._settings   = settings;
        this._pins       = new Pins(settings);
        this._priorities = new Map();
        this._providers  = [];

        const order = this._customOrder();
        for (const { Cls, key } of REGISTRY) {
            if (key && !settings.get_boolean(key)) continue;
            try {
                const provider = new Cls(settings, clipboardHistory);
                this._providers.push(provider);
                this._priorities.set(provider.id, this._priority(provider, !!key, order));
            } catch (e) {
                console.error(`[Katip] Failed to load provider ${Cls.name}:`, e);
            }
        }
        this._providers.sort((a, b) =>
            this._priorities.get(a.id) - this._priorities.get(b.id));
    }

    get providers() {
        return this._providers;
    }

    get(id) {
        return this._providers.find(p => p.id === id) ?? null;
    }

    /** Run one provider. Returns results, or a promise of them. */
    query(provider, text) {
        const pinnedIds = new Set(this._pins.list().map(p => p.id));
        const stamp = results => (results ?? []).map(r =>
            this._stamp(provider, r, pinnedIds.has(r.id)));
        const ret = provider.query(text);
        return typeof ret?.then === 'function' ? ret.then(stamp) : stamp(ret);
    }

    /** Pinned entries in the order they were pinned, optionally of one provider. */
    pinnedResults(providerId = null) {
        return this._pins.list()
            .filter(p => !providerId || p.provider === providerId)
            .map(({ provider: id, id: resultId }) => {
                const provider = this.get(id);
                const result   = provider && this._fromPin(provider, resultId);
                return result ? this._stamp(provider, result, true) : null;
            })
            .filter(Boolean);
    }

    canPin(result) {
        const provider = this.get(result._providerId);
        return !!provider && !!this._fromPin(provider, result.id);
    }

    togglePin(result) {
        this._pins.toggle(result._providerId, result.id);
    }

    destroy() {
        for (const p of this._providers) {
            try { p.destroy(); } catch (e) { console.warn(`[Katip] ${p.id}:`, e.message); }
        }
        this._providers = [];
    }

    _fromPin(provider, id) {
        try {
            return provider.fromPin(id);
        } catch (e) {
            console.warn(`[Katip] cannot restore pin ${id}:`, e.message);
            return null;
        }
    }

    _stamp(provider, result, pinned) {
        return {
            ...result,
            pinned,
            _providerId:       provider.id,
            _providerPriority: this._priorities.get(provider.id),
        };
    }

    _customOrder() {
        try {
            const order = JSON.parse(this._settings.get_string('provider-order'));
            return Array.isArray(order) ? order : [];
        } catch (_e) {
            return [];
        }
    }

    _priority(provider, orderable, order) {
        if (!order.length || !orderable) return provider.priority;
        const idx = order.indexOf(provider.id);
        return idx >= 0 ? CUSTOM_ORDER_BASE + idx : UNLISTED_BASE + provider.priority;
    }
}
