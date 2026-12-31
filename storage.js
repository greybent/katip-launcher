// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// Everything stored here says something about the user (usage, clipboard,
// timers), so the directory is 0700 and the files 0600 from creation on.
const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'katip-launcher']);

const fileFor = name => Gio.File.new_for_path(GLib.build_filenamev([DATA_DIR, name]));

/** Parsed content of a data file, or null when missing or corrupt. */
export function readJson(name) {
    try {
        const [, contents] = fileFor(name).load_contents(null);
        return JSON.parse(new TextDecoder().decode(contents));
    } catch (_e) {
        return null;
    }
}

export function writeJson(name, data) {
    try {
        GLib.mkdir_with_parents(DATA_DIR, 0o700);
        const file = fileFor(name);
        file.replace_contents(
            new TextEncoder().encode(JSON.stringify(data, null, 2)),
            null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION | Gio.FileCreateFlags.PRIVATE,
            null
        );
        // Tightens files created by versions that did not use PRIVATE.
        file.set_attribute_uint32('unix::mode', 0o600, Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        console.warn(`[Katip] could not save ${name}:`, e.message);
    }
}
