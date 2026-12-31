// SPDX-License-Identifier: MIT
// Copyright (c) 2025 Grey — developed with Claude (Anthropic)

'use strict';

import St from 'gi://St';
import Clutter from 'gi://Clutter';

// St.BoxLayout gained `orientation` in GNOME Shell 48, which also deprecated
// `vertical`. Passing the wrong one throws, so pick whichever exists.
export const VERTICAL_BOX = St.BoxLayout.find_property('orientation')
    ? { orientation: Clutter.Orientation.VERTICAL }
    : { vertical: true };
