Covers **v87** and **v88** — the previous release was v86, so this covers everything since then.

Reload after updating: `gnome-extensions disable katip-launcher@local && gnome-extensions enable katip-launcher@local`.
No GSettings keys changed, so **no logout is required**.

## Fixes

- **Enter stopped activating results on GNOME Shell 51 (v88).** Shell 51 routes key events through Clutter controllers, so the search entry's `clutter_text` `key-press-event` handler no longer receives the Return key — while other keys (Up/Down/Esc/Tab) still arrive. Enter is now also handled via the `clutter_text` `activate` signal, which fires on Enter across Shell 45–51, with a monotonic-time guard against double activation on older shells where both paths fire.
- **Declare GNOME Shell 51 support (v87).** `metadata.json` listed 45–50, so Shell 51 (Fedora 45) treated the extension as incompatible and refused to load it. The GNOME 51 extension porting guide lists no other breaking changes affecting this code.

**Full Changelog**: https://github.com/greybent/katip-launcher/compare/v86...v88
