// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

// Tried in order when the configured terminal is not installed.
export const KNOWN_TERMINALS = [
    'ptyxis', 'kgx', 'gnome-terminal', 'ghostty', 'alacritty', 'kitty',
    'foot', 'wezterm', 'konsole', 'xfce4-terminal', 'tilix', 'xterm',
];

// How each terminal takes a command. Anything not listed gets "-e", which
// alacritty, kitty, konsole, foot, ghostty and xterm all accept.
const COMMAND_FLAGS = {
    'ptyxis':         ['--'],
    'kgx':            ['--'],
    'gnome-terminal': ['--'],
    'wezterm':        ['start', '--'],
    'xfce4-terminal': ['-x'],
    'terminator':     ['-x'],
};

/**
 * Argument vector that runs a shell command line in a terminal.
 * @param {string[]} terminal  terminal binary plus any fixed arguments
 * @param {string}   cmd       command line, interpreted by bash
 * @param {boolean}  keepOpen  drop into an interactive shell afterwards
 */
export function terminalArgv(terminal, cmd, keepOpen = false) {
    const name = terminal[0].slice(terminal[0].lastIndexOf('/') + 1);
    // The newline keeps a trailing "# comment" from swallowing the exec.
    const script = keepOpen ? `${cmd}\nexec bash` : cmd;
    if (name === 'tilix') // takes the command as one string
        return [...terminal, '-e', `bash -c '${script.replaceAll("'", "'\\''")}'`];
    return [...terminal, ...(COMMAND_FLAGS[name] ?? ['-e']), 'bash', '-c', script];
}
