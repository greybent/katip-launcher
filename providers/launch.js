// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** Launch context carrying an activation token, so the opened window gets focus. */
export function launchContext() {
    return global.create_app_launch_context(0, -1);
}

export function reportFailure(what, e) {
    console.warn(`[Katip] ${what}:`, e.message);
    Main.notifyError(`Katip: ${what}`, e.message);
}

export function launchUri(uri) {
    Gio.AppInfo.launch_default_for_uri_async(uri, launchContext(), null, (_src, res) => {
        try {
            Gio.AppInfo.launch_default_for_uri_finish(res);
        } catch (e) {
            reportFailure(`Could not open ${uri}`, e);
        }
    });
}

/** For user-configured URLs: never hand anything but http(s) to a handler. */
export function launchWebUrl(url) {
    if (/^https?:\/\//i.test(url)) launchUri(url);
    else reportFailure('Could not open link', new Error('Only http:// and https:// links are allowed'));
}
