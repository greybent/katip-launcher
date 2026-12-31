// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

/** Escape a value for use inside a double-quoted SPARQL string literal. */
export function escapeSparql(text) {
    const map = {
        '\\': '\\\\', '"': '\\"', "'": "\\'",
        '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f',
    };
    return text.replace(/[\\"'\n\r\t\b\f]/g, c => map[c]);
}

/**
 * Indexer query for files below any of `rootUris` whose name contains every
 * word of `text`, most recently modified first.
 */
export function buildFileQuery(text, rootUris) {
    const words = text.trim().toLowerCase().split(/\s+/)
        .map(w => `FILTER (CONTAINS(LCASE(?name), "${escapeSparql(w)}"))`);
    const roots = rootUris
        .map(uri => `STRSTARTS(STR(?url), "${escapeSparql(uri.replace(/\/*$/, '/'))}")`);

    return `
        PREFIX nie: <http://tracker.api.gnome.org/ontology/v3/nie#>
        PREFIX nfo: <http://tracker.api.gnome.org/ontology/v3/nfo#>
        SELECT DISTINCT ?url ?name WHERE {
            ?file a nfo:FileDataObject ;
                  nie:url ?url ;
                  nfo:fileName ?name .
            OPTIONAL { ?file nfo:fileLastModified ?modified }
            ${words.join('\n            ')}
            FILTER (${roots.join(' || ')})
        }
        ORDER BY DESC(?modified)
        LIMIT 60`;
}

/** Expand "~" and "~/sub", drop trailing slashes, skip anything not absolute. */
export function expandPath(path, home) {
    const p = path.trim();
    const expanded = p === '~' || p.startsWith('~/') ? home + p.slice(1) : p;
    if (!expanded.startsWith('/')) return null;
    return expanded.replace(/\/+$/, '') || '/';
}
