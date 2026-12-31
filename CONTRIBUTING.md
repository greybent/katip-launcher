# Contributing to Katip Launcher

Thanks for your interest in contributing.

## Reporting bugs

Open an issue and include:
- Your GNOME Shell version (`gnome-shell --version`)
- Your distribution and version
- What you expected to happen and what actually happened
- Relevant output from the journal:
  ```bash
  journalctl /usr/bin/gnome-shell --since "5 min ago" | grep -i katip
  ```

## Development setup

```bash
git clone https://github.com/yourusername/katip-launcher.git
cd katip-launcher
chmod +x install.sh uninstall.sh
./install.sh
# log out and back in (Wayland)
gnome-extensions enable katip-launcher@local
```

After any change, run `./install.sh` and log out and back in. Disabling and
enabling the extension is not enough: GNOME Shell caches the modules for the
whole session.

## Tests

```bash
node tests/run.mjs
```

This covers the modules without GNOME imports: matching, ranking, calculator,
units, terminal arguments, file queries and timer parsing. Keep logic in such
modules where possible.

## Code style

- ES modules only (`import ... from 'gi://...'`) — no `imports.gi`
- All objects created in `enable()` must be destroyed in `disable()`
- All signals connected in `enable()` must be disconnected in `disable()`
- All GLib sources added in `enable()` must be removed in `disable()`
- No `console.log` in production code — use `console.warn` for genuine errors only
- No GTK/Adw/Gdk imports in Shell-side files (`extension.js`, `ui/`, `providers/`)
- No Clutter/Meta/St/Shell imports in `prefs.js`

## Adding a new provider

1. Create `providers/myprovider.js` extending `BaseProvider`
2. Implement `get id()`, `get label()`, `get priority()`, `query(text)`
3. Register in `providerManager.js` REGISTRY array
4. If optional: add `<key>` to schema, `SwitchRow` to prefs Providers page
5. If it has a keyword: add it to `KEYWORDS` in `ui/launcher.js`. If the provider only answers to that keyword, also return it, with a trailing space, from `get trigger()`
6. If its results can be pinned: implement `fromPin(id)`, which rebuilds a result from its id

Result object shape:
```js
{
    id:                  string,
    title:               string,
    subtitle:            string,
    icon:                Gio.Icon | null,
    iconName:            string | null,
    badgeLabel:          string,
    badgeStyle:          'blue' | 'green' | 'amber' | 'purple' | 'teal' | 'gray',
    activate:            () => void,
    activateAlt:         () => void,   // optional — Ctrl+Enter
    activateAltLabel:    string,
    activateAltKeepOpen: bool,         // true = don't close launcher on Ctrl+Enter
    activateDel:         () => void,   // optional — Delete key
}
```

## License

By contributing you agree that your contributions will be licensed under the MIT License.
