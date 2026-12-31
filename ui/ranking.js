// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

const NO_PRIORITY = 9999;

const priorityOf = r => r._providerPriority ?? NO_PRIORITY;

/** Drop results whose id was already seen (e.g. a recent file that is also indexed). */
export function dedupe(results) {
    const seen = new Set();
    return results.filter(r => {
        if (seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
    });
}

/**
 * Order results. Pinned entries lead, except that a `forceTop` result (typed
 * URL, power confirmation) beats them because it reflects the current query.
 *
 * @param {object[]} results
 * @param {object}   opts
 * @param {string}   opts.text         current query, '' when the box is empty
 * @param {Function} opts.getScore     id → usage score
 * @param {boolean}  opts.recentFirst  ignore category order for an empty query
 */
export function rankResults(results, { text = '', getScore = () => 0, recentFirst = false } = {}) {
    const usageFirst = !!text || recentFirst;
    return results
        .map((r, index) => ({ r, index, usage: getScore(r.id) }))
        .sort((a, b) => {
            if (!!a.r.forceTop !== !!b.r.forceTop) return a.r.forceTop ? -1 : 1;
            if (!!a.r.pinned !== !!b.r.pinned) return a.r.pinned ? -1 : 1;
            if (a.r.pinned && b.r.pinned) return a.index - b.index;
            const byUsage    = b.usage - a.usage;
            const byPriority = priorityOf(a.r) - priorityOf(b.r);
            return (usageFirst ? byUsage || byPriority : byPriority || byUsage) ||
                a.index - b.index;
        })
        .map(e => e.r);
}

/**
 * Cut a ranked list to `max` entries without letting one category crowd out
 * the others: each category keeps its best two before the rest is filled up in
 * rank order.
 */
export function limitResults(ranked, max) {
    if (ranked.length <= max) return ranked;

    const keep  = new Set(ranked.filter(r => r.forceTop || r.pinned).slice(0, max));
    const rests = new Map();
    for (const r of ranked) {
        if (keep.has(r)) continue;
        const key = priorityOf(r);
        if (!rests.has(key)) rests.set(key, []);
        rests.get(key).push(r);
    }
    for (let round = 0; round < 2; round++) {
        for (const group of rests.values()) {
            if (keep.size < max && group[round]) keep.add(group[round]);
        }
    }
    for (const r of ranked) {
        if (keep.size >= max) break;
        keep.add(r);
    }
    return ranked.filter(r => keep.has(r));
}
