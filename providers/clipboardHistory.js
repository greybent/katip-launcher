// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import GLib from 'gi://GLib';
import { readJson, writeJson } from '../storage.js';

const FILE = 'clipboard.json';

// Longer texts are left out entirely: storing a shortened copy would silently
// paste back something other than what was copied.
const MAX_ENTRY_LEN = 50_000;

/** Stable id for an entry that does not reveal its text. */
export function clipboardId(text) {
    return `clipboard:${GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1)}`;
}

/** ClipboardHistory — sole owner of clipboard.json. Entries: {text, private}. */
export class ClipboardHistory {
    constructor(settings) {
        this._settings = settings;
        this._entries  = null;
    }

    load() {
        this._entries ??= this._read();
        return this._entries.slice(0, this._maxEntries());
    }

    append(text) {
        if (text.length > MAX_ENTRY_LEN) return;
        const entries = this.load();
        if (entries[0]?.text === text) return;
        const existing = entries.find(e => e.text === text);
        this._save([
            { text, private: existing?.private ?? false },
            ...entries.filter(e => e.text !== text),
        ]);
    }

    deleteByText(text) {
        this._save(this.load().filter(e => e.text !== text));
    }

    togglePrivate(text, makePrivate) {
        this._save(this.load().map(e =>
            e.text === text ? { ...e, private: makePrivate } : e));
    }

    _maxEntries() {
        return Math.max(1, this._settings.get_int('clipboard-max-history'));
    }

    _read() {
        const parsed = readJson(FILE);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(e => (typeof e === 'string' ? { text: e } : e))
            .filter(e => typeof e?.text === 'string' && e.text)
            .map(e => ({ text: e.text, private: !!e.private }));
    }

    _save(entries) {
        this._entries = entries.slice(0, this._maxEntries());
        writeJson(FILE, this._entries);
    }
}
