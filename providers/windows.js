// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { BaseProvider } from './base.js';
import { matchScore } from '../ui/fuzzy.js';

export class WindowsProvider extends BaseProvider {
    get id()       { return 'windows'; }
    get label()    { return 'Windows'; }
    get priority() { return 10; }

    query(text) {
        const needle  = text.trim();
        const tracker = Shell.WindowTracker.get_default();

        // The tab list is ordered by most recent use and already leaves out
        // windows that ask to be skipped.
        return global.display.get_tab_list(Meta.TabList.NORMAL, null)
            .map(win => {
                const app     = tracker.get_window_app(win);
                const title   = win.get_title() ?? '';
                const appName = app?.get_name() ?? win.get_wm_class() ?? '';
                const score   = Math.max(
                    matchScore(needle, appName, `${title} ${win.get_wm_class() ?? ''}`),
                    title.toLowerCase().includes(needle.toLowerCase()) ? 100 : 0);
                return { win, app, title, appName, score };
            })
            .filter(e => e.score > 0)
            .sort((a, b) => b.score - a.score)
            .map(({ win, app, title, appName }) => ({
                id:         `window:${win.get_stable_sequence()}`,
                title:      title || appName,
                subtitle:   `${appName} · workspace ${(win.get_workspace()?.index() ?? 0) + 1}`,
                icon:       app?.get_icon() ?? null,
                iconName:   'window-symbolic',
                badgeLabel: 'window',
                badgeStyle: 'teal',
                activate:   () => Main.activateWindow(win),
            }));
    }
}
