// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import { BaseProvider } from './base.js';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {
    parseDuration,
    extractLabel,
    formatDuration,
    remainingSecs,
    buildEditText,
    notificationText,
    isSchedulableDuration,
} from './timerFormat.js';

const TRIGGER = 'timer ';

// Module-level registry of running timers, keyed by their GLib source id.
// Timers must outlive the provider (which is destroyed every time the launcher
// closes), so they are tracked here rather than on the instance. Each entry:
//   { id, label, labelRaw, display, endUsec, endClock, notification }
// cancelAllTimers() is called from the extension's disable() so nothing fires
// after the extension unloads.
const ACTIVE_TIMERS = new Map();

// A single shared MessageTray source for all running-timer notifications. GNOME
// destroys a source once its last notification is gone, so this is recreated on
// demand and cleared when the shell tears it down.
let _source = null;

function _getSource() {
    if (_source) return _source;
    const source = new MessageTray.Source({
        title:    'Katip Timer',
        iconName: 'alarm-symbolic',
    });
    source.connect('destroy', () => { if (_source === source) _source = null; });
    Main.messageTray.add(source);
    _source = source;
    return source;
}

// Post the persistent "timer running" notification (stays in the list until the
// timer fires or is cancelled) with a Cancel action. Wrapped in try/catch: the
// object-arg MessageTray API is GNOME Shell 46+, so on older shells this simply
// no-ops and the timer still runs and still notifies on elapse.
function _showRunningNotification(entry) {
    try {
        const source = _getSource();
        const { title, body } = notificationText(entry.label, entry.endClock);
        const notification = new MessageTray.Notification({
            source,
            title,
            body,
            iconName:    'alarm-symbolic',
            isTransient: false,                 // stay in the list until dismissed
            resident:    true,                  // Cancel action won't auto-destroy it
            urgency:     MessageTray.Urgency.NORMAL,
        });
        notification.addAction('Cancel', () => cancelTimer(entry.id));
        notification.connect('destroy', () => { entry.notification = null; });
        source.addNotification(notification);
        entry.notification = notification;
    } catch (e) {
        console.warn('[Katip] TimerProvider could not post running notification:', e.message);
    }
}

function _destroyNotification(entry) {
    if (entry?.notification) {
        try { entry.notification.destroy(); } catch (_e) {}
        entry.notification = null;
    }
}

// Cancel a running timer: stop its GLib source, drop it from the registry and
// remove its notification. Exported so the Cancel action and teardown share it.
function cancelTimer(id) {
    const entry = ACTIVE_TIMERS.get(id);
    if (!entry) return;
    try { GLib.source_remove(id); } catch (_e) {}
    ACTIVE_TIMERS.delete(id);
    _destroyNotification(entry);
}

export function cancelAllTimers() {
    for (const [id, entry] of ACTIVE_TIMERS) {
        try { GLib.source_remove(id); } catch (_e) {}
        _destroyNotification(entry);
    }
    ACTIVE_TIMERS.clear();
    if (_source) {
        try { _source.destroy(); } catch (_e) {}
        _source = null;
    }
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
        // Reject non-positive or out-of-range durations: GLib.timeout_add_seconds
        // throws on values above the guint range (e.g. "timer 999999999h").
        if (!isSchedulableDuration(durationSecs)) return [];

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
            activate:     () => cancelTimer(t.id),
            activateFill: buildEditText(secs, t.labelRaw),
            activateAlt:  null,
        }));
    }

    _startTimer(seconds, label, labelRaw, display) {
        let id = 0;
        id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            const entry = ACTIVE_TIMERS.get(id);
            ACTIVE_TIMERS.delete(id);
            _destroyNotification(entry);        // remove the "running" notification
            this._sendNotification(label, display);
            return GLib.SOURCE_REMOVE;
        });
        const endUsec  = GLib.get_real_time() + seconds * 1_000_000;
        const endClock = GLib.DateTime.new_now_local().add_seconds(seconds).format('%H:%M');
        const entry = { id, label, labelRaw, display, endUsec, endClock, notification: null };
        ACTIVE_TIMERS.set(id, entry);
        _showRunningNotification(entry);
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
