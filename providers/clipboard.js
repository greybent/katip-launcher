// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import St from 'gi://St';
import { BaseProvider } from './base.js';
import { clipboardId } from './clipboardHistory.js';

const PREVIEW_LEN = 80;

export class ClipboardProvider extends BaseProvider {
    get id()       { return 'clipboard'; }
    get label()    { return 'Clipboard'; }
    get priority() { return 15; }

    constructor(settings, clipboardHistory) {
        super(settings);
        this._history = clipboardHistory;
    }

    query(text) {
        const needle = text.trim().toLowerCase();
        return this._history.load()
            .filter(e => !needle || e.text.toLowerCase().includes(needle))
            .map(e => this._result(e));
    }

    _result({ text, private: isPrivate }) {
        const preview = text.slice(0, PREVIEW_LEN).replace(/\n/g, '↵') +
            (text.length > PREVIEW_LEN ? '…' : '');
        return {
            id:                  clipboardId(text),
            title:               isPrivate ? '•'.repeat(Math.min(text.length, 24)) : preview,
            subtitle:            `${isPrivate ? 'Private · ' : ''}${text.length} chars · Enter to copy`,
            icon:                null,
            iconName:            isPrivate ? 'changes-prevent-symbolic' : 'edit-paste-symbolic',
            badgeLabel:          isPrivate ? 'private' : 'clip',
            badgeStyle:          isPrivate ? 'purple' : 'teal',
            activate:            () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text),
            activateAlt:         () => this._history.togglePrivate(text, !isPrivate),
            activateAltLabel:    isPrivate ? 'Remove private flag' : 'Mark as private',
            activateAltKeepOpen: true,
            activateDel:         () => this._history.deleteByText(text),
        };
    }
}
