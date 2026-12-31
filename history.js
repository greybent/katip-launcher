// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import GLib from 'gi://GLib';
import { readJson, writeJson } from './storage.js';

const FILE            = 'history.json';
const MAX_ENTRIES     = 500;
const HALF_LIFE_DAYS  = 30;
const MS_PER_DAY      = 86_400_000;
const SAVE_DELAY_MS   = 2000;

// Results that do not exist beyond the moment (window and process ids are
// reused) or whose id contains something that must not be written to disk a
// second time (command lines, which may hold passwords).
const NOT_RECORDED = /^(window|process|timer|calculator|command):/;

// Clipboard ids are SHA-256 digests. Versions before v91 used the text itself,
// so copied passwords stayed in this file after being deleted from the
// clipboard history; such entries are dropped on load.
const LEGACY_CLIPBOARD_ID = /^clipboard:(?![0-9a-f]{64}$)/s;

const isStorable = id => !NOT_RECORDED.test(id) && !LEGACY_CLIPBOARD_ID.test(id);

/**
 * HistoryManager — how often each result was launched, for ranking.
 * Schema: { [resultId]: { count: number, lastUsed: number } }
 */
export class HistoryManager {
    constructor() {
        this._data   = new Map();
        this._saveId = null;
        this._load();
    }

    record(id) {
        if (!id || !isStorable(id)) return;
        const count = this._data.get(id)?.count ?? 0;
        this._data.set(id, { count: count + 1, lastUsed: Date.now() });
        this._scheduleSave();
    }

    /** Launch count, halved for every 30 days without use. */
    getScore(id) {
        const entry = this._data.get(id);
        if (!entry) return 0;
        const days = Math.max(0, Date.now() - entry.lastUsed) / MS_PER_DAY;
        return entry.count * 0.5 ** (days / HALF_LIFE_DAYS);
    }

    _load() {
        const parsed = readJson(FILE);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        let dropped = false;
        for (const [id, v] of Object.entries(parsed)) {
            if (isStorable(id) && Number.isFinite(v?.count) && Number.isFinite(v?.lastUsed))
                this._data.set(id, { count: v.count, lastUsed: v.lastUsed });
            else
                dropped = true;
        }
        if (dropped) this._save();
    }

    _scheduleSave() {
        if (this._saveId) return;
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, SAVE_DELAY_MS, () => {
            this._saveId = null;
            this._save();
            return GLib.SOURCE_REMOVE;
        });
    }

    _save() {
        if (this._data.size > MAX_ENTRIES) {
            const byScore = [...this._data.keys()]
                .map(id => [id, this.getScore(id)])
                .sort((a, b) => a[1] - b[1]);
            for (const [id] of byScore.slice(0, this._data.size - MAX_ENTRIES))
                this._data.delete(id);
        }
        writeJson(FILE, Object.fromEntries(this._data));
    }

    destroy() {
        if (!this._saveId) return;
        GLib.source_remove(this._saveId);
        this._saveId = null;
        this._save();
    }
}
