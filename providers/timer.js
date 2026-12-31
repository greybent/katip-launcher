// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import { BaseProvider } from './base.js';
import { readJson, writeJson } from '../storage.js';
import {
    parseDuration,
    extractLabel,
    formatDuration,
    remainingSecs,
    buildEditText,
    notificationText,
    isSchedulableDuration,
    elapsedText,
    parseSavedTimers,
} from './timerFormat.js';

const FILE = 'timers.json';

// GLib timeouts stand still while the computer sleeps, so the clock is checked
// at least this often instead of sleeping for the whole duration.
const MAX_TICK_MS = 60_000;

// Running timers: id → { id, label, labelRaw, display, endUsec, notification }.
// Module-level because providers only live while the launcher is open. Also
// saved to disk: GNOME disables extensions whenever the screen locks, and a
// timer has to survive that.
const TIMERS = new Map();
let _nextId = 1;
let _tickId = 0;
let _source = null;

const clockTime = usec =>
    GLib.DateTime.new_from_unix_local(Math.round(usec / 1_000_000)).format('%H:%M');

function _save() {
    writeJson(FILE, [...TIMERS.values()]
        .map(({ label, labelRaw, display, endUsec }) => ({ label, labelRaw, display, endUsec })));
}

function _schedule() {
    if (_tickId) GLib.source_remove(_tickId);
    _tickId = 0;
    if (!TIMERS.size) return;
    const next  = Math.min(...[...TIMERS.values()].map(t => t.endUsec));
    const delay = Math.ceil((next - GLib.get_real_time()) / 1000);
    _tickId = GLib.timeout_add(
        GLib.PRIORITY_DEFAULT, Math.max(0, Math.min(delay, MAX_TICK_MS)), () => {
            _tickId = 0;
            _ringDue();
            _schedule();
            return GLib.SOURCE_REMOVE;
        });
}

function _ringDue() {
    const now = GLib.get_real_time();
    const due = [...TIMERS.values()].filter(t => t.endUsec <= now);
    for (const timer of due) {
        _remove(timer);
        const body = elapsedText(timer.display, clockTime(timer.endUsec),
            (now - timer.endUsec) / 1_000_000);
        // Not Main.notify(): that one is transient and leaves no trace for
        // someone who was away from the screen when the timer rang.
        if (!_notify(`Timer: ${timer.label}`, body, { urgency: MessageTray.Urgency.HIGH }))
            Main.notify(`Timer: ${timer.label}`, body);
    }
    if (due.length) _save();
}

function _add(timer, { announce }) {
    const entry = { ...timer, id: _nextId++, notification: null };
    TIMERS.set(entry.id, entry);

    const { title, body } = notificationText(entry.label, clockTime(entry.endUsec));
    entry.notification = _notify(title, body, { resident: true, acknowledged: !announce });
    entry.notification?.addAction('Cancel', () => cancelTimer(entry.id));
    entry.notification?.connect('destroy', () => { entry.notification = null; });
}

function _remove(timer) {
    TIMERS.delete(timer.id);
    timer.notification?.destroy();
}

function cancelTimer(id) {
    const timer = TIMERS.get(id);
    if (!timer) return;
    _remove(timer);
    _save();
    _schedule();
}

// Returns the notification, or null on GNOME Shell 45, whose MessageTray
// constructors take different arguments.
function _notify(title, body, params) {
    try {
        if (!_source) {
            const source = new MessageTray.Source({ title: 'Katip Timer', iconName: 'alarm-symbolic' });
            source.connect('destroy', () => { if (_source === source) _source = null; });
            Main.messageTray.add(source);
            _source = source;
        }
        const notification = new MessageTray.Notification({
            source: _source, title, body, iconName: 'alarm-symbolic', isTransient: false, ...params,
        });
        _source.addNotification(notification);
        return notification;
    } catch (_e) {
        return null;
    }
}

/** Called from enable(): pick up timers saved before the last disable(). */
export function resumeTimers() {
    for (const timer of parseSavedTimers(readJson(FILE)))
        _add(timer, { announce: false });
    _schedule();
}

/** Called from disable(): stop everything but keep the saved timers. */
export function suspendTimers() {
    if (_tickId) GLib.source_remove(_tickId);
    _tickId = 0;
    for (const timer of [...TIMERS.values()]) _remove(timer);
    // Alerts for timers that already rang stay readable after unlocking.
    if (_source && !_source.notifications.length) _source.destroy();
    _source = null;
}

export class TimerProvider extends BaseProvider {
    get id()       { return 'timer'; }
    get label()    { return 'Timer'; }
    get priority() { return 42; } // just after calculator
    get trigger()  { return 'timer '; }

    query(text) {
        // Keep the trailing space: bare "timer " lists the running timers.
        const lead = text.trimStart();
        if (!lead.toLowerCase().startsWith(this.trigger)) return [];

        const rest = lead.slice(this.trigger.length).trim();
        if (!rest) return this._runningTimers();

        const seconds = parseDuration(rest);
        if (!isSchedulableDuration(seconds)) return [];

        const labelRaw = extractLabel(rest);
        const label    = labelRaw || 'Timer';
        const display  = formatDuration(seconds);

        return [{
            id:         `timer:new:${seconds}:${label}`,
            title:      `${display} — ${label}`,
            subtitle:   `Notify in ${display}`,
            icon:       null,
            iconName:   'alarm-symbolic',
            badgeLabel: 'timer',
            badgeStyle: 'purple',
            activate:   () => {
                const endUsec = GLib.get_real_time() + seconds * 1_000_000;
                _add({ label, labelRaw, display, endUsec }, { announce: true });
                _save();
                _schedule();
            },
        }];
    }

    // Selecting a running timer cancels it and puts its remaining time and
    // label back into the search box, ready to be changed and started again.
    _runningTimers() {
        const now = GLib.get_real_time();
        return [...TIMERS.values()]
            .sort((a, b) => a.endUsec - b.endUsec)
            .map(t => {
                const secs = remainingSecs(t.endUsec, now);
                return {
                    id:           `timer:running:${t.id}`,
                    title:        `${t.label} — ${formatDuration(secs)} left`,
                    subtitle:     `Rings at ${clockTime(t.endUsec)} · Enter to edit (cancels this timer)`,
                    icon:         null,
                    iconName:     'alarm-symbolic',
                    badgeLabel:   'running',
                    badgeStyle:   'purple',
                    activate:     () => cancelTimer(t.id),
                    activateFill: buildEditText(secs, t.labelRaw),
                };
            });
    }
}
