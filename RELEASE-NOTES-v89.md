Reload after updating: `gnome-extensions disable katip-launcher@local && gnome-extensions enable katip-launcher@local`.
No GSettings keys changed, so **no logout is required**.

## Features

- **See your running timers.** Typing `timer ` on its own (the trigger with no duration) now lists the timers you currently have running, soonest to ring first. Each row shows the **time remaining** and the **clock time it will ring** (e.g. `standup — 24m left · Rings at 14:32`).
- **Edit a running timer.** Selecting one (Enter or click) cancels it and drops its remaining time and label back into the search box (`timer 24m standup`), ready to adjust and re-arm. The launcher has no separate edit dialog, so this reuses the same fill-the-entry mechanism the calculator uses.

## Internal

- The timer registry now keeps each timer's label, duration and end time (previously only the GLib source ID was stored, so running timers could not be listed).
- Pure parse/format helpers moved into a dependency-free `providers/timerFormat.js` and are unit-tested headless with `gjs`.

**Full Changelog**: https://github.com/greybent/katip-launcher/compare/v88...v89
