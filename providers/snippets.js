// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import St from 'gi://St';
import { BaseProvider } from './base.js';
import { matchScore } from '../ui/fuzzy.js';

/** SnippetsProvider — user-defined texts, copied to the clipboard on Enter. */
export class SnippetsProvider extends BaseProvider {
    get id()       { return 'snippets'; }
    get label()    { return 'Snippets'; }
    get priority() { return 6; }
    get trigger()  { return 'sn '; }

    query(text) {
        const lead = text.trimStart();
        if (!lead.toLowerCase().startsWith(this.trigger)) return [];
        const needle = lead.slice(this.trigger.length).trim();

        return this._load()
            .map(s => ({ s, score: matchScore(needle, s.name, s.text) }))
            .filter(e => e.score > 0)
            .sort((a, b) => b.score - a.score || a.s.name.localeCompare(b.s.name))
            .map(({ s }) => this._result(s));
    }

    fromPin(id) {
        const snippet = this._load().find(s => id === `snippet:${s.name}`);
        return snippet ? this._result(snippet) : null;
    }

    _result({ name, text }) {
        const preview = text.replace(/\s*\n\s*/g, ' ↵ ');
        return {
            id:         `snippet:${name}`,
            title:      name,
            subtitle:   preview.length > 80 ? `${preview.slice(0, 80)}…` : preview,
            icon:       null,
            iconName:   'edit-copy-symbolic',
            badgeLabel: 'snippet',
            badgeStyle: 'teal',
            activate:   () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text),
        };
    }

    _load() {
        try {
            const parsed = JSON.parse(this._settings.get_string('snippets'));
            return Array.isArray(parsed)
                ? parsed.filter(s => s?.name && typeof s.name === 'string' && typeof s.text === 'string')
                : [];
        } catch (_e) {
            return [];
        }
    }
}
