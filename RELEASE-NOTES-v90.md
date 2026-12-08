Reload after updating: `gnome-extensions disable katip-launcher@local && gnome-extensions enable katip-launcher@local`.
No GSettings keys changed, so **no logout is required**.

## Features

- **Running timers now show in GNOME's notifications.** Starting a timer posts a persistent notification — `Timer — standup` / `Rings at 14:32` — that stays in the notification list with a **Cancel** button for as long as the timer runs. It is removed automatically when the timer fires (replaced by the "elapsed" alert) or when you cancel it, whether from the notification's Cancel button, from the launcher (`timer ` → Enter to edit), or by disabling the extension.
  - Built on the GNOME Shell 46+ `MessageTray` API, wrapped so that on Shell 45 the persistent notification is simply skipped and the timer still runs and still alerts on elapse.

## Fixes

- **Absurd timer durations no longer misbehave.** An out-of-range duration such as `timer 999999999h` parsed to a value beyond GLib's `guint`, so `GLib.timeout_add_seconds` threw — the timer silently failed to start and the launcher was left open. Durations are now bounded (maximum one year) and over-range input is treated as invalid, so no such row is offered.

**Full Changelog**: https://github.com/greybent/katip-launcher/compare/v89...v90
