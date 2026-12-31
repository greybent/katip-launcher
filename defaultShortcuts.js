// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

export const DEFAULT_SHORTCUTS = [
    // Search engines
    { trigger: 'gg',   label: 'Google',          type: 'search', url: 'https://google.de/search?q={query}' },
    { trigger: 'aa',   label: 'Amazon',           type: 'search', url: 'https://www.amazon.de/s?k={query}' },
    { trigger: 'dd',   label: 'DuckDuckGo',       type: 'search', url: 'https://duckduckgo.com/?q={query}' },
    { trigger: 'ww',   label: 'Wikipedia',        type: 'search', url: 'https://en.wikipedia.org/w/index.php?search={query}' },
    // Development
    { trigger: 'gh',   label: 'GitHub',           type: 'search', url: 'https://github.com/search?q={query}' },
    { trigger: 'so',   label: 'Stack Overflow',   type: 'search', url: 'https://stackoverflow.com/search?q={query}' },
    { trigger: 'mdn',  label: 'MDN Web Docs',     type: 'search', url: 'https://developer.mozilla.org/en-US/search?q={query}' },
    { trigger: 'pypi', label: 'PyPI',             type: 'search', url: 'https://pypi.org/search/?q={query}' },
    // IT / Sysadmin
    { trigger: 'cve',  label: 'CVE Search',       type: 'search', url: 'https://www.google.com/search?q=CVE+{query}' },
    { trigger: 'pkg',  label: 'Fedora Packages',  type: 'search', url: 'https://packages.fedoraproject.org/search?searchterm={query}' },
    { trigger: 'man',  label: 'Linux man pages',  type: 'search', url: 'https://man7.org/linux/man-pages/man1/{query}.1.html' },
    { trigger: 'ad',   label: 'MS Docs',          type: 'search', url: 'https://learn.microsoft.com/en-us/search/?terms={query}' },
    // General
    { trigger: 'yt',   label: 'YouTube',          type: 'search', url: 'https://www.youtube.com/results?search_query={query}' },
    { trigger: 'maps', label: 'Google Maps',      type: 'search', url: 'https://www.google.com/maps/search/{query}' },
    { trigger: 'leo',  label: 'LEO Dictionary',   type: 'search', url: 'https://dict.leo.org/german-english/{query}' },
    { trigger: 'dict', label: 'Duden',            type: 'search', url: 'https://www.duden.de/suchen/dudenonline/{query}' },
    { trigger: 'wb',   label: 'Wayback Machine',  type: 'search', url: 'https://web.archive.org/web/*/{query}' },
    // Standalone
    { trigger: 'cal',  label: 'Google Calendar',  type: 'open',   url: 'https://calendar.google.com' },
];
