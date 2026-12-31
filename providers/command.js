// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import { BaseProvider } from './base.js';
import { reportFailure } from './launch.js';
import { KNOWN_TERMINALS, terminalArgv } from './terminal.js';

const ID_PREFIX = 'command:';

// Launchers and interpreters that .desktop files use to start something else.
// Finding one of these does not make the typed command a graphical app.
const WRAPPERS = new Set([
    'env', 'sh', 'bash', 'flatpak', 'snap', 'python', 'python3', 'perl', 'ruby',
    'node', 'java', 'gjs', 'gio', 'gapplication', 'pkexec', 'sudo', 'dbus-send',
]);

const basename = path => path.slice(path.lastIndexOf('/') + 1);

/**
 * CommandProvider — "shell <command>" runs a command line.
 * Known graphical apps start directly, everything else opens in the terminal.
 */
export class CommandProvider extends BaseProvider {
    get id()       { return 'command'; }
    get label()    { return 'Shell'; }
    get priority() { return 8; } // just after shortcuts, before windows
    get trigger()  { return 'shell '; }

    query(text) {
        const lead = text.trimStart();
        if (!lead.toLowerCase().startsWith(this.trigger)) return [];
        const cmd = lead.slice(this.trigger.length).trim();
        return cmd ? [this._result(cmd)] : [];
    }

    fromPin(id) {
        return id.startsWith(ID_PREFIX) ? this._result(id.slice(ID_PREFIX.length)) : null;
    }

    _result(cmd) {
        const terminal  = this._settings.get_string('terminal-app').trim() || 'ptyxis';
        const graphical = this._isGraphicalApp(cmd);
        return {
            id:         `${ID_PREFIX}${cmd}`,
            title:      cmd,
            subtitle:   graphical
                ? `Start directly · Ctrl+↵ to run in ${terminal}`
                : `Run in ${terminal} · Ctrl+↵ to keep terminal open`,
            icon:       null,
            iconName:   graphical ? 'system-run-symbolic' : 'utilities-terminal-symbolic',
            badgeLabel: 'shell',
            badgeStyle: 'gray',
            activate:   () => {
                if (graphical) this._spawn(['bash', '-c', cmd]);
                else this._runInTerminal(cmd, terminal, false);
            },
            activateAlt:      () => this._runInTerminal(cmd, terminal, true),
            activateAltLabel: `Run in ${terminal} (stay open)`,
        };
    }

    _isGraphicalApp(cmd) {
        if (/[|;&<>$`\n]/.test(cmd)) return false;
        const bin = basename(cmd.split(/\s+/)[0]);
        if (WRAPPERS.has(bin)) return false;
        return Shell.AppSystem.get_default().get_installed().some(info =>
            basename(info.get_executable() ?? '') === bin && !info.get_boolean('Terminal'));
    }

    _runInTerminal(cmd, configured, keepOpen) {
        let terminal = [];
        try { [, terminal] = GLib.shell_parse_argv(configured); } catch (_e) {}

        if (!terminal.length || !GLib.find_program_in_path(terminal[0])) {
            const fallback = KNOWN_TERMINALS.find(t => GLib.find_program_in_path(t));
            if (!fallback) {
                reportFailure(`Terminal "${configured}" not found`,
                    new Error('Choose an installed terminal in Settings → Terminal'));
                return;
            }
            terminal = [fallback];
        }
        this._spawn(terminalArgv(terminal, cmd, keepOpen));
    }

    _spawn(argv) {
        try {
            Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
        } catch (e) {
            reportFailure('Could not run command', e);
        }
    }
}
