// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

function isSubsequence(needle, haystack) {
    let ni = 0;
    for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
        if (haystack[hi] === needle[ni]) ni++;
    }
    return ni === needle.length;
}

// Lower-case and drop accents, so "cafe" finds "Café".
function fold(text) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function splitWords(text) {
    return fold(text).split(/[\s\-._/:()[\]]+/).filter(Boolean);
}

function scoreWord(word, name, nameWords, extraWords) {
    if (name === word) return 1000;
    if (name.startsWith(word)) return 500;
    if (nameWords.some(w => w.startsWith(word))) return 300;
    if (name.includes(word)) return 200;
    if (extraWords.some(w => w.startsWith(word))) return 50;
    // Subsequence matching is only applied to the short name. Over a long
    // description nearly any query matches as a subsequence.
    if (word.length >= 2 && isSubsequence(word, name)) return 20;
    return 0;
}

/**
 * Relevance of `query` for an item; 0 means no match. Every word of the query
 * has to match either the name or the start of a word in `extra`.
 */
export function matchScore(query, name, extra = '') {
    const q = fold(query.trim());
    if (!q) return 1;

    const lowerName  = fold(name);
    const nameWords  = splitWords(name);
    const extraWords = splitWords(extra);

    const whole = scoreWord(q, lowerName, nameWords, extraWords);
    const words = q.split(/\s+/);
    if (words.length === 1) return whole;

    let total = 0;
    for (const word of words) {
        const s = scoreWord(word, lowerName, nameWords, extraWords);
        if (!s) return whole;
        total += s;
    }
    return Math.max(whole, total / words.length);
}
