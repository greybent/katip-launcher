// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)
//
// Pure, dependency-free helpers for the timer provider. Kept free of any
// `gi://` / shell imports so they can be unit-tested headless with plain gjs.

'use strict';

const DURATION_RE = /(\d+)\s*(h(?:ours?)?|m(?:in(?:utes?)?)?|s(?:ec(?:onds?)?)?)/gi;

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
