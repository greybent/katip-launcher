// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { launchUri } from './launch.js';

const ID_PREFIX = 'file:';

export function makeFileResult(uri, badgeLabel = 'file') {
    const file   = Gio.File.new_for_uri(uri);
    const name   = file.get_basename() ?? uri;
    const parent = file.get_parent();
    const home   = GLib.get_home_dir();
    const folder = parent?.get_path() ?? parent?.get_uri() ?? '';
    const isHome = folder === home || folder.startsWith(`${home}/`);

    return {
        id:               `${ID_PREFIX}${uri}`,
        title:            name,
        subtitle:         isHome ? `~${folder.slice(home.length)}` : folder,
        icon:             Gio.content_type_get_icon(Gio.content_type_guess(name, null)[0]),
        iconName:         null,
        badgeLabel,
        badgeStyle:       'green',
        activate:         () => launchUri(uri),
        activateAlt:      parent ? () => launchUri(parent.get_uri()) : null,
        activateAltLabel: 'Open folder',
    };
}

export function fileResultFromPin(id) {
    return id.startsWith(ID_PREFIX) ? makeFileResult(id.slice(ID_PREFIX.length)) : null;
}
