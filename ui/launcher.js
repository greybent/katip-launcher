// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { VERTICAL_BOX }        from './compat.js';
import { dedupe, limitResults, rankResults } from './ranking.js';
import { ResultItem }          from './resultItem.js';
import { HandwritingCanvas }  from './handwritingCanvas.js';

const DEBOUNCE_MS   = 150;
// Clutter does not export PROXIMITY_IN/OUT as named constants in GJS
const PROXIMITY_IN  = 16;
const PROXIMITY_OUT = 17;

const PROVIDER_LABELS = {
    shortcuts:  'Shortcuts',
    snippets:   'Snippets',
    command:    'Shell',
    windows:    'Windows',
    power:      'Power',
    clipboard:  'Clipboard',
    apps:       'Applications',
    recent:     'Recent files',
    files:      'Files',
    settings:   'Settings',
    process:    'Processes',
    calculator: 'Calculator',
    timer:      'Timer',
    web:        'Web',
};

// Providers that should not get a category chip (and are skipped by Tab cycling).
// They match whole words or triggers, so a chip on its own would show nothing.
const HIDDEN_CHIP_PROVIDERS = new Set(['power', 'shortcuts']);

// Keyword → provider for "keyword rest" and "/keyword rest" (the prefix
// character is configurable). A keyword is ignored while its provider is
// switched off, or when the user has a shortcut with the same trigger.
const KEYWORDS = {
    'file':       'files',
    'files':      'files',
    'recent':     'recent',
    'window':     'windows',
    'windows':    'windows',
    'win':        'windows',
    'app':        'apps',
    'apps':       'apps',
    'calc':       'calculator',
    'calculator': 'calculator',
    'web':        'web',
    'search':     'web',
    'clip':       'clipboard',
    'clipboard':  'clipboard',
    'sn':         'snippets',
    'snippet':    'snippets',
    'shell':      'command',
    'settings':   'settings',
    'timer':      'timer',
    'proc':       'process',
};

// Common words in app names ("Web Browser"), so these need the prefix character.
const PREFIX_ONLY = new Set(['web', 'search']);

// Used when the full names do not fit on one line.
const SHORT_CHIP_LABELS = { calculator: 'Calc', clipboard: 'Clip', process: 'Proc' };

// Maps org.gnome.desktop.interface accent-color string values to hex colors.
// Each entry: [light-mode hex, dark-mode hex]
const ACCENT_COLORS = {
    blue:   ['#1c71d8', '#78aeed'],
    teal:   ['#0a7c72', '#4fd2c2'],
    green:  ['#2a7e32', '#8de16a'],
    yellow: ['#9c8c00', '#f8e45c'],
    orange: ['#c84800', '#ffa348'],
    red:    ['#c01c28', '#ff7070'],
    pink:   ['#a5367a', '#dc8fcc'],
    purple: ['#613583', '#c061cb'],
    slate:  ['#3d4858', '#9db3c8'],
    zinc:   ['#4a4a4a', '#b0b0b0'],
};

// Cached settings object for org.gnome.desktop.interface — created once,
// reused across theme builds, avoids constructing a new GSettings on every
// launcher open. Cleared when the last LauncherWidget is destroyed.
let _desktopSettings = null;
let _desktopSettingsRefCount = 0;

function _acquireDesktopSettings() {
    if (!_desktopSettings) {
        try {
            _desktopSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        } catch (_e) {}
    }
    _desktopSettingsRefCount++;
    return _desktopSettings;
}

function _releaseDesktopSettings() {
    _desktopSettingsRefCount = Math.max(0, _desktopSettingsRefCount - 1);
    if (_desktopSettingsRefCount === 0) {
        _desktopSettings = null;
    }
}

function buildSystemTheme(desktopSettings) {
    let isDark  = true;
    let accentL = '#1c71d8'; // fallback light
    let accentD = '#78aeed'; // fallback dark

    try {
        const s = desktopSettings;
        if (s) {
            isDark = s.get_string('color-scheme') === 'prefer-dark';
            const pair = ACCENT_COLORS[s.get_string('accent-color')] ?? ACCENT_COLORS.blue;
            accentL = pair[0];
            accentD = pair[1];
        }
    } catch (_e) {}

    const accent   = isDark ? accentD : accentL;
    const accentRgb = hexToRgb(accent);
    const bg       = isDark ? '#1e1e1e' : '#f6f5f4';
    const text     = isDark ? '#eeeeee' : '#1a1a1a';
    const textMid  = isDark ? 'rgba(238,238,238,0.6)' : 'rgba(26,26,26,0.6)';
    const textLow  = isDark ? 'rgba(238,238,238,0.35)' : 'rgba(26,26,26,0.35)';
    const border   = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
    const borderLo = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    const hover    = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    const iconBg   = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';

    const chipBase   = `color: ${textMid}; background-color: ${isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'}; border: 1px solid ${borderLo}; border-radius: 20px; font-size: 12px;`;
    const chipHover  = `color: ${text}; background-color: ${isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)'}; border: 1px solid ${border}; border-radius: 20px; font-size: 12px;`;
    const chipActive = `color: ${accent}; background-color: rgba(${accentRgb},0.14); border: 1px solid rgba(${accentRgb},0.38); border-radius: 20px; font-size: 12px;`;
    const chipActiveHover = `color: ${accent}; background-color: rgba(${accentRgb},0.22); border: 1px solid rgba(${accentRgb},0.52); border-radius: 20px; font-size: 12px;`;

    return {
        launcher:         `background-color: ${bg}; border: 1px solid ${border}; border-radius: 12px;`,
        searchRow:        `border-bottom: 1px solid ${borderLo};`,
        searchEntry:      `color: ${text}; caret-color: ${accent};`,
        chipRow:          `border-bottom: 1px solid ${borderLo}; background-color: ${isDark ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.02)'};`,
        chip:             chipBase,
        chipHover:        chipHover,
        chipActive:       chipActive,
        chipActiveHover:  chipActiveHover,
        sectionLabel:     `color: rgba(${isDark ? '238,238,238' : '26,26,26'},0.32);`,
        sectionLine:      `background-color: ${borderLo};`,
        resultHover:      `background-color: ${hover};`,
        resultActive:     `background-color: rgba(${accentRgb},0.10);`,
        resultIcon:       `background-color: ${iconBg};`,
        resultTitle:      `color: ${text};`,
        resultSubtitle:   `color: ${textMid};`,
        footer:           `border-top: 1px solid ${borderLo}; background-color: ${isDark ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.02)'}; border-radius: 0 0 12px 12px;`,
        footerText:       `color: ${textLow};`,
        footerHint:       `color: ${isDark ? 'rgba(238,238,238,0.22)' : 'rgba(26,26,26,0.22)'};`,
        kbd:              `color: ${textMid}; background-color: ${isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}; border: 1px solid ${borderLo}; border-radius: 4px; padding: 1px 5px; font-size: 11px;`,
        settingsBtn:      `color: ${textLow}; border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;`,
        settingsBtnHover: `color: ${text}; border-radius: 6px; padding: 4px 5px; background-color: ${hover}; border: none;`,
    };
}

function hexToRgb(hex) {
    const r = parseInt(hex.slice(1,3), 16);
    const g = parseInt(hex.slice(3,5), 16);
    const b = parseInt(hex.slice(5,7), 16);
    return `${r},${g},${b}`;
}

// ── Theme definitions ────────────────────────────────────────────────────────────────────────
// All colors applied as inline styles (St pseudo-class :hover doesn't work
// with inline styles, so hover is handled via enter-event/leave-event signals).
const THEMES = {
    dark: {
        launcher:           'background-color: #1e1e2e; border: 1px solid rgba(255,255,255,0.12); border-radius: 12px;',
        searchRow:          'border-bottom: 1px solid rgba(255,255,255,0.08);',
        searchEntry:        'color: #cdd6f4; caret-color: #89b4fa;',
        chipRow:            'border-bottom: 1px solid rgba(255,255,255,0.08); background-color: rgba(0,0,0,0.15);',
        chip:               'color: rgba(205,214,244,0.6); background-color: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; font-size: 12px;',
        chipHover:          'color: #cdd6f4; background-color: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.18); border-radius: 20px; font-size: 12px;',
        chipActive:         'color: #89b4fa; background-color: rgba(137,180,250,0.15); border: 1px solid rgba(137,180,250,0.4); border-radius: 20px; font-size: 12px;',
        chipActiveHover:    'color: #a8c8ff; background-color: rgba(137,180,250,0.22); border: 1px solid rgba(137,180,250,0.55); border-radius: 20px; font-size: 12px;',
        sectionLabel:       'color: rgba(205,214,244,0.35);',
        sectionLine:        'background-color: rgba(255,255,255,0.07);',
        resultHover:        'background-color: rgba(255,255,255,0.06);',
        resultActive:       'background-color: rgba(137,180,250,0.12);',
        resultIcon:         'background-color: rgba(255,255,255,0.07);',
        resultTitle:        'color: #cdd6f4;',
        resultSubtitle:     'color: rgba(205,214,244,0.5);',
        footer:             'border-top: 1px solid rgba(255,255,255,0.07); background-color: rgba(0,0,0,0.15); border-radius: 0 0 12px 12px;',
        footerText:         'color: rgba(205,214,244,0.45);',
        footerHint:         'color: rgba(205,214,244,0.3);',
        kbd:                'color: rgba(205,214,244,0.5); background-color: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.12); border-radius: 4px; padding: 1px 5px; font-size: 11px;',
        settingsBtn:        'color: rgba(205,214,244,0.4); border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;',
        settingsBtnHover:   'color: #cdd6f4; border-radius: 6px; padding: 4px 5px; background-color: rgba(255,255,255,0.10); border: none;',
    },
    // Muted: warm medium-dark gray, earthy tones, amber accent
    muted: {
        launcher:           'background-color: #2a2825; border: 1px solid rgba(255,220,180,0.10); border-radius: 12px;',
        searchRow:          'border-bottom: 1px solid rgba(255,220,180,0.07);',
        searchEntry:        'color: #d4cfc8; caret-color: #c8a96e;',
        chipRow:            'border-bottom: 1px solid rgba(255,220,180,0.07); background-color: rgba(0,0,0,0.18);',
        chip:               'color: rgba(212,207,200,0.5); background-color: rgba(255,220,180,0.04); border: 1px solid rgba(255,220,180,0.10); border-radius: 20px; font-size: 12px;',
        chipHover:          'color: #d4cfc8; background-color: rgba(255,220,180,0.09); border: 1px solid rgba(255,220,180,0.18); border-radius: 20px; font-size: 12px;',
        chipActive:         'color: #c8a96e; background-color: rgba(200,169,110,0.14); border: 1px solid rgba(200,169,110,0.35); border-radius: 20px; font-size: 12px;',
        chipActiveHover:    'color: #dfc080; background-color: rgba(200,169,110,0.22); border: 1px solid rgba(200,169,110,0.50); border-radius: 20px; font-size: 12px;',
        sectionLabel:       'color: rgba(212,207,200,0.28);',
        sectionLine:        'background-color: rgba(255,220,180,0.06);',
        resultHover:        'background-color: rgba(255,220,180,0.05);',
        resultActive:       'background-color: rgba(200,169,110,0.10);',
        resultIcon:         'background-color: rgba(255,220,180,0.05);',
        resultTitle:        'color: #d4cfc8;',
        resultSubtitle:     'color: rgba(212,207,200,0.45);',
        footer:             'border-top: 1px solid rgba(255,220,180,0.06); background-color: rgba(0,0,0,0.18); border-radius: 0 0 12px 12px;',
        footerText:         'color: rgba(212,207,200,0.38);',
        footerHint:         'color: rgba(212,207,200,0.22);',
        kbd:                'color: rgba(212,207,200,0.42); background-color: rgba(255,220,180,0.05); border: 1px solid rgba(255,220,180,0.10); border-radius: 4px; padding: 1px 5px; font-size: 11px;',
        settingsBtn:        'color: rgba(212,207,200,0.32); border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;',
        settingsBtnHover:   'color: #d4cfc8; border-radius: 6px; padding: 4px 5px; background-color: rgba(255,220,180,0.07); border: none;',
    },
    light: {
        launcher:           'background-color: #ffffff; border: 1px solid rgba(0,0,0,0.12); border-radius: 12px;',
        searchRow:          'border-bottom: 1px solid rgba(0,0,0,0.07);',
        searchEntry:        'color: #1c1c2e; caret-color: #3a6bc9;',
        chipRow:            'border-bottom: 1px solid rgba(0,0,0,0.07); background-color: rgba(0,0,0,0.02);',
        chip:               'color: rgba(28,28,46,0.55); background-color: rgba(0,0,0,0.05); border: 1px solid rgba(0,0,0,0.10); border-radius: 20px; font-size: 12px;',
        chipHover:          'color: #1c1c2e; background-color: rgba(0,0,0,0.10); border: 1px solid rgba(0,0,0,0.18); border-radius: 20px; font-size: 12px;',
        chipActive:         'color: #3a6bc9; background-color: rgba(58,107,201,0.10); border: 1px solid rgba(58,107,201,0.35); border-radius: 20px; font-size: 12px;',
        chipActiveHover:    'color: #2a5bb9; background-color: rgba(58,107,201,0.17); border: 1px solid rgba(58,107,201,0.50); border-radius: 20px; font-size: 12px;',
        sectionLabel:       'color: rgba(28,28,46,0.38);',
        sectionLine:        'background-color: rgba(0,0,0,0.07);',
        resultHover:        'background-color: rgba(0,0,0,0.04);',
        resultActive:       'background-color: rgba(58,107,201,0.08);',
        resultIcon:         'background-color: rgba(0,0,0,0.05);',
        resultTitle:        'color: #1c1c2e;',
        resultSubtitle:     'color: rgba(28,28,46,0.5);',
        footer:             'border-top: 1px solid rgba(0,0,0,0.07); background-color: rgba(0,0,0,0.02); border-radius: 0 0 12px 12px;',
        footerText:         'color: rgba(28,28,46,0.45);',
        footerHint:         'color: rgba(28,28,46,0.3);',
        kbd:                'color: rgba(28,28,46,0.45); background-color: rgba(0,0,0,0.06); border: 1px solid rgba(0,0,0,0.12); border-radius: 4px; padding: 1px 5px; font-size: 11px;',
        settingsBtn:        'color: rgba(28,28,46,0.38); border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;',
        settingsBtnHover:   'color: #1c1c2e; border-radius: 6px; padding: 4px 5px; background-color: rgba(0,0,0,0.08); border: none;',
    },
    // Pastel: medium dark with soft pastel pink/lavender accents
    pastel: {
        launcher:           'background-color: #2d2438; border: 1px solid rgba(220,180,255,0.15); border-radius: 12px;',
        searchRow:          'border-bottom: 1px solid rgba(220,180,255,0.10);',
        searchEntry:        'color: #e8d8f0; caret-color: #d4a8e8;',
        chipRow:            'border-bottom: 1px solid rgba(220,180,255,0.10); background-color: rgba(0,0,0,0.18);',
        chip:               'color: rgba(232,216,240,0.5); background-color: rgba(220,180,255,0.05); border: 1px solid rgba(220,180,255,0.12); border-radius: 20px; font-size: 12px;',
        chipHover:          'color: #e8d8f0; background-color: rgba(220,180,255,0.10); border: 1px solid rgba(220,180,255,0.22); border-radius: 20px; font-size: 12px;',
        chipActive:         'color: #d4a8e8; background-color: rgba(212,168,232,0.16); border: 1px solid rgba(212,168,232,0.38); border-radius: 20px; font-size: 12px;',
        chipActiveHover:    'color: #e8c4f8; background-color: rgba(212,168,232,0.24); border: 1px solid rgba(212,168,232,0.52); border-radius: 20px; font-size: 12px;',
        sectionLabel:       'color: rgba(232,216,240,0.30);',
        sectionLine:        'background-color: rgba(220,180,255,0.08);',
        resultHover:        'background-color: rgba(220,180,255,0.06);',
        resultActive:       'background-color: rgba(212,168,232,0.12);',
        resultIcon:         'background-color: rgba(220,180,255,0.07);',
        resultTitle:        'color: #e8d8f0;',
        resultSubtitle:     'color: rgba(232,216,240,0.48);',
        footer:             'border-top: 1px solid rgba(220,180,255,0.08); background-color: rgba(0,0,0,0.18); border-radius: 0 0 12px 12px;',
        footerText:         'color: rgba(232,216,240,0.40);',
        footerHint:         'color: rgba(232,216,240,0.22);',
        kbd:                'color: rgba(232,216,240,0.45); background-color: rgba(220,180,255,0.07); border: 1px solid rgba(220,180,255,0.12); border-radius: 4px; padding: 1px 5px; font-size: 11px;',
        settingsBtn:        'color: rgba(232,216,240,0.38); border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;',
        settingsBtnHover:   'color: #e8d8f0; border-radius: 6px; padding: 4px 5px; background-color: rgba(220,180,255,0.09); border: none;',
    },
    // Soft: near-black, green-tinted accent, very minimal chips
    soft: {
        launcher:           'background-color: #141414; border: 1px solid rgba(255,255,255,0.08); border-radius: 12px;',
        searchRow:          'border-bottom: 1px solid rgba(255,255,255,0.06);',
        searchEntry:        'color: #c8c8c8; caret-color: #7ab87a;',
        chipRow:            'border-bottom: 1px solid rgba(255,255,255,0.05); background-color: rgba(0,0,0,0.25);',
        chip:               'color: rgba(200,200,200,0.35); background-color: transparent; border: 1px solid rgba(255,255,255,0.06); border-radius: 20px; font-size: 12px;',
        chipHover:          'color: rgba(200,200,200,0.6); background-color: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.10); border-radius: 20px; font-size: 12px;',
        chipActive:         'color: #7ab87a; background-color: rgba(122,184,122,0.12); border: 1px solid rgba(122,184,122,0.30); border-radius: 20px; font-size: 12px;',
        chipActiveHover:    'color: #96cc96; background-color: rgba(122,184,122,0.20); border: 1px solid rgba(122,184,122,0.45); border-radius: 20px; font-size: 12px;',
        sectionLabel:       'color: rgba(200,200,200,0.22);',
        sectionLine:        'background-color: rgba(255,255,255,0.04);',
        resultHover:        'background-color: rgba(255,255,255,0.04);',
        resultActive:       'background-color: rgba(122,184,122,0.09);',
        resultIcon:         'background-color: rgba(255,255,255,0.05);',
        resultTitle:        'color: #c8c8c8;',
        resultSubtitle:     'color: rgba(200,200,200,0.4);',
        footer:             'border-top: 1px solid rgba(255,255,255,0.05); background-color: rgba(0,0,0,0.25); border-radius: 0 0 12px 12px;',
        footerText:         'color: rgba(200,200,200,0.32);',
        footerHint:         'color: rgba(200,200,200,0.18);',
        kbd:                'color: rgba(200,200,200,0.35); background-color: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); border-radius: 4px; padding: 1px 5px; font-size: 11px;',
        settingsBtn:        'color: rgba(200,200,200,0.3); border-radius: 6px; padding: 4px 5px; background-color: transparent; border: none;',
        settingsBtnHover:   'color: rgba(200,200,200,0.65); border-radius: 6px; padding: 4px 5px; background-color: rgba(255,255,255,0.06); border: none;',
    },
};

export const LauncherWidget = GObject.registerClass(
    { Signals: { 'close': {} } },
    class LauncherWidget extends St.BoxLayout {

        _init(settings, providerManager, history, onPrefs) {
            super._init({
                ...VERTICAL_BOX,
                style_class: 'katip-launcher',
                reactive: true,
            });

            this._settings        = settings;
            this._providerManager = providerManager;
            this._history         = history;
            this._onPrefs         = onPrefs;
            this._pool            = []; // everything found for the current query
            this._results         = []; // the ranked part of it on display
            this._activeIndex     = 0;
            this._userSelected    = false; // selection moved since the last query
            this._activeMode      = 'all';
            this._debounceId      = null;
            this._resultItems     = [];
            this._queryGen        = 0;
            this._didActivate     = false;
            // Acquire cached desktop settings for system theme
            this._desktopSettings = _acquireDesktopSettings();
            this._t               = this._getTheme();

            this.set_style(this._t.launcher);

            this._buildSearchBar();
            this._buildModeChips();
            this._buildResultsBox();
            this._buildFooter();

        }

        _getTheme() {
            let name = 'dark';
            try { name = this._settings.get_string('color-theme') ?? 'dark'; } catch (_e) {}

            // System theme — built dynamically from GSettings
            if (name === 'system') return buildSystemTheme(this._desktopSettings);

            // Check user custom themes first
            try {
                const raw = this._settings.get_string('custom-themes');
                const customs = JSON.parse(raw);
                if (Array.isArray(customs)) {
                    const custom = customs.find(t => t.name === name);
                    if (custom) {
                        const base = THEMES[custom.base] ?? THEMES.dark;
                        return { ...base, ...(custom.overrides ?? {}) };
                    }
                }
            } catch (_e) {}

            return THEMES[name] ?? THEMES.dark;
        }

        _connectSystemThemeSignals() {
            this._disconnectSystemThemeSignals();
            if (!this._desktopSettings) return;
            try {
                this._systemThemeIds = [];
                for (const key of ['color-scheme', 'accent-color']) {
                    this._systemThemeIds.push(
                        this._desktopSettings.connect(`changed::${key}`, () => {
                            if (this._settings.get_string('color-theme') === 'system')
                                this._rebuildTheme();
                        })
                    );
                }
            } catch (_e) {}
        }

        _disconnectSystemThemeSignals() {
            try {
                for (const id of (this._systemThemeIds ?? []))
                    this._desktopSettings?.disconnect(id);
                this._systemThemeIds = [];
            } catch (_e) {}
        }

        _rebuildTheme() {
            this._t = this._getTheme();
            this.set_style(this._t.launcher);
            if (this._searchRow) this._searchRow.set_style(this._t.searchRow);
            if (this._entry) this._entry.set_style(this._t.searchEntry);
            if (this._escLabel) this._escLabel.set_style(this._t.kbd);
            if (this._chipBox) this._chipBox.set_style(this._t.chipRow);
            for (const [id, chip] of Object.entries(this._chips ?? {})) {
                const isActive = id === this._activeMode;
                chip.set_style(isActive ? this._t.chipActive : this._t.chip);
            }
            if (this._footer) this._footer.set_style(this._t.footer);
            // Rebuild footer label styles
            for (const lbl of (this._footerKeyLabels ?? []))
                lbl.set_style(this._t.kbd);
            for (const lbl of (this._footerTextLabels ?? []))
                lbl.set_style(`font-size: 11px; ${this._t.footerText}`);
            if (this._footerHintLabel)
                this._footerHintLabel.set_style(`font-size: 11px; ${this._t.footerHint}`);
        }

        // Wire hover highlight on any St.Button using JS signals,
        // since set_style() overrides :hover pseudo-class CSS entirely.
        _addHover(btn, normalStyle, hoverStyle) {
            btn.connect('enter-event', () => {
                btn.set_style(hoverStyle);
                return Clutter.EVENT_PROPAGATE;
            });
            btn.connect('leave-event', () => {
                btn.set_style(normalStyle);
                return Clutter.EVENT_PROPAGATE;
            });
        }

        // ── Build ─────────────────────────────────────────────────────────────────────────

        _buildSearchBar() {
            const t = this._t;

            this._searchRow = new St.BoxLayout({
                style_class: 'katip-search-row',
                style: t.searchRow,
                x_expand: true,
            });

            this._searchRow.add_child(new St.Icon({
                icon_name: 'system-search-symbolic',
                icon_size: 16,
                style: `margin: 0 8px 0 4px; opacity: 0.6;`,
                y_align: Clutter.ActorAlign.CENTER,
            }));

            this._entry = new St.Entry({
                style_class: 'katip-search-entry',
                style: t.searchEntry,
                hint_text: 'Search apps, files, calculate…',
                x_expand: true,
                can_focus: true,
            });
            this._entry.clutter_text.connect('text-changed', () => this._scheduleQuery());
            this._entry.clutter_text.connect('key-press-event', (_a, ev) => this._onKeyPress(ev));
            // GNOME Shell 51 routes Return through Clutter controllers, so the
            // 'key-press-event' handler above no longer sees Enter (other keys
            // still arrive). The 'activate' signal is the portable way to catch
            // Enter across Shell 45–51. _onEntryActivate guards against the
            // older-shell case where key-press already handled it.
            this._entry.clutter_text.connect('activate', () => this._onEntryActivate());

            this._searchRow.add_child(this._entry);

            this._escLabel = new St.Label({
                text: 'Esc',
                style_class: 'katip-kbd-hint',
                style: t.kbd,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._searchRow.add_child(this._escLabel);

            const settingsBtn = new St.Button({
                style_class: 'katip-settings-btn',
                style: t.settingsBtn,
                can_focus: false,
                reactive: true,
                track_hover: true,
                y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({
                    icon_name: 'emblem-system-symbolic',
                    icon_size: 14,
                }),
            });
            settingsBtn.connect('clicked', () => {
                // Schedule prefs after the close signal so the overlay is
                // fully destroyed before the prefs window opens
                const onPrefs = this._onPrefs;
                this.emit('close');
                if (onPrefs) {
                    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                        onPrefs();
                        return GLib.SOURCE_REMOVE;
                    });
                }
            });
            this._addHover(settingsBtn, t.settingsBtn, t.settingsBtnHover);
            this._searchRow.add_child(settingsBtn);
            this.add_child(this._searchRow);
        }

        _buildModeChips() {
            const t = this._t;

            // ── Handwriting canvas ───────────────────────────────────────────────────
            this._hwCanvas = null;
            this._hwEnabled = false;
            try { this._hwEnabled = this._settings.get_boolean('handwriting-enabled'); } catch (_e) {}

            if (this._hwEnabled) {
                this._hwCanvas = new HandwritingCanvas(this._settings);
                this._hwCanvas.setEntryActor(this._searchRow);
                this._hwCanvas.onTextRecognised = (text) => {
                    let append = false;
                    try { append = this._settings.get_boolean('handwriting-append'); } catch (_e) {}
                    const current = this._entry.get_text();
                    const newText = append ? (current + text) : text;
                    this._entry.set_text(newText);
                    this._entry.grab_key_focus();
                    this._runQuery(newText);
                };
                this._hwCanvas.onCanvasHidden = () => {
                    this._entry.grab_key_focus();
                };
                // widget is added by extension.js to layoutManager as a
                // separate top-level chrome actor so it can float freely.
            }

            // ── Category chips ─────────────────────────────────────────────────────
            this._chipBox = new St.BoxLayout({
                ...VERTICAL_BOX,
                style_class: 'katip-chip-box',
                style: t.chipRow,
                x_expand: true,
            });
            let chipRow = new St.BoxLayout({ style_class: 'katip-chip-row' });
            this._chipBox.add_child(chipRow);

            this._chips = {};
            const modes = [
                { id: 'all', label: 'All' },
                ...this._providerManager.providers
                    .filter(p => !HIDDEN_CHIP_PROVIDERS.has(p.id))
                    .map(p => ({ id: p.id, label: p.label })),
            ];

            for (const mode of modes) {
                const isActive = mode.id === 'all';
                const chip = new St.Button({
                    label: mode.label,
                    style_class: 'katip-chip',
                    style: isActive ? t.chipActive : t.chip,
                    reactive: true,
                    track_hover: true,
                    can_focus: false,
                });
                chip.connect('clicked', () => this._setMode(mode.id));
                // Hover: use chipHover for inactive, chipActiveHover for active
                chip.connect('enter-event', () => {
                    const isActive = this._activeMode === mode.id;
                    chip.set_style(isActive ? this._t.chipActiveHover : this._t.chipHover);
                    return Clutter.EVENT_PROPAGATE;
                });
                chip.connect('leave-event', () => {
                    const isActive = this._activeMode === mode.id;
                    chip.set_style(isActive ? this._t.chipActive : this._t.chip);
                    return Clutter.EVENT_PROPAGATE;
                });
                this._chips[mode.id] = chip;
                chipRow.add_child(chip);
            }

            this.add_child(this._chipBox);
        }

        _buildResultsBox() {
            this._resultsBox = new St.BoxLayout({
                ...VERTICAL_BOX,
                x_expand: true,
                style_class: 'katip-results-box',
            });
            this.add_child(this._resultsBox);
        }

        _buildFooter() {
            const t = this._t;

            this._footer = new St.BoxLayout({
                style_class: 'katip-footer',
                style: t.footer,
                x_expand: true,
            });

            this._footerKeyLabels  = [];
            this._footerTextLabels = [];
            for (const [key, desc] of [['↑ ↓', 'navigate'], ['↵', 'open'], ['⇥', 'filter']]) {
                const hint = new St.BoxLayout({ style: 'margin-right: 14px;' });
                const keyLbl = new St.Label({
                    text: key,
                    style_class: 'katip-kbd-hint',
                    style: t.kbd,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                const descLbl = new St.Label({
                    text: ` ${desc}`,
                    style: `font-size: 11px; ${t.footerText}`,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                this._footerKeyLabels.push(keyLbl);
                this._footerTextLabels.push(descLbl);
                hint.add_child(keyLbl);
                hint.add_child(descLbl);
                this._footer.add_child(hint);
            }

            this._altHintBox = new St.BoxLayout({ style: 'margin-right: 14px;', visible: false });
            const altKeyLabel = new St.Label({
                text: 'Ctrl+↵',
                style_class: 'katip-kbd-hint',
                style: t.kbd,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._altHintBox.add_child(altKeyLabel);
            this._altHintLabel = new St.Label({
                text: '',
                style: `font-size: 11px; ${t.footerText}`,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._altHintBox.add_child(this._altHintLabel);
            this._footer.add_child(this._altHintBox);

            this._pinHintBox = new St.BoxLayout({ style: 'margin-right: 14px;', visible: false });
            const pinKeyLabel = new St.Label({
                text: 'Ctrl+P',
                style_class: 'katip-kbd-hint',
                style: t.kbd,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._pinHintLabel = new St.Label({
                text: '',
                style: `font-size: 11px; ${t.footerText}`,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._pinHintBox.add_child(pinKeyLabel);
            this._pinHintBox.add_child(this._pinHintLabel);
            this._footer.add_child(this._pinHintBox);
            this._footerKeyLabels.push(altKeyLabel, pinKeyLabel);
            this._footerTextLabels.push(this._altHintLabel, this._pinHintLabel);

            this._footer.add_child(new St.Widget({ x_expand: true }));

            // Format the actual keybinding from settings for display
            const accelStr = (() => {
                try {
                    const raw = this._settings.get_strv('toggle-launcher')[0] ?? '<Control>space';
                    return raw
                        .replace('<Control>', 'Ctrl+')
                        .replace('<Shift>', 'Shift+')
                        .replace('<Alt>', 'Alt+')
                        .replace('<Super>', 'Super+')
                        .replace('<Primary>', 'Ctrl+')
                        .replace('space', 'Space')
                        .replace('Return', 'Enter');
                } catch (_e) { return 'Ctrl+Space'; }
            })();
            this._footerHintLabel = new St.Label({
                text: accelStr,
                style: `font-size: 11px; ${t.footerHint}`,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._footer.add_child(this._footerHintLabel);

            this.add_child(this._footer);
        }

        // ── Mode ─────────────────────────────────────────────────────────────────────────

        _setMode(modeId) {
            const t = this._t;
            if (this._chips[this._activeMode])
                this._chips[this._activeMode].set_style(t.chip);
            this._activeMode = modeId;
            if (this._chips[modeId])
                this._chips[modeId].set_style(t.chipActive);
            this._entry.grab_key_focus();
            this._runQuery(this._entry.get_text());
        }

        // Visually highlight the chip matching a detected text prefix.
        // Uses a distinct accent ring rather than fully activating the chip,
        // so the user can see the filter is text-driven (not chip-selected).
        _updateChipForPrefix(prefixProviderId) {
            const t = this._t;
            for (const [id, chip] of Object.entries(this._chips ?? {})) {
                const isChipActive  = id === this._activeMode;
                const isPrefixMatch = id === prefixProviderId;
                if (isPrefixMatch && !isChipActive) {
                    // Highlight without marking as the active chip
                    chip.set_style(t.chipActive +
                        ' box-shadow: 0 0 0 2px rgba(255,255,255,0.25);');
                } else {
                    chip.set_style(isChipActive ? t.chipActive : t.chip);
                }
            }
        }

        // ── Query ─────────────────────────────────────────────────────────────────────────

        _scheduleQuery() {
            this._cancelScheduledQuery();
            this._debounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
                this._debounceId = null;
                this._runQuery(this._entry.get_text());
                return GLib.SOURCE_REMOVE;
            });
        }

        _cancelScheduledQuery() {
            if (!this._debounceId) return;
            GLib.source_remove(this._debounceId);
            this._debounceId = null;
        }

        // Keys that act on a result call this first: within the debounce
        // interval the list still shows what matched the previous text.
        _flushScheduledQuery() {
            if (this._debounceId) this._runQuery(this._entry.get_text());
        }

        // "file budget" or "/file budget" → { providerId, searchText }, or null.
        _parseKeyword(text) {
            const prefixChar = this._settings.get_string('text-prefix-char');
            const prefixed   = !!prefixChar && text.startsWith(prefixChar);
            const rest       = prefixed ? text.slice(prefixChar.length) : text;

            const spaceIdx = rest.indexOf(' ');
            if (spaceIdx < 0 && !prefixed) return null;
            const keyword = (spaceIdx < 0 ? rest : rest.slice(0, spaceIdx)).toLowerCase();

            if (!Object.hasOwn(KEYWORDS, keyword)) return null;
            if (!prefixed && PREFIX_ONLY.has(keyword)) return null;
            const providerId = KEYWORDS[keyword];
            if (!this._providerManager.get(providerId)) return null;
            if (!prefixed && this._providerManager.get('shortcuts')?.load()
                .some(sc => sc.trigger === keyword)) return null;

            return { providerId, searchText: spaceIdx < 0 ? '' : rest.slice(spaceIdx + 1) };
        }

        _runQuery(text) {
            this._cancelScheduledQuery();
            this._userSelected = false;
            const gen     = ++this._queryGen;
            const manager = this._providerManager;

            const keyword    = this._parseKeyword(text);
            const mode       = keyword?.providerId ?? this._activeMode;
            const searchText = keyword?.searchText ?? text;
            this._updateChipForPrefix(keyword?.providerId ?? null);

            const providers = mode === 'all' ? manager.providers : [manager.get(mode)];

            this._searchText = searchText.trim();
            this._pool = this._searchText
                ? [] : manager.pinnedResults(mode === 'all' ? null : mode);

            for (const provider of providers) {
                // Selected by chip or keyword, a provider's own trigger is implied.
                const trigger = mode === 'all' ? null : provider.trigger;
                const query   = trigger && !searchText.toLowerCase().startsWith(trigger)
                    ? trigger + searchText : searchText;
                try {
                    const ret = manager.query(provider, query);
                    if (typeof ret.then !== 'function') {
                        this._pool.push(...ret);
                        continue;
                    }
                    ret.then(results => {
                        if (gen !== this._queryGen || !results.length) return;
                        this._pool.push(...results);
                        this._render(this._userSelected);
                    }).catch(e => console.warn(`[Katip] ${provider.id}:`, e.message));
                } catch (e) {
                    console.warn(`[Katip] ${provider.id}:`, e.message);
                }
            }
            this._render();
        }

        _render(preserveActive = false) {
            const text   = this._searchText;
            const max    = this._settings.get_int('max-results');
            const ranked = rankResults(dedupe(this._pool), {
                text,
                getScore:    id => this._history.getScore(id),
                recentFirst: this._settings.get_boolean('results-recent-first'),
            });
            this._displayResults(text ? limitResults(ranked, max) : ranked.slice(0, max), preserveActive);
        }

        // ── Display ───────────────────────────────────────────────────────────────────────

        _displayResults(results, preserveActive = false) {
            // When late results arrive, keep a selection the user has made
            // instead of snapping back to the top.
            const prevActiveId = preserveActive
                ? this._results[this._activeIndex]?.id
                : null;

            for (const item of this._resultItems) item.destroy();
            this._resultItems = [];
            this._resultsBox.remove_all_children();

            this._results = results;
            if (prevActiveId != null) {
                const idx = results.findIndex(r => r.id === prevActiveId);
                this._activeIndex = idx >= 0 ? idx : (results.length > 0 ? 0 : -1);
            } else {
                this._activeIndex = results.length > 0 ? 0 : -1;
            }

            const t           = this._t;
            const showHeaders = this._settings.get_boolean('show-section-headers');
            let lastGroup     = null;

            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const group  = result.pinned ? 'pinned' : result._providerId;

                if (showHeaders && group !== lastGroup) {
                    const label = (result.pinned ? 'Pinned' : PROVIDER_LABELS[group] ?? group).toUpperCase();

                    const headerRow = new St.BoxLayout({
                        style_class: 'katip-section-header',
                        x_expand: true,
                        y_align: Clutter.ActorAlign.CENTER,
                    });
                    headerRow.add_child(new St.Label({
                        text: label,
                        style_class: 'katip-section-label',
                        style: t.sectionLabel,
                        y_align: Clutter.ActorAlign.CENTER,
                    }));
                    const line = new St.Widget({
                        style_class: 'katip-section-line',
                        style: t.sectionLine,
                        x_expand: true,
                        y_align: Clutter.ActorAlign.CENTER,
                    });
                    headerRow.add_child(line);
                    this._resultsBox.add_child(headerRow);
                    lastGroup = group;
                }

                const item = new ResultItem(result, i === this._activeIndex, t);
                item.actor.connect('enter-event', () => {
                    // Ignore the synthetic crossing event Clutter emits when a
                    // freshly-rebuilt row lands under a motionless pointer — it
                    // would override the default top-result selection without the
                    // user actually moving the mouse. Honour hover only once the
                    // pointer has genuinely moved from where it was at display time.
                    const [px, py] = global.get_pointer();
                    if (this._pointerOnDisplay &&
                        px === this._pointerOnDisplay[0] &&
                        py === this._pointerOnDisplay[1])
                        return Clutter.EVENT_PROPAGATE;
                    this._select(i);
                    return Clutter.EVENT_PROPAGATE;
                });
                item.actor.connect('button-press-event', (_a, event) => {
                    const button = event.get_button();
                    const ctrl   = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;
                    if (button === 1 || button === 2)
                        this._activate(result, ctrl || button === 2);
                    return Clutter.EVENT_STOP;
                });
                this._resultItems.push(item);
                this._resultsBox.add_child(item.actor);
            }

            // Snapshot the pointer position so the per-row enter handler can tell
            // a real hover (pointer moved) from a synthetic crossing caused by
            // rebuilding the list under a motionless pointer.
            this._pointerOnDisplay = global.get_pointer();

            this._updateAltHint();
        }

        // Selection made by the user, as opposed to the default top result
        _select(idx) {
            this._userSelected = true;
            this._setActiveIndex(idx);
        }

        _setActiveIndex(idx) {
            if (idx < 0 || idx >= this._results.length) return;
            this._resultItems[this._activeIndex]?.setActive(false);
            this._activeIndex = idx;
            this._resultItems[this._activeIndex]?.setActive(true);
            this._updateAltHint();
        }

        _updateAltHint() {
            const result = this._results[this._activeIndex];
            if (result?.activateAlt && result?.activateAltLabel) {
                let hint = ` ${result.activateAltLabel}`;
                if (result.activateDel) hint += ' · Del to delete';
                this._altHintLabel.set_text(hint);
                this._altHintBox.visible = true;
            } else if (result?.activateDel) {
                this._altHintLabel.set_text(' Del to delete');
                this._altHintBox.visible = true;
            } else {
                this._altHintBox.visible = false;
            }

            this._pinHintBox.visible = !!result && this._providerManager.canPin(result);
            this._pinHintLabel.set_text(result?.pinned ? ' unpin' : ' pin');
        }

        // Run a result's action. `alt` is Ctrl+Enter, Ctrl+click or middle click.
        _activate(result, alt) {
            if (alt && !result.activateAlt) return;
            try {
                if (alt) {
                    result.activateAlt();
                } else {
                    this._history.record(result.id);
                    result.activate();
                }
            } catch (e) {
                console.error(`[Katip] ${result.id}:`, e);
                Main.notifyError(`Katip: ${result.title}`, e.message);
            }

            if (!alt && result.activateFill !== undefined) {
                // Continue from the result, e.g. a chained calculation
                this._entry.set_text(result.activateFill);
                this._entry.clutter_text.set_cursor_position(-1);
                this._runQuery(result.activateFill);
            } else if (alt ? result.activateAltKeepOpen : result.activateKeepOpen) {
                this._runQuery(this._entry.get_text());
            } else {
                this._closeAfterActivation();
            }
        }

        _activateSelection(alt) {
            this._flushScheduledQuery();
            const result = this._results[this._activeIndex];
            if (result) this._activate(result, alt);
        }

        _togglePin() {
            this._flushScheduledQuery();
            const result = this._results[this._activeIndex];
            if (!result || !this._providerManager.canPin(result)) return;
            this._providerManager.togglePin(result);
            this._runQuery(this._entry.get_text());
            const idx = this._results.findIndex(r => r.id === result.id);
            if (idx >= 0) this._select(idx);
        }

        // 'activate' fires on Enter across Shell 45–51. On Shell ≤50 the
        // 'key-press-event' Return case already ran (and set _lastEnterTime),
        // so skip to avoid a double activation; on Shell 51 only this fires.
        _onEntryActivate() {
            const now = GLib.get_monotonic_time();
            if (this._lastEnterTime && now - this._lastEnterTime < 200000) // 200 ms
                return;
            const event = Clutter.get_current_event();
            if (event && this._isRepeat(event)) return;
            const ctrl = event
                ? (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0
                : false;
            this._activateSelection(ctrl);
        }

        // Holding Enter must not count as the second press that confirms a
        // shutdown.
        _isRepeat(event) {
            return (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED) !== 0;
        }

        _closeAfterActivation() {
            this._didActivate = true;
            this.emit('close');
        }

        get searchText() {
            return this._entry?.get_text() ?? '';
        }

        // ── Keyboard ───────────────────────────────────────────────────────────────────────

        _onKeyPress(event) {
            const sym  = event.get_key_symbol();
            const ctrl = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;

            // Ctrl+C — copy result for providers that support it (e.g. calculator)
            if (ctrl && sym === Clutter.KEY_c) {
                this._flushScheduledQuery();
                const result = this._results[this._activeIndex];
                // A selection in the search box is what the user means to copy
                if (result?.activateCopy && !this._entry.clutter_text.get_selection()) {
                    result.activateCopy();
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            }

            if (ctrl && sym === Clutter.KEY_p) {
                this._togglePin();
                return Clutter.EVENT_STOP;
            }

            switch (sym) {
            case Clutter.KEY_Escape:
            case Clutter.KEY_Super_L:
            case Clutter.KEY_Super_R:
                this.emit('close');
                return Clutter.EVENT_STOP;

            case Clutter.KEY_Delete: {
                // With text to the right of the cursor (or selected), Delete
                // edits the search text as usual.
                const input = this._entry.clutter_text;
                const pos   = input.get_cursor_position();
                const atEnd = pos === -1 || pos === input.get_text().length;
                if (!atEnd || input.get_selection()) return Clutter.EVENT_PROPAGATE;
                this._flushScheduledQuery();
                const result = this._results[this._activeIndex];
                if (!result?.activateDel) return Clutter.EVENT_PROPAGATE;
                const idx = this._activeIndex;
                result.activateDel();
                this._runQuery(this._entry.get_text());
                this._select(Math.min(idx, this._results.length - 1));
                return Clutter.EVENT_STOP;
            }
            case Clutter.KEY_Up:
                this._flushScheduledQuery();
                this._select(this._activeIndex - 1);
                return Clutter.EVENT_STOP;
            case Clutter.KEY_Down:
                this._flushScheduledQuery();
                this._select(this._activeIndex + 1);
                return Clutter.EVENT_STOP;
            case Clutter.KEY_Return:
            case Clutter.KEY_KP_Enter:
                // On Shell ≤50 this path still fires for Enter; record the time
                // so the 'activate' handler doesn't re-activate the same press.
                // On Shell 51 this case never runs — 'activate' handles Enter.
                this._lastEnterTime = GLib.get_monotonic_time();
                if (!this._isRepeat(event)) this._activateSelection(ctrl);
                return Clutter.EVENT_STOP;
            case Clutter.KEY_Tab:
                this._cycleMode(1);
                return Clutter.EVENT_STOP;
            case Clutter.KEY_ISO_Left_Tab:
                this._cycleMode(-1);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }

        _cycleMode(step) {
            const ids = ['all', ...this._providerManager.providers
                .filter(p => !HIDDEN_CHIP_PROVIDERS.has(p.id))
                .map(p => p.id)];
            const cur = ids.indexOf(this._activeMode);
            this._setMode(ids[(cur + step + ids.length) % ids.length]);
        }

        getHwCanvas() {
            return this._hwCanvas ?? null;
        }

        // Keep the chips on one line: first by tightening them, and only in a
        // very narrow launcher by using more rows. Sizes are only known once on
        // the stage.
        _fitChips() {
            const chips = Object.values(this._chips);
            const first = this._chipBox.get_first_child();
            const frame = this.get_theme_node();
            const avail = this.width - this._chipBox.get_theme_node().get_horizontal_padding()
                - frame.get_border_width(St.Side.LEFT) - frame.get_border_width(St.Side.RIGHT);

            const widthOf = chip => chip.get_preferred_width(-1)[1];
            const gap     = () => first.get_theme_node().get_length('spacing');
            const fits    = () => chips.reduce((sum, c) => sum + widthOf(c) + gap(), -gap()) <= avail;
            if (fits()) return;

            first.add_style_class_name('compact');
            for (const [id, label] of Object.entries(SHORT_CHIP_LABELS))
                this._chips[id]?.set_label(label);
            if (fits()) return;

            let row = first, used = 0;
            for (const chip of chips) {
                const width = widthOf(chip);
                if (used > 0 && used + gap() + width > avail) {
                    row = new St.BoxLayout({ style_class: 'katip-chip-row compact' });
                    this._chipBox.add_child(row);
                    used = 0;
                }
                used += (used > 0 ? gap() : 0) + width;
                if (row !== first) {
                    first.remove_child(chip);
                    row.add_child(chip);
                }
            }
        }

        grabFocus(savedText = '') {
            this._fitChips();
            global.stage.set_key_focus(this._entry);
            this._entry.grab_key_focus();
            this._connectSystemThemeSignals();
            this._connectStylusDetection();
            if (savedText) {
                this._entry.set_text(savedText);
                this._entry.clutter_text.set_cursor_position(savedText.length);
                this._runQuery(savedText);
            } else {
                this._runQuery('');
            }
        }

        _connectStylusDetection() {
            if (!this._hwCanvas || !this._hwEnabled) return;
            this._stylusLeaveId  = null;
            this._stylusInProximity = false; // only true after PROXIMITY_IN (16)

            this._stylusEventId = this.connect('captured-event', (_actor, event) => {
                const type = event.type();

                // PROXIMITY_IN — real stylus entered range
                if (type === PROXIMITY_IN) {
                    this._stylusInProximity = true;
                    if (this._stylusLeaveId) {
                        GLib.source_remove(this._stylusLeaveId);
                        this._stylusLeaveId = null;
                    }
                    // Re-enable reactivity for stylus input
                    if (this._hwCanvas?.widget)
                        this._hwCanvas.widget.reactive = true;
                    if (!this._hwCanvas.widget.visible)
                        this._hwCanvas.showOverlay();
                    return Clutter.EVENT_PROPAGATE;
                }

                // PROXIMITY_OUT — stylus left range
                if (type === PROXIMITY_OUT) {
                    this._stylusInProximity = false;
                    // Make canvas non-reactive immediately so finger/mouse
                    // clicks pass through to the launcher underneath
                    if (this._hwCanvas?.widget)
                        this._hwCanvas.widget.reactive = false;
                    const hasStrokes = this._hwCanvas?.hasStrokes?.() ?? false;
                    if (!hasStrokes && !this._stylusLeaveId) {
                        this._stylusLeaveId = GLib.timeout_add(
                            GLib.PRIORITY_DEFAULT, 500, () => {
                                this._stylusLeaveId = null;
                                this._hwCanvas?.hideOverlay();
                                return GLib.SOURCE_REMOVE;
                            }
                        );
                    }
                    return Clutter.EVENT_PROPAGATE;
                }

                // Only handle pointer events when stylus is confirmed in proximity
                // This prevents intercepting normal finger/mouse clicks
                if (!this._stylusInProximity) return Clutter.EVENT_PROPAGATE;

                const isPointerEvent = type === Clutter.EventType.MOTION ||
                                       type === Clutter.EventType.BUTTON_PRESS ||
                                       type === Clutter.EventType.BUTTON_RELEASE;
                if (!isPointerEvent) return Clutter.EVENT_PROPAGATE;

                // Only forward events within canvas bounds
                const [ex, ey] = event.get_coords();
                const [cx, cy] = this._hwCanvas.widget.get_transformed_position();
                const cw = this._hwCanvas.widget.width;
                const ch = this._hwCanvas.widget.height;
                const inside = ex >= cx && ex <= cx + cw &&
                               ey >= cy && ey <= cy + ch;
                if (inside)
                    return this._hwCanvas.handleEvent(event);

                return Clutter.EVENT_PROPAGATE;
            });
        }

        _disconnectStylusDetection() {
            if (this._stylusLeaveId) {
                GLib.source_remove(this._stylusLeaveId);
                this._stylusLeaveId = null;
            }
            if (this._stylusEventId) {
                this.disconnect(this._stylusEventId);
                this._stylusEventId = null;
            }
        }

        destroy() {
            this._cancelScheduledQuery();
            this._queryGen++; // drop results still on their way
            this._disconnectStylusDetection();
            this._disconnectSystemThemeSignals();
            this._hwCanvas?.destroy();
            this._hwCanvas = null;
            _releaseDesktopSettings();
            this._desktopSettings = null;
            super.destroy();
        }
    }
);
