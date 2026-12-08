// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { BaseProvider } from './base.js';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    parseDuration,
    extractLabel,
    formatDuration,
    remainingSecs,
    buildEditText,
} from './timerFormat.js';

const TRIGGER = 'timer ';

// Module-level registry of running timers, keyed by their GLib source id.
// Timers must outlive the provider (which is destroyed every time the launcher
// closes), so they are tracked here rather than on the instance. Each entry
// keeps enough metadata to list the timer back to the user:
//   { id, label, labelRaw, display, endUsec, endClock }
// cancelAllTimers() is called from the extension's disable() so nothing fires
// after the extension unloads.
const ACTIVE_TIMERS = new Map();

export function cancelAllTimers() {
    for (const id of ACTIVE_TIMERS.keys()) {
        try { GLib.source_remove(id); } catch (_e) {}
    }
    ACTIVE_TIMERS.clear();
}

export class TimerProvider extends BaseProvider {
    get id()       { return 'timer'; }
    get label()    { return 'Timer'; }
    get priority() { return 42; } // just after calculator

    query(text) {
        // Match the trigger on the raw text (keeping any trailing space) so the
        // bare "timer " form is distinguishable from "timer <duration>".
        const lead = text.replace(/^\s+/, '');
        if (!lead.toLowerCase().startsWith(TRIGGER)) return [];

        const rest = lead.slice(TRIGGER.length).trim();

        // Bare "timer " → list the currently running timers (may be empty).
        if (!rest) return this._runningTimerResults();

        const durationSecs = parseDuration(rest);
        if (!durationSecs || durationSecs <= 0) return [];

        const labelRaw = extractLabel(rest);
        const label    = labelRaw || 'Timer';
        const display  = formatDuration(durationSecs);

        return [{
            id:         `timer:new:${durationSecs}:${label}`,
            title:      `${display} — ${label}`,
            subtitle:   `Send notification in ${display} · Note: timer is lost if GNOME Shell restarts`,
            icon:       null,
            iconName:   'alarm-symbolic',
            badgeLabel: 'timer',
            badgeStyle: 'purple',
            activate:   () => this._startTimer(durationSecs, label, labelRaw, display),
            activateAlt: null,
        }];
    }

    // Build a result row per running timer, soonest to ring first. Selecting one
    // (Enter or click) cancels it and refills the search entry with its remaining
    // time + label, ready to adjust and re-arm — the launcher has no separate
    // edit dialog, so this is the closest "edit this timer" the UI allows.
    _runningTimerResults() {
        const now = GLib.get_real_time();
        const rows = [...ACTIVE_TIMERS.values()]
            .map(t => ({ t, secs: remainingSecs(t.endUsec, now) }))
            .sort((a, b) => a.secs - b.secs);

        return rows.map(({ t, secs }) => ({
            id:           `timer:running:${t.id}`,
            title:        `${t.label} — ${formatDuration(secs)} left`,
            subtitle:     `Rings at ${t.endClock} · Enter to edit (cancels this timer)`,
            icon:         null,
            iconName:     'alarm-symbolic',
            badgeLabel:   'running',
            badgeStyle:   'purple',
            // activate (also fired on click) cancels the timer; activateFill then
            // drops its definition back into the search box for editing.
            activate:     () => this._cancelTimer(t.id),
            activateFill: buildEditText(secs, t.labelRaw),
            activateAlt:  null,
        }));
    }

    _startTimer(seconds, label, labelRaw, display) {
        let id = 0;
        id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            ACTIVE_TIMERS.delete(id);
            this._sendNotification(label, display);
            return GLib.SOURCE_REMOVE;
        });
        const endUsec  = GLib.get_real_time() + seconds * 1_000_000;
        const endClock = GLib.DateTime.new_now_local().add_seconds(seconds).format('%H:%M');
        ACTIVE_TIMERS.set(id, { id, label, labelRaw, display, endUsec, endClock });
    }

    _cancelTimer(id) {
        if (!ACTIVE_TIMERS.has(id)) return;
        try { GLib.source_remove(id); } catch (_e) {}
        ACTIVE_TIMERS.delete(id);
    }

    _sendNotification(label, display) {
        // Prefer GNOME Shell's own notification API — it works regardless of
        // whether notify-send (libnotify) is installed.
        try {
            Main.notify(`Timer: ${label}`, `${display} elapsed`);
            return;
        } catch (e) {
            console.warn('[Katip] TimerProvider Main.notify failed, trying notify-send:', e.message);
        }
        try {
            Gio.Subprocess.new(
                ['notify-send',
                 '--icon=alarm',
                 '--urgency=normal',
                 `Timer: ${label}`,
                 `${display} elapsed`],
                Gio.SubprocessFlags.NONE
            );
        } catch (e) {
            console.warn('[Katip] TimerProvider notification error:', e.message);
        }
    }
}
