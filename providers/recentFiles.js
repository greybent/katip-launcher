// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { BaseProvider } from './base.js';
import { makeFileResult, fileResultFromPin } from './fileResult.js';
import { matchScore } from '../ui/fuzzy.js';

const MAX_CANDIDATES = 40;
const MAX_RESULTS    = 20;

/**
 * RecentFilesProvider — files from the desktop-wide "recently used" list that
 * GTK applications maintain. Works without a file indexer.
 */
export class RecentFilesProvider extends BaseProvider {
    get id()       { return 'recent'; }
    get label()    { return 'Recent'; }
    get priority() { return 28; } // just before indexed files

    constructor(settings) {
        super(settings);
        this._cancellable = new Gio.Cancellable();
        this._entries     = null; // read once per launcher open
    }

    async query(text) {
        this._entries ??= this._readRecent();
        const needle = text.trim();

        const candidates = (await this._entries)
            .map(e => ({ ...e, score: matchScore(needle, e.name) }))
            .filter(e => e.score > 0)
            .sort((a, b) => b.score - a.score || b.modified - a.modified)
            .slice(0, MAX_CANDIDATES);

        // The list keeps entries for files that have since been deleted.
        const exists = await Promise.all(candidates.map(e => this._exists(e.uri)));
        return candidates
            .filter((_, i) => exists[i])
            .slice(0, MAX_RESULTS)
            .map(e => makeFileResult(e.uri, 'recent'));
    }

    fromPin(id) { return fileResultFromPin(id); }

    _readRecent() {
        const file = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']));
        return new Promise(resolve => {
            file.load_contents_async(this._cancellable, (f, res) => {
                try {
                    const [, contents] = f.load_contents_finish(res);
                    const bookmarks = new GLib.BookmarkFile();
                    bookmarks.load_from_data(contents);
                    resolve(bookmarks.get_uris()
                        .filter(uri => uri.startsWith('file://'))
                        .map(uri => ({
                            uri,
                            name:     Gio.File.new_for_uri(uri).get_basename() ?? '',
                            modified: bookmarks.get_modified_date_time(uri).to_unix(),
                        })));
                } catch (_e) {
                    resolve([]); // no list yet, or history is switched off
                }
            });
        });
    }

    _exists(uri) {
        return new Promise(resolve => {
            Gio.File.new_for_uri(uri).query_info_async(
                'standard::type', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT,
                this._cancellable, (f, res) => {
                    try { f.query_info_finish(res); resolve(true); } catch (_e) { resolve(false); }
                });
        });
    }

    destroy() { this._cancellable.cancel(); }
}
