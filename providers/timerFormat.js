// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)
//
// Pure, dependency-free helpers for the timer provider. Kept free of any
// `gi://` / shell imports so they can be unit-tested headless with plain gjs.

'use strict';

const DURATION_RE = /(\d+)\s*(h(?:ours?)?|m(?:in(?:utes?)?)?|s(?:ec(?:onds?)?)?)(?![a-z])/gi;

// Parse duration strings like "25m", "1h30m", "90s", "2h", "1h 30m 10s".
// A bare number with no unit is treated as minutes. Returns total seconds
// (0 when nothing parses).
export function parseDuration(text) {
    let total = 0;
    let match;
    DURATION_RE.lastIndex = 0;
    while ((match = DURATION_RE.exec(text)) !== null) {
        const val  = parseInt(match[1], 10);
        const unit = match[2][0].toLowerCase();
        if      (unit === 'h') total += val * 3600;
        else if (unit === 'm') total += val * 60;
        else if (unit === 's') total += val;
    }
    if (total === 0 && /^\d+$/.test(text.trim()))
        total = parseInt(text.trim(), 10) * 60;
    return total;
}

// Strip the duration tokens out of a free-form string, leaving the label
// (empty string when there is none). e.g. "25m standup" -> "standup".
export function extractLabel(text) {
    return text
        .replace(DURATION_RE, '')
        .replace(/^\d+$/, '')
        .trim();
}

// Upper bound on a timer's length. GLib.timeout_add_seconds takes a guint, so a
// duration over UINT32_MAX throws "value is out of range for uint32"; one year
// is a generous cap that stays safely inside that range (and keeps
// GLib.DateTime.add_seconds well-behaved).
export const MAX_TIMER_SECS = 365 * 24 * 3600;

// Whether a parsed duration can actually be scheduled: positive and within the
// GLib guint range. Guards against overflow from absurd input like "999999999h".
export function isSchedulableDuration(seconds) {
    return seconds > 0 && seconds <= MAX_TIMER_SECS;
}

export function formatDuration(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const parts = [];
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (s || !parts.length) parts.push(`${s}s`);
    return parts.join(' ');
}

// Seconds left until `endUsec`, given `nowUsec` (both microseconds since the
// epoch, as returned by GLib.get_real_time()). Never negative.
export function remainingSecs(endUsec, nowUsec) {
    return Math.max(0, Math.round((endUsec - nowUsec) / 1_000_000));
}

// The text to drop back into the search entry when "editing" a running timer:
// its remaining time plus the original label (if any).
export function buildEditText(secs, label) {
    const base = `timer ${formatDuration(secs)}`;
    return label ? `${base} ${label}` : base;
}

// Title/body for the persistent GNOME notification shown while a timer runs.
// `label` is the display label (falls back to 'Timer' upstream); `endClock` is
// the preformatted ring time, e.g. "14:32".
export function notificationText(label, endClock) {
    return {
        title: `Timer — ${label}`,
        body:  `Rings at ${endClock}`,
    };
}

/** Notification body once a timer is up; says so when it rang late. */
export function elapsedText(display, endClock, lateSecs) {
    return lateSecs > 60 ? `${display} elapsed at ${endClock}` : `${display} elapsed`;
}

/** Validate timers read back from disk. */
export function parseSavedTimers(data) {
    if (!Array.isArray(data)) return [];
    return data
        .filter(t => Number.isFinite(t?.endUsec) &&
            ['label', 'labelRaw', 'display'].every(k => typeof t[k] === 'string'))
        .map(({ label, labelRaw, display, endUsec }) => ({ label, labelRaw, display, endUsec }));
}
