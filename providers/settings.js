// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { BaseProvider } from './base.js';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import { launchContext, reportFailure } from './launch.js';

const TRIGGER = 'settings ';

// `panel` is what gnome-control-center calls it today and names the launcher
// file it installs (gnome-<panel>-panel.desktop). That file holds the right
// arguments for the installed version, which matters because several panels
// moved below "system" in GNOME 46.
const PANELS = [
    { name: 'Wi-Fi',              keywords: ['wifi', 'wireless', 'network', 'wlan'],     panel: 'wifi' },
    { name: 'Bluetooth',          keywords: ['bluetooth', 'bt'],                          panel: 'bluetooth' },
    { name: 'Display',            keywords: ['display', 'screen', 'resolution', 'monitor', 'hdmi', 'night light'], panel: 'display' },
    { name: 'Sound',              keywords: ['sound', 'audio', 'volume', 'speaker', 'microphone', 'mic'], panel: 'sound' },
    { name: 'Power',              keywords: ['power', 'battery', 'sleep', 'suspend'],    panel: 'power' },
    { name: 'Notifications',      keywords: ['notifications', 'notify', 'alerts'],       panel: 'notifications' },
    { name: 'Search',             keywords: ['search'],                                   panel: 'search' },
    { name: 'Privacy',            keywords: ['privacy', 'location', 'camera'],           panel: 'privacy' },
    { name: 'Online Accounts',    keywords: ['accounts', 'google', 'microsoft', 'cloud', 'online'], panel: 'online-accounts' },
    { name: 'Sharing',            keywords: ['sharing', 'remote', 'vnc', 'rdp'],         panel: 'sharing' },
    { name: 'Keyboard',           keywords: ['keyboard', 'shortcut', 'input'],           panel: 'keyboard' },
    { name: 'Mouse & Touchpad',   keywords: ['mouse', 'touchpad', 'pointer', 'cursor'],  panel: 'mouse' },
    { name: 'Printers',           keywords: ['printer', 'print', 'cups'],                panel: 'printers' },
    { name: 'Color',              keywords: ['color', 'colour', 'icc', 'calibration'],   panel: 'color' },
    { name: 'Region & Language',  keywords: ['language', 'locale', 'region', 'format'],  panel: 'region',   args: ['system', 'region'] },
    { name: 'Accessibility',      keywords: ['accessibility', 'a11y', 'contrast', 'zoom'], panel: 'universal-access' },
    { name: 'Users',              keywords: ['users', 'accounts', 'password', 'user'],   panel: 'users',    args: ['system', 'users'] },
    { name: 'Date & Time',        keywords: ['date', 'time', 'clock', 'ntp', 'timezone'], panel: 'datetime', args: ['system', 'datetime'] },
    { name: 'About',              keywords: ['about', 'system', 'info', 'version'],      panel: 'about',    args: ['system', 'about'] },
    { name: 'Appearance',         keywords: ['appearance', 'theme', 'wallpaper', 'dark', 'light', 'background'], panel: 'background' },
    { name: 'Apps',               keywords: ['apps', 'applications', 'default'],         panel: 'applications' },
    { name: 'Network',            keywords: ['network', 'vpn', 'proxy', 'ethernet', 'lan'], panel: 'network' },
    { name: 'Multitasking',       keywords: ['multitasking', 'workspaces', 'overview'],  panel: 'multitasking' },
];

export class SettingsProvider extends BaseProvider {
    get id()       { return 'settings'; }
    get label()    { return 'Settings'; }
    get priority() { return 9; } // just after command, before windows
    get trigger()  { return TRIGGER; }

    query(text) {
        // trimStart, not trim: trimming the end turned "settings " back into
        // "settings", which does not start with the trigger, so the bare
        // trigger matched nothing at all — even though the filter below is
        // written to list every panel when the needle is empty.
        const lower = text.toLowerCase().trimStart();

        // Only activate when text starts with "settings "
        if (!lower.startsWith(TRIGGER)) return [];

        const needle = lower.slice(TRIGGER.length).trim();

        const matches = PANELS.filter(p =>
            !needle ||
            p.name.toLowerCase().includes(needle) ||
            p.keywords.some(k => k.includes(needle))
        );

        return matches.map(p => this._result(p));
    }

    fromPin(id) {
        const panel = PANELS.find(p => id === `settings:${p.panel}`);
        return panel ? this._result(panel) : null;
    }

    _result(p) {
        return {
            id:         `settings:${p.panel}`,
            title:      p.name,
            subtitle:   'GNOME Settings',
            icon:       null,
            iconName:   'preferences-system-symbolic',
            badgeLabel: 'settings',
            badgeStyle: 'blue',
            activate:   () => this._openPanel(p),
        };
    }

    _openPanel({ panel, args }) {
        try {
            const app = Shell.AppSystem.get_default().lookup_app(`gnome-${panel}-panel.desktop`);
            if (app?.app_info) app.app_info.launch([], launchContext());
            else Gio.Subprocess.new(['gnome-control-center', ...(args ?? [panel])], Gio.SubprocessFlags.NONE);
        } catch (e) {
            reportFailure('Could not open Settings', e);
        }
    }
}
