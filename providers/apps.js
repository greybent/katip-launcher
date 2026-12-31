// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import { BaseProvider } from './base.js';
import { launchContext, reportFailure } from './launch.js';
import { matchScore } from '../ui/fuzzy.js';

const APP_PREFIX    = 'app:';
const ACTION_PREFIX = 'app-action:';

export class AppsProvider extends BaseProvider {
    get id()       { return 'apps'; }
    get label()    { return 'Apps'; }
    get priority() { return 20; }

    constructor(settings) {
        super(settings);
        this._appSystem = Shell.AppSystem.get_default();
    }

    query(text) {
        const needle      = text.trim();
        const withActions = needle.length >= 2 && this._settings.get_boolean('enable-app-actions');
        const entries     = [];

        // get_installed() returns Gio.DesktopAppInfo objects, not Shell.App.
        for (const info of this._appSystem.get_installed()) {
            if (!info.should_show()) continue;

            const name  = info.get_name();
            const extra = [
                info.get_generic_name(),
                info.get_description(),
                ...(info.get_keywords() ?? []),
                info.get_executable()?.split('/').pop(),
            ].filter(Boolean).join(' ');
            const score = matchScore(needle, name, extra);
            if (!score) continue;

            entries.push({
                name, score,
                results: [
                    this._appResult(info),
                    ...(withActions && matchScore(needle, name) ? this._actionResults(info) : []),
                ],
            });
        }

        return entries
            .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
            .flatMap(e => e.results);
    }

    fromPin(id) {
        if (id.startsWith(APP_PREFIX)) {
            const info = this._lookup(id.slice(APP_PREFIX.length));
            return info ? this._appResult(info) : null;
        }
        if (id.startsWith(ACTION_PREFIX)) {
            const rest = id.slice(ACTION_PREFIX.length);
            const info = this._lookup(rest.slice(0, rest.lastIndexOf(':')));
            return info ? this._actionResults(info).find(r => r.id === id) ?? null : null;
        }
        return null;
    }

    _lookup(appId) {
        return this._appSystem.lookup_app(appId)?.app_info ?? null;
    }

    _appResult(info) {
        const appId = info.get_id();
        return {
            id:         `${APP_PREFIX}${appId}`,
            title:      info.get_name(),
            subtitle:   info.get_description() || info.get_executable() || '',
            icon:       info.get_icon() ?? Gio.ThemedIcon.new('application-x-executable'),
            iconName:   null,
            badgeLabel: 'app',
            badgeStyle: 'blue',
            activate:   () => {
                const app = this._appSystem.lookup_app(appId);
                if (!app) info.launch([], launchContext());
                else if (app.get_state() === Shell.AppState.RUNNING) app.activate();
                else app.launch(0, -1, Shell.AppLaunchGpu.APP_PREF);
            },
        };
    }

    _actionResults(info) {
        return info.list_actions().map(action => ({
            id:         `${ACTION_PREFIX}${info.get_id()}:${action}`,
            title:      info.get_action_name(action) || action,
            subtitle:   `${info.get_name()} · action`,
            // Not the app's own icon, so action rows stand apart from the app
            // row they sit under.
            icon:       null,
            iconName:   'system-run-symbolic',
            badgeLabel: 'action',
            badgeStyle: 'blue',
            activate:   () => {
                try {
                    info.launch_action(action, launchContext());
                } catch (e) {
                    reportFailure(`Could not run ${info.get_name()}`, e);
                }
            },
        }));
    }
}
