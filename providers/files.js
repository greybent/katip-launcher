// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { BaseProvider } from './base.js';
import { makeFileResult, fileResultFromPin } from './fileResult.js';
import { buildFileQuery, expandPath } from './fileQuery.js';
import { matchScore } from '../ui/fuzzy.js';

const SCAN_MAX_FILES = 5000;
const SCAN_BUDGET_MS = 1500;
const SCAN_BATCH     = 100;

// The indexer was renamed: "Tracker" up to GNOME 46, TinySPARQL/LocalSearch
// since. Both generations are tried, newest first.
const INDEXER_BUS_NAMES = [
    'org.freedesktop.LocalSearch3',
    'org.freedesktop.Tracker3.Miner.Files',
];

let _warnedUnavailable = false;

async function importSparql() {
    try {
        return (await import('gi://Tsparql')).default;
    } catch (_e) {
        return (await import('gi://Tracker')).default;
    }
}

/**
 * FilesProvider — folders below the home directory are looked up in the
 * desktop's file index; any other configured path is walked directly.
 */
export class FilesProvider extends BaseProvider {
    get id()       { return 'files'; }
    get label()    { return 'Files'; }
    get priority() { return 30; }

    constructor(settings) {
        super(settings);
        this._cancellable = null;
        this._connection  = this._connect(); // Promise<SparqlConnection|null>
    }

    async _connect() {
        let lastError = null;
        try {
            const { SparqlConnection } = await importSparql();
            for (const name of INDEXER_BUS_NAMES) {
                try {
                    return await new Promise((resolve, reject) => {
                        SparqlConnection.bus_new_async(name, null, null, null, (_src, res) => {
                            try { resolve(SparqlConnection.bus_new_finish(res)); }
                            catch (e) { reject(e); }
                        });
                    });
                } catch (e) {
                    lastError = e;
                }
            }
        } catch (e) {
            lastError = e;
        }
        if (!_warnedUnavailable) {
            _warnedUnavailable = true;
            console.warn('[Katip] file index unavailable:', lastError?.message);
        }
        return null;
    }

    async query(text) {
        // A newer query makes the previous search pointless.
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();

        const needle = text.trim();
        if (needle.length < 2) return [];

        const home  = GLib.get_home_dir();
        const paths = this._settings.get_strv('file-search-paths')
            .map(p => expandPath(p, home))
            .filter(Boolean);
        const inHome = p => p === home || p.startsWith(`${home}/`);

        const found = await Promise.all([
            this._queryIndex(needle, paths.filter(inHome), cancellable),
            ...paths.filter(p => !inHome(p)).map(p => this._scan(needle, p, cancellable)),
        ]);
        if (cancellable.is_cancelled()) return [];

        return [...new Set(found.flat())]
            .map(uri => makeFileResult(uri))
            .map(result => ({ result, score: matchScore(needle, result.title) }))
            .sort((a, b) => b.score - a.score)
            .map(e => e.result);
    }

    fromPin(id) { return fileResultFromPin(id); }

    // ── Index ─────────────────────────────────────────────────────────────────

    async _queryIndex(text, paths, cancellable) {
        if (!paths.length) return [];
        const connection = await this._connection;
        if (!connection || cancellable.is_cancelled()) return [];

        const uris = paths.map(p => Gio.File.new_for_path(p).get_uri());
        try {
            const cursor = await new Promise((resolve, reject) => {
                connection.query_async(buildFileQuery(text, uris), cancellable, (c, res) => {
                    try { resolve(c.query_finish(res)); } catch (e) { reject(e); }
                });
            });
            const next = () => new Promise((resolve, reject) => {
                cursor.next_async(cancellable, (c, res) => {
                    try { resolve(c.next_finish(res)); } catch (e) { reject(e); }
                });
            });
            const found = [];
            while (await next()) found.push(cursor.get_string(0)[0]);
            cursor.close();
            return found;
        } catch (e) {
            if (!cancellable.is_cancelled())
                console.warn('[Katip] file index query failed:', e.message);
            return [];
        }
    }

    // ── Direct scan ───────────────────────────────────────────────────────────
    // Fully asynchronous: these paths are often network mounts, and a blocking
    // call on a stalled one would freeze the whole desktop.

    async _scan(text, root, cancellable) {
        const maxDepth   = this._settings.get_int('scan-max-depth');
        const maxResults = this._settings.get_int('scan-max-results');
        const deadline   = GLib.get_monotonic_time() + SCAN_BUDGET_MS * 1000;
        const words      = text.toLowerCase().split(/\s+/);
        const queue      = [{ dir: Gio.File.new_for_path(root), depth: 0 }];
        const found      = [];
        let   visited    = 0;

        const exhausted = () => cancellable.is_cancelled() ||
            visited >= SCAN_MAX_FILES || found.length >= maxResults ||
            GLib.get_monotonic_time() > deadline;

        while (queue.length && !exhausted()) {
            const { dir, depth } = queue.shift();
            let enumerator;
            try {
                enumerator = await this._enumerate(dir, cancellable);
                for (;;) {
                    const batch = await this._nextFiles(enumerator, cancellable);
                    if (!batch.length || exhausted()) break;
                    for (const info of batch) {
                        visited++;
                        const name = info.get_name();
                        if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                            if (depth < maxDepth && !name.startsWith('.'))
                                queue.push({ dir: dir.get_child(name), depth: depth + 1 });
                        } else if (info.get_file_type() === Gio.FileType.REGULAR) {
                            const lower = name.toLowerCase();
                            if (words.every(w => lower.includes(w)))
                                found.push(dir.get_child(name).get_uri());
                        }
                    }
                }
            } catch (_e) {
                // unreadable directory or cancelled
            } finally {
                enumerator?.close_async(GLib.PRIORITY_LOW, null, null);
            }
        }
        return found.slice(0, maxResults);
    }

    _enumerate(dir, cancellable) {
        return new Promise((resolve, reject) => {
            dir.enumerate_children_async(
                'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT_IDLE, cancellable, (d, res) => {
                    try { resolve(d.enumerate_children_finish(res)); } catch (e) { reject(e); }
                });
        });
    }

    _nextFiles(enumerator, cancellable) {
        return new Promise((resolve, reject) => {
            enumerator.next_files_async(
                SCAN_BATCH, GLib.PRIORITY_DEFAULT_IDLE, cancellable, (e, res) => {
                    try { resolve(e.next_files_finish(res)); } catch (err) { reject(err); }
                });
        });
    }

    destroy() {
        this._cancellable?.cancel();
        this._connection.then(c => c?.close_async(null)).catch(() => {});
    }
}
