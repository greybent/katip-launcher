// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';

import { DEFAULT_SHORTCUTS } from './defaultShortcuts.js';

// Adw.AlertDialog only exists since libadwaita 1.5 (GNOME 46).
function createDialog(parent, params) {
    if (Adw.AlertDialog) {
        const dialog = new Adw.AlertDialog(params);
        return { dialog, present: () => dialog.present(parent) };
    }
    const dialog = new Adw.MessageDialog({ ...params, transient_for: parent, modal: true });
    return { dialog, present: () => dialog.present() };
}

// Row titles and subtitles are parsed as markup; text with & or < in it would
// otherwise not show up at all.
const plain = text => GLib.markup_escape_text(String(text), -1);

function clearListBox(listBox) {
    let child;
    while ((child = listBox.get_first_child())) listBox.remove(child);
}

function loadJsonArray(settings, key) {
    try {
        const parsed = JSON.parse(settings.get_string(key));
        return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
        return [];
    }
}

export default class KatipLauncherPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the GSettings object alive for the window's lifetime. Without a
        // strong reference held here, GJS can collect it while the handlers
        // registered below are still live.
        window._settings = settings;
        window.set_default_size(600, 700);

        // Every handler below closes over GTK widgets that die with the window.
        // Track them so they can be disconnected on close, instead of firing
        // against destroyed widgets the next time a key changes.
        const settingsIds = [];
        const connectSetting = (signal, callback) =>
            settingsIds.push(settings.connect(signal, callback));

        const disconnectAll = () => {
            for (const id of settingsIds) {
                try { settings.disconnect(id); } catch (_e) {}
            }
            settingsIds.length = 0;
            // Also drop the About page's pending "Copied" reset, so it cannot
            // fire against a window that is going away.
            if (this._copyResetId) {
                try { GLib.source_remove(this._copyResetId); } catch (_e) {}
                this._copyResetId = null;
            }
        };
        try {
            window.connect('close-request', () => {
                disconnectAll();
                return false; // let the window close normally
            });
        } catch (_e) {
            // Older/newer prefs hosts may hand us something without
            // 'close-request' — fall back to teardown on destroy.
            try { window.connect('destroy', disconnectAll); } catch (_e2) {}
        }

        // ── Page: General ─────────────────────────────────────────────────
        const generalPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });
        window.add(generalPage);

        // Appearance group
        const appearGroup = new Adw.PreferencesGroup({ title: 'Appearance' });
        generalPage.add(appearGroup);

        // Launcher width
        const widthRow = new Adw.SpinRow({
            title: 'Launcher width',
            subtitle: 'Width of the search window in pixels',
            adjustment: new Gtk.Adjustment({
                lower: 400, upper: 1200, step_increment: 10, value: 750,
            }),
        });
        settings.bind('launcher-width', widthRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(widthRow);

        // Max results
        const maxRow = new Adw.SpinRow({
            title: 'Maximum results',
            subtitle: 'How many results to show at once',
            adjustment: new Gtk.Adjustment({
                lower: 3, upper: 20, step_increment: 1, value: 8,
            }),
        });
        settings.bind('max-results', maxRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(maxRow);

        // Overlay
        const overlayRow = new Adw.SwitchRow({
            title: 'Darken background',
            subtitle: 'Show a translucent overlay behind the launcher',
        });
        settings.bind('show-overlay', overlayRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(overlayRow);

        // Color theme
        const themeRow = new Adw.ActionRow({
            title: 'Color theme',
            subtitle: 'Visual style of the launcher window',
        });
        const BUILTIN_THEMES = ['dark', 'muted', 'light', 'soft', 'pastel', 'system'];

        const buildThemeMap = () => {
            const customNames = loadJsonArray(settings, 'custom-themes').map(t => t.name);
            return [...BUILTIN_THEMES, ...customNames];
        };

        // Replacing the model selects row 0 and emits notify::selected, which
        // must not be mistaken for the user picking the first theme.
        let rebuilding = false;
        const rebuildThemeCombo = () => {
            const map = buildThemeMap();
            const labels = map.map(n => n.charAt(0).toUpperCase() + n.slice(1));
            const idx = map.indexOf(settings.get_string('color-theme'));
            rebuilding = true;
            themeCombo.set_model(Gtk.StringList.new(labels));
            themeCombo.set_selected(Math.max(0, idx));
            rebuilding = false;
        };

        const themeCombo = new Gtk.DropDown({
            valign: Gtk.Align.CENTER,
            model: Gtk.StringList.new([]),
        });
        rebuildThemeCombo();

        themeCombo.connect('notify::selected', () => {
            if (rebuilding) return;
            const map = buildThemeMap();
            const selected = map[themeCombo.get_selected()];
            if (selected) settings.set_string('color-theme', selected);
        });
        connectSetting('changed::color-theme', () => {
            const map = buildThemeMap();
            const idx = map.indexOf(settings.get_string('color-theme'));
            if (idx >= 0 && themeCombo.get_selected() !== idx)
                themeCombo.set_selected(idx);
        });
        // Rebuild when custom themes change so new ones appear immediately
        connectSetting('changed::custom-themes', () => rebuildThemeCombo());

        themeRow.add_suffix(themeCombo);
        appearGroup.add(themeRow);

        // Section headers
        const headersRow = new Adw.SwitchRow({
            title: 'Section headers',
            subtitle: 'Show provider labels and dividers between result groups',
        });
        settings.bind('show-section-headers', headersRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(headersRow);

        // Panel indicator
        const indicatorRow = new Adw.SwitchRow({
            title: 'Show panel icon',
            subtitle: 'Display Katip icon in the top bar for quick access',
        });
        settings.bind('show-panel-indicator', indicatorRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(indicatorRow);

        // Keybinding group
        const keybindGroup = new Adw.PreferencesGroup({
            title: 'Keyboard shortcut',
            description: 'Click the row to record a new shortcut. Press Escape or Backspace to cancel.',
        });
        generalPage.add(keybindGroup);

        const keybindRow = new Adw.ActionRow({
            title: 'Toggle launcher',
            activatable: true,
        });

        const keybindLabel = new Gtk.ShortcutLabel({
            accelerator: settings.get_strv('toggle-launcher')[0] ?? '<Control>space',
            disabled_text: 'Disabled',
            valign: Gtk.Align.CENTER,
        });

        const resetBtn = new Gtk.Button({
            icon_name: 'edit-clear-symbolic',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
            tooltip_text: 'Reset to default (Ctrl+Space)',
        });
        resetBtn.connect('clicked', () => {
            settings.set_strv('toggle-launcher', ['<Control>space']);
        });

        keybindRow.add_suffix(keybindLabel);
        keybindRow.add_suffix(resetBtn);
        keybindGroup.add(keybindRow);

        // Capture mode: clicking the row opens a modal dialog to record a new shortcut.
        // A dedicated dialog is used so the EventControllerKey is the sole recipient
        // of key events — avoiding the bubble-phase problem where child widgets consume
        // keys before the window controller sees them.
        keybindRow.connect('activated', () => {
            const { dialog, present } = createDialog(window, {
                heading: 'New keyboard shortcut',
                body: 'Press a combination with Ctrl, Alt or Super, or a function key.\nEscape or Backspace to cancel.',
                close_response: 'cancel',
            });
            dialog.add_response('cancel', 'Cancel');

            const modifierKeys = new Set([
                Gdk.KEY_Shift_L, Gdk.KEY_Shift_R,
                Gdk.KEY_Control_L, Gdk.KEY_Control_R,
                Gdk.KEY_Alt_L, Gdk.KEY_Alt_R,
                Gdk.KEY_Super_L, Gdk.KEY_Super_R,
                Gdk.KEY_Meta_L, Gdk.KEY_Meta_R,
                Gdk.KEY_Hyper_L, Gdk.KEY_Hyper_R,
                Gdk.KEY_ISO_Level3_Shift,
            ]);

            const keyController = new Gtk.EventControllerKey();
            // CAPTURE phase: receive events before any child widget consumes them
            keyController.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
            dialog.add_controller(keyController);

            keyController.connect('key-pressed', (_ctrl, keyval, _keycode, state) => {
                if (keyval === Gdk.KEY_Escape || keyval === Gdk.KEY_BackSpace) {
                    dialog.close();
                    return true;
                }
                if (modifierKeys.has(keyval)) return true;

                const mask = state & Gtk.accelerator_get_default_mod_mask();
                // A bare or shifted key would stop working everywhere else.
                const isFunctionKey = keyval >= Gdk.KEY_F1 && keyval <= Gdk.KEY_F35;
                if (!(mask & ~Gdk.ModifierType.SHIFT_MASK) && !isFunctionKey) return true;

                const accel = Gtk.accelerator_name(keyval, mask);
                if (!accel || accel === '') return true;

                settings.set_strv('toggle-launcher', [accel]);
                dialog.close();
                return true;
            });

            present();
        });

        connectSetting('changed::toggle-launcher', () => {
            keybindLabel.set_accelerator(settings.get_strv('toggle-launcher')[0] ?? '');
        });

        // ── Text prefix group ────────────────────────────────────────────
        const prefixGroup = new Adw.PreferencesGroup({
            title: 'Text prefix filter',
            description: 'Type a keyword followed by a space to filter results inline, without clicking a chip.',
        });
        generalPage.add(prefixGroup);

        const prefixCharRow = new Adw.EntryRow({
            title: 'Prefix character',
            show_apply_button: true,
        });
        prefixCharRow.set_tooltip_text(
            'Character that starts a prefixed filter. Default: /\n' +
            'Example with /: type "/file budget" to search files only.\n' +
            'Set to empty to use bare keywords only (e.g. "file budget").'
        );
        // Adw.EntryRow does not support settings.bind() for its text property —
        // wire it manually via get_text/set_text.
        prefixCharRow.set_text(settings.get_string('text-prefix-char') ?? '/');
        prefixCharRow.connect('apply', () => {
            settings.set_string('text-prefix-char', prefixCharRow.get_text());
        });
        connectSetting('changed::text-prefix-char', () => {
            const val = settings.get_string('text-prefix-char') ?? '/';
            if (prefixCharRow.get_text() !== val)
                prefixCharRow.set_text(val);
        });
        prefixGroup.add(prefixCharRow);

        // Reference table of available keywords
        const kwGroup = new Adw.PreferencesGroup({ title: 'Available keywords' });
        generalPage.add(kwGroup);

        const keywords = [
            { kw: 'file, files',          desc: 'File search' },
            { kw: 'recent',               desc: 'Recently used files' },
            { kw: 'window, windows, win', desc: 'Open windows' },
            { kw: 'app, apps',            desc: 'Applications' },
            { kw: 'calc, calculator',     desc: 'Calculator' },
            { kw: 'web, search',          desc: 'Web search (use /web or /search)' },
            { kw: 'sn, snippet',          desc: 'Text snippets' },
            { kw: 'shell',                desc: 'Shell command' },
            { kw: 'settings',             desc: 'GNOME Settings panels' },
            { kw: 'timer',                desc: 'Countdown timers' },
            { kw: 'clip, clipboard',      desc: 'Clipboard history (only when enabled)' },
            { kw: 'proc',                 desc: 'Running processes (only when enabled)' },
        ];
        for (const { kw, desc } of keywords) {
            kwGroup.add(new Adw.ActionRow({ title: kw, subtitle: desc }));
        }

        // ── Page: Providers ───────────────────────────────────────────────
        const providersPage = new Adw.PreferencesPage({
            title: 'Providers',
            icon_name: 'system-search-symbolic',
        });
        window.add(providersPage);

        const provGroup = new Adw.PreferencesGroup({
            title: 'Enabled providers',
            description: 'Toggle which result types appear in search',
        });
        providersPage.add(provGroup);

        const provToggles = [
            { key: 'enable-windows',    label: 'Open windows',      subtitle: 'Currently open application windows' },
            { key: 'enable-power',      label: 'Power actions',     subtitle: 'Lock, suspend, log out, restart, shut down · destructive actions ask to confirm' },
            { key: 'enable-clipboard',  label: 'Clipboard history', subtitle: 'Recent clipboard entries · stored unencrypted in your home dir · private mode masks the display only · off by default' },
            { key: 'enable-apps',       label: 'Applications',      subtitle: 'Installed desktop applications' },
            { key: 'enable-files',      label: 'Files',             subtitle: 'Files found via the GNOME file index' },
            { key: 'enable-recent-files', label: 'Recent files',    subtitle: 'Files you opened recently · keyword: recent' },
            // Adw row subtitles are parsed as Pango markup, so the angle
            // brackets must be escaped — unescaped, the whole subtitle failed
            // to render and GTK logged a markup parse error.
            { key: 'enable-process',    label: 'Process search',    subtitle: 'Running processes · trigger: proc &lt;name&gt; · off by default' },
            { key: 'enable-calculator', label: 'Calculator',        subtitle: 'Math expressions and unit conversions (e.g. 100km to miles)' },
            { key: 'enable-web',        label: 'Web search',        subtitle: 'Search the web via your configured engine' },
        ];
        // Shortcuts, Snippets, Shell, Settings and Timer only respond to a keyword and have no toggle

        // ── Display order ─────────────────────────────────────────────────────
        const orderGroup = new Adw.PreferencesGroup({
            title: 'Display order',
            description: 'Use the arrows to choose which category appears first.',
        });
        providersPage.add(orderGroup);

        // All user-visible provider IDs in their default order
        const ORDER_DEFAULTS = [
            { id: 'windows',    label: 'Open windows' },
            { id: 'clipboard',  label: 'Clipboard' },
            { id: 'apps',       label: 'Applications' },
            { id: 'power',      label: 'Power actions' },
            { id: 'recent',     label: 'Recent files' },
            { id: 'files',      label: 'Files' },
            { id: 'process',    label: 'Processes' },
            { id: 'calculator', label: 'Calculator' },
            { id: 'web',        label: 'Web search' },
        ];

        const loadOrder = () => {
            try {
                const parsed = JSON.parse(settings.get_string('provider-order'));
                if (Array.isArray(parsed) && parsed.length > 0) {
                    // Merge: put saved order first, then append any defaults not yet in list
                    const saved = parsed.filter(id => ORDER_DEFAULTS.some(d => d.id === id));
                    const rest  = ORDER_DEFAULTS.filter(d => !saved.includes(d.id)).map(d => d.id);
                    return [...saved, ...rest];
                }
            } catch (_e) {}
            return ORDER_DEFAULTS.map(d => d.id);
        };

        const KNOWN_IDS = new Set(ORDER_DEFAULTS.map(d => d.id));
        const saveOrder = order => {
            // Only save known provider IDs to prevent garbage in settings
            const clean = order.filter(id => KNOWN_IDS.has(id));
            settings.set_string('provider-order', JSON.stringify(clean));
        };

        const orderListBox = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
            margin_start: 12,
            margin_end: 12,
        });
        orderGroup.add(orderListBox);

        const renderOrderList = () => {
            clearListBox(orderListBox);
            const order = loadOrder();
            order.forEach((id, idx) => {
                const def   = ORDER_DEFAULTS.find(d => d.id === id);
                if (!def) return;
                const row   = new Adw.ActionRow({ title: def.label });

                const upBtn = new Gtk.Button({
                    icon_name: 'go-up-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    sensitive: idx > 0,
                    tooltip_text: 'Move up',
                });
                upBtn.connect('clicked', () => {
                    const o = loadOrder();
                    [o[idx - 1], o[idx]] = [o[idx], o[idx - 1]];
                    saveOrder(o);
                });

                const downBtn = new Gtk.Button({
                    icon_name: 'go-down-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    sensitive: idx < order.length - 1,
                    tooltip_text: 'Move down',
                });
                downBtn.connect('clicked', () => {
                    const o = loadOrder();
                    [o[idx], o[idx + 1]] = [o[idx + 1], o[idx]];
                    saveOrder(o);
                });

                row.add_suffix(upBtn);
                row.add_suffix(downBtn);
                orderListBox.append(row);
            });

            const resetRow = new Adw.ActionRow({ title: 'Reset to default order' });
            const resetBtn = new Gtk.Button({
                label: 'Reset',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
            });
            resetBtn.connect('clicked', () => saveOrder([]));
            resetRow.add_suffix(resetBtn);
            orderListBox.append(resetRow);
        };

        renderOrderList();
        connectSetting('changed::provider-order', () => renderOrderList());

        // ── Recent first toggle ───────────────────────────────────────────────
        const recentRow = new Adw.SwitchRow({
            title: 'Show most recently used first',
            subtitle: 'When the launcher opens with no search text, sort by your recent activity instead of category order',
        });
        settings.bind('results-recent-first', recentRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        orderGroup.add(recentRow);

        for (const { key, label, subtitle } of provToggles) {
            const row = new Adw.SwitchRow({ title: label, subtitle });
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            provGroup.add(row);

            // Extra setting for clipboard history size
            if (key === 'enable-clipboard') {
                const histSizeRow = new Adw.SpinRow({
                    title: 'History size',
                    subtitle: 'Maximum number of clipboard entries to remember',
                    adjustment: new Gtk.Adjustment({
                        lower: 10, upper: 500, step_increment: 10, value: 50,
                    }),
                });
                settings.bind('clipboard-max-history', histSizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);
                provGroup.add(histSizeRow);
            }

            // Extra setting for application desktop actions
            if (key === 'enable-apps') {
                const appActionsRow = new Adw.SwitchRow({
                    title: 'Application actions',
                    subtitle: 'Show desktop actions like "New Window" or "New Private Window"',
                });
                settings.bind('enable-app-actions', appActionsRow, 'active', Gio.SettingsBindFlags.DEFAULT);
                provGroup.add(appActionsRow);
            }
        }

        // ── Page: Files ───────────────────────────────────────────────────
        const filesPage = new Adw.PreferencesPage({
            title: 'Files',
            icon_name: 'folder-symbolic',
        });
        window.add(filesPage);

        // Editable paths list — fully self-contained, builds its own groups
        this._buildPathsEditor(filesPage, settings, connectSetting);

        // Scan settings for non-Tracker paths
        const scanGroup = new Adw.PreferencesGroup({
            title: 'Network / external path scan',
            description: 'Applied when searching paths outside your home folder (e.g. SMB mounts). Tracker is not used for these paths.',
        });
        filesPage.add(scanGroup);

        const scanDepthRow = new Adw.SpinRow({
            title: 'Max scan depth',
            subtitle: 'Directory levels to recurse into',
            adjustment: new Gtk.Adjustment({ lower: 1, upper: 10, step_increment: 1, value: 4 }),
        });
        settings.bind('scan-max-depth', scanDepthRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        scanGroup.add(scanDepthRow);

        const scanResultsRow = new Adw.SpinRow({
            title: 'Max results per path',
            subtitle: 'File matches returned per external path',
            adjustment: new Gtk.Adjustment({ lower: 10, upper: 200, step_increment: 10, value: 50 }),
        });
        settings.bind('scan-max-results', scanResultsRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        scanGroup.add(scanResultsRow);

        // ── Page: Web ─────────────────────────────────────────────────────
        const webPage = new Adw.PreferencesPage({
            title: 'Web',
            icon_name: 'web-browser-symbolic',
        });
        window.add(webPage);

        const webGroup = new Adw.PreferencesGroup({ title: 'Search engine' });
        webPage.add(webGroup);

        const engineLabelRow = new Adw.EntryRow({ title: 'Engine name', show_apply_button: true });
        engineLabelRow.set_text(settings.get_string('web-search-label') ?? '');
        engineLabelRow.connect('apply', () => settings.set_string('web-search-label', engineLabelRow.get_text()));
        connectSetting('changed::web-search-label', () => {
            const v = settings.get_string('web-search-label') ?? '';
            if (engineLabelRow.get_text() !== v) engineLabelRow.set_text(v);
        });
        webGroup.add(engineLabelRow);

        const engineUrlRow = new Adw.EntryRow({
            title: 'Search URL',
            show_apply_button: true,
        });
        engineUrlRow.set_tooltip_text('Use {query} as the placeholder for the search term');
        engineUrlRow.set_text(settings.get_string('web-search-engine') ?? '');
        engineUrlRow.connect('apply', () => {
            // Must be http(s) — the provider silently refuses anything else at
            // launch time, so reject it here with visible feedback instead.
            const url = engineUrlRow.get_text().trim();
            if (!/^https?:\/\//i.test(url)) {
                engineUrlRow.add_css_class('error');
                engineUrlRow.set_tooltip_text('URL must start with https:// or http://');
                return;
            }
            if (!url.includes('{query}')) {
                engineUrlRow.add_css_class('error');
                engineUrlRow.set_tooltip_text('The URL needs {query} where the search term goes');
                return;
            }
            engineUrlRow.remove_css_class('error');
            engineUrlRow.set_tooltip_text('Use {query} as the placeholder for the search term');
            settings.set_string('web-search-engine', url);
        });
        connectSetting('changed::web-search-engine', () => {
            const v = settings.get_string('web-search-engine') ?? '';
            if (engineUrlRow.get_text() !== v) engineUrlRow.set_text(v);
        });
        webGroup.add(engineUrlRow);

        const presetsGroup = new Adw.PreferencesGroup({ title: 'Quick presets' });
        webPage.add(presetsGroup);

        const presets = [
            { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
            { name: 'Google',     url: 'https://www.google.com/search?q={query}' },
            { name: 'Brave',      url: 'https://search.brave.com/search?q={query}' },
            { name: 'Startpage',  url: 'https://www.startpage.com/search?q={query}' },
        ];

        for (const preset of presets) {
            const row = new Adw.ActionRow({
                title: preset.name,
                subtitle: preset.url,
                activatable: true,
            });
            row.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
            row.connect('activated', () => {
                settings.set_string('web-search-engine', preset.url);
                settings.set_string('web-search-label', preset.name);
            });
            presetsGroup.add(row);
        }

        // ── Page: Terminal ────────────────────────────────────────────────
        const termPage = new Adw.PreferencesPage({
            title: 'Terminal',
            icon_name: 'utilities-terminal-symbolic',
        });
        window.add(termPage);

        const termGroup = new Adw.PreferencesGroup({
            title: 'Terminal emulator',
            description: 'Used when running commands via the "shell " prefix in the launcher.',
        });
        termPage.add(termGroup);

        const usageGroup = new Adw.PreferencesGroup({ title: 'How to run commands' });
        termPage.add(usageGroup);
        usageGroup.add(new Adw.ActionRow({
            title: 'Type "shell " followed by a command',
            subtitle: 'e.g.  shell htop  or  shell ls -la ~/Documents',
        }));
        usageGroup.add(new Adw.ActionRow({
            title: 'Enter',
            subtitle: 'Graphical apps start directly, everything else opens in the terminal',
        }));
        usageGroup.add(new Adw.ActionRow({
            title: 'Ctrl+Enter',
            subtitle: 'Run in the terminal and keep it open afterwards',
        }));

        const termRow = new Adw.EntryRow({
            title: 'Terminal binary',
            show_apply_button: true,
        });
        termRow.set_tooltip_text('Name or full path of the terminal app, e.g. ptyxis, kgx, gnome-terminal, alacritty');
        termRow.set_text(settings.get_string('terminal-app') ?? 'ptyxis');
        termRow.connect('apply', () => settings.set_string('terminal-app', termRow.get_text().trim() || 'ptyxis'));
        connectSetting('changed::terminal-app', () => {
            const v = settings.get_string('terminal-app') ?? 'ptyxis';
            if (termRow.get_text() !== v) termRow.set_text(v);
        });
        termGroup.add(termRow);

        // ── Page: Shortcuts ───────────────────────────────────────────────
        const shortcutsPage = new Adw.PreferencesPage({
            title: 'Shortcuts',
            icon_name: 'media-flash-symbolic',
        });
        window.add(shortcutsPage);

        this._buildShortcutsEditor(shortcutsPage, settings, connectSetting);

        // ── Page: Snippets ────────────────────────────────────────────────
        const snippetsPage = new Adw.PreferencesPage({
            title: 'Snippets',
            icon_name: 'edit-copy-symbolic',
        });
        window.add(snippetsPage);
        this._buildSnippetsEditor(snippetsPage, settings, connectSetting);

        // ── Page: Custom Themes ───────────────────────────────────────────
        const themesPage = new Adw.PreferencesPage({
            title: 'Custom Themes',
            icon_name: 'preferences-desktop-theme-symbolic',
        });
        window.add(themesPage);
        this._buildCustomThemesEditor(themesPage, settings, connectSetting);

        // ── Page: Handwriting ─────────────────────────────────────────────
        const hwPage = new Adw.PreferencesPage({
            title: 'Handwriting',
            icon_name: 'input-tablet-symbolic',
        });
        window.add(hwPage);

        const hwGeneralGroup = new Adw.PreferencesGroup({
            title: 'General',
            description: 'Transparent writing overlay over the search field when a stylus is detected. Disabled by default.',
        });
        hwPage.add(hwGeneralGroup);

        const hwEnabledRow = new Adw.SwitchRow({
            title: 'Enable handwriting input',
            subtitle: 'Show writing overlay when a stylus pen is detected',
        });
        settings.bind('handwriting-enabled', hwEnabledRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        hwGeneralGroup.add(hwEnabledRow);

        const hwAppendRow = new Adw.SwitchRow({
            title: 'Append recognised text',
            subtitle: 'Add after existing search content instead of replacing it',
        });
        settings.bind('handwriting-append', hwAppendRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        hwGeneralGroup.add(hwAppendRow);

        const hwLangGroup = new Adw.PreferencesGroup({ title: 'Language' });
        hwPage.add(hwLangGroup);

        const hwLangRow = new Adw.ActionRow({
            title: 'Recognition language',
            subtitle: 'Language sent to the recognition backend',
        });
        const hwLangCombo = new Gtk.DropDown({
            valign: Gtk.Align.CENTER,
            model: Gtk.StringList.new([
                'Auto (system language)', 'English', 'German',
                'French', 'Spanish', 'Italian', 'Dutch',
            ]),
        });
        const HW_LANG_MAP = ['auto', 'en', 'de', 'fr', 'es', 'it', 'nl'];
        hwLangCombo.set_selected(Math.max(0, HW_LANG_MAP.indexOf(
            settings.get_string('handwriting-language') ?? 'auto')));
        hwLangCombo.connect('notify::selected', () =>
            settings.set_string('handwriting-language', HW_LANG_MAP[hwLangCombo.get_selected()] ?? 'auto'));
        connectSetting('changed::handwriting-language', () => {
            const idx = HW_LANG_MAP.indexOf(settings.get_string('handwriting-language') ?? 'auto');
            if (idx >= 0 && hwLangCombo.get_selected() !== idx) hwLangCombo.set_selected(idx);
        });
        hwLangRow.add_suffix(hwLangCombo);
        hwLangGroup.add(hwLangRow);

        const hwBackendGroup = new Adw.PreferencesGroup({ title: 'Recognition backend' });
        hwPage.add(hwBackendGroup);

        const HW_BACKENDS      = ['tesseract', 'google', 'myscript'];
        const HW_BACKEND_NAMES = [
            'Tesseract (offline)',
            'Google Input Tools (online)',
            'MyScript iink (online)',
        ];
        const hwBackendRow = new Adw.ActionRow({
            title: 'Backend',
            subtitle: 'Tesseract runs locally. Google and MyScript send data to external servers.',
        });
        const hwBackendCombo = new Gtk.DropDown({
            valign: Gtk.Align.CENTER,
            model: Gtk.StringList.new(HW_BACKEND_NAMES),
        });
        hwBackendCombo.set_selected(Math.max(0, HW_BACKENDS.indexOf(
            settings.get_string('handwriting-backend') ?? 'tesseract')));
        hwBackendCombo.connect('notify::selected', () =>
            settings.set_string('handwriting-backend', HW_BACKENDS[hwBackendCombo.get_selected()] ?? 'tesseract'));
        connectSetting('changed::handwriting-backend', () => {
            const idx = HW_BACKENDS.indexOf(settings.get_string('handwriting-backend') ?? 'tesseract');
            if (idx >= 0 && hwBackendCombo.get_selected() !== idx) hwBackendCombo.set_selected(idx);
        });
        hwBackendRow.add_suffix(hwBackendCombo);
        hwBackendGroup.add(hwBackendRow);

        const hwTesseractGroup = new Adw.PreferencesGroup({
            title: 'Tesseract',
            description: 'Fully offline — no data leaves your device. Requires: sudo dnf install tesseract. Note: optimised for printed text, accuracy ~60–70% for handwriting.',
        });
        hwPage.add(hwTesseractGroup);

        const hwGoogleGroup = new Adw.PreferencesGroup({
            title: 'Google Input Tools',
            description: '⚠ Unofficial endpoint. No API key required. Stroke data sent to Google servers without an official agreement or privacy guarantee.',
        });
        hwPage.add(hwGoogleGroup);

        const hwMyScriptGroup = new Adw.PreferencesGroup({
            title: 'MyScript iink',
            description: 'High-accuracy online recognition. Free tier: 2000 recognitions/month. GDPR-compliant. Get API keys at: developer.myscript.com',
        });
        hwPage.add(hwMyScriptGroup);

        // PasswordEntryRow, not EntryRow: these are API credentials and should
        // not sit on screen in clear text while the prefs window is open.
        const hwAppKeyRow = new Adw.PasswordEntryRow({ title: 'Application key', show_apply_button: true });
        hwAppKeyRow.set_text(settings.get_string('handwriting-myscript-app-key') ?? '');
        hwAppKeyRow.connect('apply', () =>
            settings.set_string('handwriting-myscript-app-key', hwAppKeyRow.get_text().trim()));
        connectSetting('changed::handwriting-myscript-app-key', () => {
            const v = settings.get_string('handwriting-myscript-app-key') ?? '';
            if (hwAppKeyRow.get_text() !== v) hwAppKeyRow.set_text(v);
        });
        hwMyScriptGroup.add(hwAppKeyRow);

        const hwHmacKeyRow = new Adw.PasswordEntryRow({ title: 'HMAC key', show_apply_button: true });
        hwHmacKeyRow.set_text(settings.get_string('handwriting-myscript-hmac-key') ?? '');
        hwHmacKeyRow.connect('apply', () =>
            settings.set_string('handwriting-myscript-hmac-key', hwHmacKeyRow.get_text().trim()));
        connectSetting('changed::handwriting-myscript-hmac-key', () => {
            const v = settings.get_string('handwriting-myscript-hmac-key') ?? '';
            if (hwHmacKeyRow.get_text() !== v) hwHmacKeyRow.set_text(v);
        });
        hwMyScriptGroup.add(hwHmacKeyRow);

        // ── Page: About ───────────────────────────────────────────────────
        this._buildAboutPage(window);
    }

    // ── About page ────────────────────────────────────────────────────────

    _buildAboutPage(window) {
        const aboutPage = new Adw.PreferencesPage({
            title: 'About',
            icon_name: 'help-about-symbolic',
        });
        window.add(aboutPage);

        // Everything here is read from metadata.json at runtime rather than
        // hardcoded, so the version shown can never drift from the version
        // actually installed and running.
        const meta    = this.metadata ?? {};
        const name    = meta.name ?? 'Katip Launcher';
        const version = String(meta.version ?? '—');
        const uuid    = meta.uuid ?? 'katip-launcher@local';

        // ── Header: icon, name, version pill, description ──────────────────
        const headerGroup = new Adw.PreferencesGroup();
        aboutPage.add(headerGroup);

        const headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            halign: Gtk.Align.CENTER,
            margin_top: 24,
            margin_bottom: 12,
        });

        const iconPath = this.path
            ? GLib.build_filenamev([this.path, 'icons', 'katip-launcher.svg'])
            : null;
        let logo;
        if (iconPath && GLib.file_test(iconPath, GLib.FileTest.EXISTS)) {
            // A GIcon (rather than new_from_file) so pixel_size is honoured and
            // the SVG is rendered at the requested size instead of upscaled.
            logo = new Gtk.Image({
                gicon: Gio.FileIcon.new(Gio.File.new_for_path(iconPath)),
                pixel_size: 96,
            });
        } else {
            logo = new Gtk.Image({ icon_name: 'system-search-symbolic', pixel_size: 96 });
        }
        headerBox.append(logo);

        headerBox.append(new Gtk.Label({
            label: name,
            css_classes: ['title-1'],
            margin_top: 6,
        }));

        const versionLabel = new Gtk.Label({
            label: `Version ${version}`,
            css_classes: ['caption', 'dim-label'],
        });
        headerBox.append(versionLabel);

        headerBox.append(new Gtk.Label({
            label: meta.description ??
                'A KRunner/Ulauncher-style application launcher for GNOME Shell',
            wrap: true,
            justify: Gtk.Justification.CENTER,
            max_width_chars: 44,
            margin_top: 6,
            css_classes: ['dim-label'],
        }));

        headerGroup.add(headerBox);

        // ── Details ────────────────────────────────────────────────────────
        const detailsGroup = new Adw.PreferencesGroup({ title: 'Details' });
        aboutPage.add(detailsGroup);

        // Render the supported shell versions as a range when they are
        // contiguous, which is the normal case, and as a plain list otherwise.
        const shellVersions = Array.isArray(meta['shell-version'])
            ? meta['shell-version'] : [];
        const shellSupport = (() => {
            if (!shellVersions.length) return 'unknown';
            if (shellVersions.length === 1) return shellVersions[0];
            const nums = shellVersions.map(v => parseInt(v, 10));
            const contiguous = nums.every((n, i) =>
                Number.isInteger(n) && (i === 0 || n === nums[i - 1] + 1));
            return contiguous
                ? `${shellVersions[0]} – ${shellVersions[shellVersions.length - 1]}`
                : shellVersions.join(', ');
        })();

        const gtkVersion = `${Gtk.get_major_version()}.${Gtk.get_minor_version()}.${Gtk.get_micro_version()}`;
        const advVersion = `${Adw.get_major_version()}.${Adw.get_minor_version()}.${Adw.get_micro_version()}`;
        const installPath = this.path ?? 'unknown';

        const detailRows = [
            ['Version',              version],
            ['Extension UUID',       uuid],
            ['Supported GNOME Shell', shellSupport],
            ['GTK / libadwaita',     `${gtkVersion} / ${advVersion}`],
            ['Install location',     installPath],
        ];

        for (const [title, subtitle] of detailRows) {
            const row = new Adw.ActionRow({ title, subtitle: plain(subtitle) });
            // Long values (the install path especially) need to be selectable
            // so they can be copied into a bug report.
            row.set_subtitle_selectable(true);
            detailsGroup.add(row);
        }

        // One-click copy of everything a bug report needs.
        const COPY_ROW_SUBTITLE = 'Copies the details above to the clipboard';
        const copyRow = new Adw.ActionRow({
            title: 'Copy version info',
            subtitle: COPY_ROW_SUBTITLE,
            activatable: true,
        });
        const copyIcon = new Gtk.Image({ icon_name: 'edit-copy-symbolic' });
        copyRow.add_suffix(copyIcon);
        copyRow.connect('activated', () => {
            const info = [
                `${name} ${version}`,
                `UUID: ${uuid}`,
                `Supported GNOME Shell: ${shellSupport}`,
                `GTK / libadwaita: ${gtkVersion} / ${advVersion}`,
                `Install location: ${installPath}`,
            ].join('\n');
            try {
                const clipboard = Gdk.Display.get_default()?.get_clipboard();
                if (!clipboard) throw new Error('clipboard unavailable');
                clipboard.set(info);
                copyRow.set_subtitle('Copied to clipboard');

                // Reset the confirmation after a moment. Any pending reset is
                // dropped first so repeated clicks cannot stack timers, and the
                // callback bails if the window has since closed.
                if (this._copyResetId) {
                    GLib.source_remove(this._copyResetId);
                    this._copyResetId = null;
                }
                this._copyResetId = GLib.timeout_add_seconds(
                    GLib.PRIORITY_DEFAULT, 3, () => {
                        this._copyResetId = null;
                        if (copyRow.get_root())
                            copyRow.set_subtitle(COPY_ROW_SUBTITLE);
                        return GLib.SOURCE_REMOVE;
                    });
            } catch (e) {
                copyRow.set_subtitle(`Copy failed: ${e.message}`);
            }
        });
        detailsGroup.add(copyRow);

        // ── Links ──────────────────────────────────────────────────────────
        const linksGroup = new Adw.PreferencesGroup({ title: 'Links' });
        aboutPage.add(linksGroup);

        const HOME = meta.url ?? 'https://github.com/greybent/katip-launcher';
        const links = [
            ['Source code',     HOME,                              'Browse the repository on GitHub'],
            ['Report an issue', `${HOME}/issues`,                  'Bugs and feature requests'],
            ['Changelog',       `${HOME}/blob/main/CHANGELOG.md`,  'What changed in each version'],
            ['Blog post',       'https://random-it-blog.de/fedora/katip-launcher-a-krunner-like-launcher-for-gnome-3-v40-vibe-coding-claude-ai/', 'Background and screenshots'],
        ];

        for (const [title, uri, subtitle] of links) {
            const row = new Adw.ActionRow({ title, subtitle, activatable: true });
            // go-next-symbolic rather than an external-link glyph: it is in the
            // base Adwaita icon theme on every supported release, and it is what
            // the quick-preset rows on the Web page already use.
            row.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
            row.connect('activated', () => {
                // Same launch path the providers use, so link handling behaves
                // identically in prefs and in the launcher itself.
                try { Gio.AppInfo.launch_default_for_uri(uri, null); }
                catch (e) { console.warn('[Katip] About: cannot open', uri, e.message); }
            });
            linksGroup.add(row);
        }

        // ── Legal ──────────────────────────────────────────────────────────
        const legalGroup = new Adw.PreferencesGroup({ title: 'Legal' });
        aboutPage.add(legalGroup);

        legalGroup.add(new Adw.ActionRow({
            title: 'Copyright',
            subtitle: '© 2025 Grey',
        }));

        legalGroup.add(new Adw.ActionRow({
            title: 'Credits',
            subtitle: 'Developed with Claude (Anthropic)',
        }));

        const licenseRow = new Adw.ExpanderRow({
            title: 'License',
            subtitle: 'MIT License',
        });
        const licenseText = new Gtk.Label({
            label: this._readLicense(),
            wrap: true,
            xalign: 0,
            selectable: true,
            margin_top: 12,
            margin_bottom: 12,
            margin_start: 12,
            margin_end: 12,
            css_classes: ['caption', 'dim-label'],
        });
        // A plain ListBoxRow, not an ActionRow — setting a child on an ActionRow
        // would replace the internal layout it builds for title/subtitle.
        const licenseRowChild = new Gtk.ListBoxRow({
            activatable: false,
            selectable:  false,
            child:       licenseText,
        });
        licenseRow.add_row(licenseRowChild);
        legalGroup.add(licenseRow);
    }

    // Read the shipped LICENSE file so the displayed text cannot drift from the
    // one actually distributed. Falls back to the standard MIT summary line.
    _readLicense() {
        try {
            if (this.path) {
                const [ok, bytes] = GLib.file_get_contents(
                    GLib.build_filenamev([this.path, 'LICENSE']));
                if (ok && bytes?.length)
                    return new TextDecoder().decode(bytes).trim();
            }
        } catch (_e) {}
        return 'Released under the MIT License. See the LICENSE file in the ' +
               'extension directory for the full text.';
    }

    // ── Paths editor ──────────────────────────────────────────────────────

    _buildPathsEditor(page, settings, connectSetting) {
        // Header group — title and description only, no rows
        const headerGroup = new Adw.PreferencesGroup({
            title: 'Search paths',
            description: 'Folders to include in file search, e.g. ~ or ~/Documents. Folders in your home use the file index; others are searched directly.',
        });
        page.add(headerGroup);

        // Use a plain Gtk.ListBox for the path list — it supports proper remove()
        // unlike Adw.PreferencesGroup. Styled with 'boxed-list' to match Adw aesthetics.
        const listBox = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
            margin_start: 12,
            margin_end: 12,
            margin_bottom: 6,
        });
        headerGroup.add(listBox);

        const renderPaths = () => {
            clearListBox(listBox);

            const current = settings.get_strv('file-search-paths');
            for (let i = 0; i < current.length; i++) {
                const path = current[i];
                const idx  = i; // capture loop index for the closure
                const row = new Adw.ActionRow({ title: plain(path) });

                const removeBtn = new Gtk.Button({
                    icon_name: 'list-remove-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['destructive-action', 'flat'],
                    tooltip_text: 'Remove path',
                });
                removeBtn.connect('clicked', () => {
                    // Remove by index so duplicate paths each get their own remove button
                    const live = settings.get_strv('file-search-paths');
                    settings.set_strv('file-search-paths',
                        live.filter((_, j) => j !== idx));
                });
                row.add_suffix(removeBtn);
                listBox.append(row);
            }
        };

        renderPaths();

        // Single source of truth — re-render on any settings change
        connectSetting('changed::file-search-paths', () => renderPaths());

        // Add-path entry in its own group below the list
        const addGroup = new Adw.PreferencesGroup();
        page.add(addGroup);

        const addRow = new Adw.EntryRow({
            title: 'Add search path',
            show_apply_button: true,
        });
        addRow.set_tooltip_text('Use ~ for your home folder, or enter an absolute path');
        addRow.connect('apply', () => {
            const val = addRow.get_text().trim();
            if (!/^(~$|~\/|\/)/.test(val)) {
                addRow.add_css_class('error');
                return;
            }
            addRow.remove_css_class('error');
            const current = settings.get_strv('file-search-paths');
            if (!current.includes(val))
                settings.set_strv('file-search-paths', [...current, val]);
            addRow.set_text('');
        });
        addGroup.add(addRow);
    }
    // ── Shortcuts editor ──────────────────────────────────────────────────

    _buildShortcutsEditor(page, settings, connectSetting) {
        const headerGroup = new Adw.PreferencesGroup({
            title: 'Custom shortcuts',
            description: 'Standalone: type trigger alone (e.g. "gg"). Search: type trigger + space + term (e.g. "aa mugs").',
        });
        page.add(headerGroup);

        const listBox = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
            margin_start: 12,
            margin_end: 12,
            margin_bottom: 6,
        });
        headerGroup.add(listBox);

        const loadShortcuts = () => loadJsonArray(settings, 'shortcuts');
        const saveShortcuts = (arr) =>
            settings.set_string('shortcuts', JSON.stringify(arr));

        // ── Form state ────────────────────────────────────────────────────
        // editIndex = -1 means "add new", >= 0 means editing that index
        let editIndex = -1;

        const formGroup = new Adw.PreferencesGroup({ title: 'Add shortcut' });
        page.add(formGroup);

        const triggerRow = new Adw.EntryRow({ title: 'Trigger' });
        triggerRow.set_tooltip_text('e.g. gg  aa  gh');
        formGroup.add(triggerRow);

        const labelRow = new Adw.EntryRow({ title: 'Label' });
        labelRow.set_tooltip_text('Display name, e.g. Google, Amazon');
        formGroup.add(labelRow);

        const typeRow = new Adw.ActionRow({
            title: 'Type',
            subtitle: 'Open: trigger alone. Search: trigger + space + term.',
        });
        const typeSwitch = new Gtk.Switch({ valign: Gtk.Align.CENTER });
        typeRow.add_suffix(new Gtk.Label({
            label: 'Search',
            valign: Gtk.Align.CENTER,
            css_classes: ['dim-label'],
            margin_end: 6,
        }));
        typeRow.add_suffix(typeSwitch);
        formGroup.add(typeRow);

        const urlRow = new Adw.EntryRow({
            title: 'URL',
            show_apply_button: true,
        });
        urlRow.set_tooltip_text('Search type: use {query} as placeholder, e.g. https://google.de/search?q={query}');
        formGroup.add(urlRow);

        // Action buttons row
        const btnGroup = new Adw.PreferencesGroup();
        page.add(btnGroup);

        const btnBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            margin_top: 4,
            margin_bottom: 4,
            halign: Gtk.Align.END,
        });

        const cancelBtn = new Gtk.Button({
            label: 'Cancel',
            visible: false,
            css_classes: ['flat'],
        });
        const saveBtn = new Gtk.Button({
            label: 'Add',
            css_classes: ['suggested-action'],
        });
        btnBox.append(cancelBtn);
        btnBox.append(saveBtn);

        const btnRow = new Adw.ActionRow();
        btnRow.add_suffix(btnBox);
        btnGroup.add(btnRow);

        // ── Form helpers ─────────────────────────────────────────────────

        const clearForm = () => {
            editIndex = -1;
            triggerRow.set_text('');
            labelRow.set_text('');
            urlRow.set_text('');
            typeSwitch.set_active(false);
            saveBtn.set_label('Add');
            cancelBtn.set_visible(false);
            formGroup.set_title('Add shortcut');
        };

        const populateForm = (sc, idx) => {
            editIndex = idx;
            triggerRow.set_text(sc.trigger ?? '');
            labelRow.set_text(sc.label ?? '');
            urlRow.set_text(sc.url ?? '');
            typeSwitch.set_active(sc.type === 'search');
            saveBtn.set_label('Update');
            cancelBtn.set_visible(true);
            formGroup.set_title(`Editing: ${plain(sc.trigger)}`);
        };

        const commitForm = () => {
            const trigger = triggerRow.get_text().trim().toLowerCase();
            const label   = labelRow.get_text().trim();
            const url     = urlRow.get_text().trim();
            const type    = typeSwitch.get_active() ? 'search' : 'open';
            if (!trigger || !url) return;

            // Validate URL — must be http(s) to prevent javascript:/file:// being stored
            if (!/^https?:\/\//i.test(url)) {
                urlRow.add_css_class('error');
                urlRow.set_tooltip_text('URL must start with https:// or http://');
                return;
            }
            if (type === 'search' && !url.includes('{query}')) {
                urlRow.add_css_class('error');
                urlRow.set_tooltip_text('A search URL needs {query} where the search term goes');
                return;
            }
            urlRow.remove_css_class('error');
            urlRow.set_tooltip_text('Search type: use {query} as placeholder, e.g. https://google.de/search?q={query}');

            // Disable button immediately to prevent double-submit on rapid clicks
            saveBtn.set_sensitive(false);

            const current = loadShortcuts();
            const entry   = { trigger, label: label || trigger, type, url };

            if (editIndex >= 0) {
                current[editIndex] = entry;
            } else {
                const existing = current.findIndex(s => s.trigger === trigger);
                if (existing >= 0) current[existing] = entry;
                else current.push(entry);
            }
            saveShortcuts(current);
            clearForm();
            saveBtn.set_sensitive(true);
        };

        saveBtn.connect('clicked', () => commitForm());
        cancelBtn.connect('clicked', () => clearForm());
        // Also allow Enter in the URL field to commit
        urlRow.connect('apply', () => commitForm());

        // ── List renderer ────────────────────────────────────────────────

        const renderList = () => {
            clearListBox(listBox);

            const shortcuts = loadShortcuts();
            if (shortcuts.length === 0) {
                listBox.append(new Adw.ActionRow({
                    title: 'No shortcuts yet',
                    subtitle: 'Add one using the form below',
                }));
                return;
            }

            for (let i = 0; i < shortcuts.length; i++) {
                const sc = shortcuts[i];
                const typeLabel = sc.type === 'search' ? 'search' : 'open';
                const row = new Adw.ActionRow({
                    title:    plain(`${sc.trigger}  —  ${sc.label ?? sc.trigger}`),
                    subtitle: plain(`[${typeLabel}]  ${sc.url ?? ''}`),
                    activatable: false,
                });

                // Edit button
                const editBtn = new Gtk.Button({
                    icon_name: 'document-edit-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    tooltip_text: 'Edit shortcut',
                });
                editBtn.connect('clicked', () => populateForm(sc, i));
                row.add_suffix(editBtn);

                // Remove button
                const removeBtn = new Gtk.Button({
                    icon_name: 'list-remove-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['destructive-action', 'flat'],
                    tooltip_text: 'Remove shortcut',
                });
                removeBtn.connect('clicked', () => {
                    if (editIndex === i) clearForm();
                    else if (editIndex > i) editIndex--;
                    const updated = loadShortcuts().filter((_, idx) => idx !== i);
                    saveShortcuts(updated);
                });
                row.add_suffix(removeBtn);

                listBox.append(row);
            }
        };

        renderList();
        connectSetting('changed::shortcuts', () => renderList());

        // ── Reset to defaults button ──────────────────────────────────────
        const resetGroup = new Adw.PreferencesGroup();
        page.add(resetGroup);

        const resetRow = new Adw.ActionRow({
            title: 'Reset to defaults',
            subtitle: `Restores the ${DEFAULT_SHORTCUTS.length} built-in shortcuts — your own will be removed`,
        });
        const resetBtn = new Gtk.Button({
            label: 'Reset',
            valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action'],
        });
        resetBtn.connect('clicked', () => {
            const { dialog, present } = createDialog(page.get_root(), {
                heading: 'Reset shortcuts?',
                body: 'This replaces all shortcuts with the built-in ones. It cannot be undone.',
            });
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('reset',  'Reset');
            dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.connect('response', (_d, response) => {
                if (response === 'reset') {
                    saveShortcuts(DEFAULT_SHORTCUTS);
                    clearForm();
                }
            });
            present();
        });
        resetRow.add_suffix(resetBtn);
        resetGroup.add(resetRow);
    }

    // ── Snippets editor ───────────────────────────────────────────────────

    _buildSnippetsEditor(page, settings, connectSetting) {
        const load = () => loadJsonArray(settings, 'snippets');
        const save = arr => settings.set_string('snippets', JSON.stringify(arr));
        let editIndex = -1;

        const listGroup = new Adw.PreferencesGroup({
            title: 'Text snippets',
            description: 'Type "sn " and part of the name in the launcher, then press Enter to copy the text. Stored unencrypted, so not for passwords.',
        });
        page.add(listGroup);
        const listBox = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
        });
        listGroup.add(listBox);

        const formGroup = new Adw.PreferencesGroup({ title: 'Add snippet' });
        page.add(formGroup);
        const nameRow = new Adw.EntryRow({ title: 'Name' });
        formGroup.add(nameRow);

        const textView = new Gtk.TextView({
            wrap_mode: Gtk.WrapMode.WORD_CHAR,
            accepts_tab: false,
            top_margin: 12, bottom_margin: 12, left_margin: 12, right_margin: 12,
        });
        const textFrame = new Gtk.ScrolledWindow({
            child: textView,
            min_content_height: 140,
            margin_top: 12,
            css_classes: ['card'],
        });
        formGroup.add(textFrame);

        const cancelBtn = new Gtk.Button({ label: 'Cancel', visible: false, css_classes: ['flat'] });
        const saveBtn   = new Gtk.Button({ label: 'Add', css_classes: ['suggested-action'] });
        const btnBox = new Gtk.Box({ spacing: 8, margin_top: 12, halign: Gtk.Align.END });
        btnBox.append(cancelBtn);
        btnBox.append(saveBtn);
        formGroup.add(btnBox);

        const setForm = (index, { name, text }) => {
            editIndex = index;
            nameRow.set_text(name);
            nameRow.remove_css_class('error');
            textView.buffer.text = text;
            formGroup.set_title(index < 0 ? 'Add snippet' : `Editing: ${plain(name)}`);
            saveBtn.set_label(index < 0 ? 'Add' : 'Update');
            cancelBtn.set_visible(index >= 0);
        };
        const clearForm = () => setForm(-1, { name: '', text: '' });

        cancelBtn.connect('clicked', clearForm);
        saveBtn.connect('clicked', () => {
            const name     = nameRow.get_text().trim();
            const text     = textView.buffer.text;
            const snippets = load();
            // Names identify snippets, so two may not share one.
            const taken = snippets.some((s, i) => i !== editIndex && s.name === name);
            if (!name || taken) {
                nameRow.add_css_class('error');
                nameRow.set_tooltip_text(taken ? 'This name is already used' : 'Enter a name');
                return;
            }
            if (!text) return;
            if (editIndex >= 0) snippets[editIndex] = { name, text };
            else snippets.push({ name, text });
            save(snippets);
            clearForm();
        });

        const render = () => {
            clearListBox(listBox);
            const snippets = load();
            if (!snippets.length)
                listBox.append(new Adw.ActionRow({ title: 'No snippets yet', subtitle: 'Add one using the form below' }));
            snippets.forEach((snippet, i) => {
                const row = new Adw.ActionRow({
                    title: plain(snippet.name),
                    subtitle: plain(snippet.text),
                    subtitle_lines: 2,
                });
                const editBtn = new Gtk.Button({
                    icon_name: 'document-edit-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    tooltip_text: 'Edit snippet',
                });
                editBtn.connect('clicked', () => setForm(i, snippet));
                const removeBtn = new Gtk.Button({
                    icon_name: 'list-remove-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['destructive-action', 'flat'],
                    tooltip_text: 'Remove snippet',
                });
                removeBtn.connect('clicked', () => {
                    if (editIndex === i) clearForm();
                    else if (editIndex > i) editIndex--;
                    save(load().filter((_, j) => j !== i));
                });
                row.add_suffix(editBtn);
                row.add_suffix(removeBtn);
                listBox.append(row);
            });
        };
        render();
        connectSetting('changed::snippets', render);
    }

    // ── Custom themes editor ──────────────────────────────────────────────────

    _buildCustomThemesEditor(page, settings, connectSetting) {
        const BASE_THEMES = ['dark', 'muted', 'light', 'soft', 'pastel']; // system not a valid base

        // Colour properties the user can override, with friendly labels
        const COLOR_FIELDS = [
            { key: 'launcher',        label: 'Background',        hint: 'background-color: #xxxxxx; border: ...; border-radius: 12px;' },
            { key: 'searchEntry',     label: 'Search text',       hint: 'color: #xxxxxx; caret-color: #xxxxxx;' },
            { key: 'chipRow',         label: 'Chip bar',          hint: 'background-color: ...; border-bottom: ...;' },
            { key: 'chip',            label: 'Chip (inactive)',    hint: 'color: ...; background-color: ...; border: ...;' },
            { key: 'chipActive',      label: 'Chip (active)',      hint: 'color: ...; background-color: ...; border: ...;' },
            { key: 'resultTitle',     label: 'Result title',      hint: 'color: #xxxxxx;' },
            { key: 'resultSubtitle',  label: 'Result subtitle',   hint: 'color: rgba(...);' },
            { key: 'resultHover',     label: 'Result hover',      hint: 'background-color: rgba(...);' },
            { key: 'resultActive',    label: 'Result selected',   hint: 'background-color: rgba(...);' },
            { key: 'footer',          label: 'Footer',            hint: 'background-color: ...; border-top: ...;' },
            { key: 'sectionLabel',    label: 'Section label',     hint: 'color: rgba(...);' },
        ];

        const loadThemes = () => loadJsonArray(settings, 'custom-themes');
        const saveThemes = arr =>
            settings.set_string('custom-themes', JSON.stringify(arr));

        // ── Theme list ────────────────────────────────────────────────────
        const listGroup = new Adw.PreferencesGroup({
            title: 'Your custom themes',
            description: 'Custom themes appear in the Color theme dropdown on the General page.',
        });
        page.add(listGroup);

        const listBox = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
            margin_start: 12,
            margin_end: 12,
            margin_bottom: 6,
        });
        listGroup.add(listBox);

        // Track edit state
        let editIndex = -1;

        const renderList = () => {
            clearListBox(listBox);
            const themes = loadThemes();
            if (themes.length === 0) {
                listBox.append(new Adw.ActionRow({
                    title: 'No custom themes yet',
                    subtitle: 'Add one using the form below',
                }));
                return;
            }
            for (let i = 0; i < themes.length; i++) {
                const t = themes[i];
                const row = new Adw.ActionRow({
                    title: plain(t.name),
                    subtitle: `Based on ${t.base} · ${Object.keys(t.overrides ?? {}).length} overrides`,
                });
                const editBtn = new Gtk.Button({
                    icon_name: 'document-edit-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['flat'],
                    tooltip_text: 'Edit theme',
                });
                editBtn.connect('clicked', () => populateForm(t, i));
                row.add_suffix(editBtn);

                const removeBtn = new Gtk.Button({
                    icon_name: 'list-remove-symbolic',
                    valign: Gtk.Align.CENTER,
                    css_classes: ['destructive-action', 'flat'],
                    tooltip_text: 'Remove theme',
                });
                removeBtn.connect('clicked', () => {
                    if (editIndex === i) clearForm();
                    else if (editIndex > i) editIndex--;
                    saveThemes(loadThemes().filter((_, idx) => idx !== i));
                    // If this was the active theme, fall back to dark
                    if (settings.get_string('color-theme') === t.name)
                        settings.set_string('color-theme', 'dark');
                });
                row.add_suffix(removeBtn);
                listBox.append(row);
            }
        };

        renderList();
        connectSetting('changed::custom-themes', () => renderList());

        // ── Editor form ───────────────────────────────────────────────────
        const formGroup = new Adw.PreferencesGroup({ title: 'Add custom theme' });
        page.add(formGroup);

        const nameRow = new Adw.EntryRow({ title: 'Theme name' });
        nameRow.set_tooltip_text('A unique name, e.g. "My Theme". This will appear in the dropdown.');
        formGroup.add(nameRow);

        // Base theme picker
        const baseRow = new Adw.ActionRow({
            title: 'Base theme',
            subtitle: 'Start from this built-in theme and override individual values',
        });
        const baseCombo = new Gtk.DropDown({
            valign: Gtk.Align.CENTER,
            model: Gtk.StringList.new(BASE_THEMES.map(n => n.charAt(0).toUpperCase() + n.slice(1))),
        });
        baseRow.add_suffix(baseCombo);
        formGroup.add(baseRow);

        // Color override fields
        const overrideGroup = new Adw.PreferencesGroup({
            title: 'Color overrides',
            description: 'Leave blank to inherit from the base theme. Use CSS inline style syntax.',
        });
        page.add(overrideGroup);

        const fieldRows = {};
        for (const { key, label, hint } of COLOR_FIELDS) {
            const row = new Adw.EntryRow({ title: label });
            row.set_tooltip_text(`CSS: ${hint}`);
            overrideGroup.add(row);
            fieldRows[key] = row;
        }

        // Action buttons
        const btnGroup = new Adw.PreferencesGroup();
        page.add(btnGroup);

        const btnBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            margin_top: 4,
            margin_bottom: 4,
            halign: Gtk.Align.END,
        });
        const cancelBtn = new Gtk.Button({ label: 'Cancel', visible: false, css_classes: ['flat'] });
        const saveBtn   = new Gtk.Button({ label: 'Add theme', css_classes: ['suggested-action'] });
        btnBox.append(cancelBtn);
        btnBox.append(saveBtn);
        const btnRow = new Adw.ActionRow();
        btnRow.add_suffix(btnBox);
        btnGroup.add(btnRow);

        // ── Form helpers ──────────────────────────────────────────────────

        const clearForm = () => {
            editIndex = -1;
            nameRow.set_text('');
            baseCombo.set_selected(0);
            for (const row of Object.values(fieldRows)) row.set_text('');
            saveBtn.set_label('Add theme');
            cancelBtn.set_visible(false);
            formGroup.set_title('Add custom theme');
        };

        const populateForm = (t, idx) => {
            editIndex = idx;
            nameRow.set_text(t.name ?? '');
            const baseIdx = BASE_THEMES.indexOf(t.base ?? 'dark');
            baseCombo.set_selected(baseIdx >= 0 ? baseIdx : 0);
            for (const { key } of COLOR_FIELDS)
                fieldRows[key].set_text(t.overrides?.[key] ?? '');
            saveBtn.set_label('Update theme');
            cancelBtn.set_visible(true);
            formGroup.set_title(`Editing: ${plain(t.name)}`);
        };

        const sanitiseOverrideValue = val => {
            // Cap length to prevent extremely long strings being injected as inline styles
            const capped = val.slice(0, 500);
            // Strip Pango markup characters that could corrupt St label rendering
            return capped.replace(/[<>]/g, '');
        };

        const sanitiseThemeName = name => {
            // Theme names appear in GSettings and the dropdown — strip control chars
            return name.replace(/[^\w\s\-_.()]/g, '').slice(0, 64).trim();
        };

        const commitForm = () => {
            const rawName = nameRow.get_text().trim();
            const name = sanitiseThemeName(rawName);
            if (!name) return;
            const base = BASE_THEMES[baseCombo.get_selected()] ?? 'dark';
            const overrides = {};
            for (const { key } of COLOR_FIELDS) {
                const val = fieldRows[key].get_text().trim();
                if (val) overrides[key] = sanitiseOverrideValue(val);
            }
            const entry = { name, base, overrides };
            const current = loadThemes();
            if (editIndex >= 0) {
                current[editIndex] = entry;
            } else {
                const existing = current.findIndex(t => t.name === name);
                if (existing >= 0) current[existing] = entry;
                else current.push(entry);
            }
            saveThemes(current);
            clearForm();
        };

        saveBtn.connect('clicked', () => commitForm());
        cancelBtn.connect('clicked', () => clearForm());
    }

}
