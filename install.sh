#!/usr/bin/env bash
# install.sh — Build and install Katip Launcher
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

EXTENSION_UUID="katip-launcher@local"
INSTALL_DIR="$HOME/.local/share/gnome-shell/extensions/$EXTENSION_UUID"

if ! command -v glib-compile-schemas >/dev/null; then
    echo "glib-compile-schemas is missing. Install it first, e.g.:" >&2
    echo "  Fedora: sudo dnf install glib2-devel    Debian/Ubuntu: sudo apt install libglib2.0-bin" >&2
    exit 1
fi

if [ "$(realpath -m "$INSTALL_DIR")" = "$PWD" ]; then
    # Already running from the install directory: only the schema needs building.
    glib-compile-schemas --strict schemas/
    echo "==> Schema compiled. Log out and back in to load changes."
    exit 0
fi
if [ -e "$INSTALL_DIR/.git" ]; then
    echo "$INSTALL_DIR is a git checkout. Not replacing it; run its own install.sh instead." >&2
    exit 1
fi

# Build next to the target and swap at the end, so a failure part-way leaves
# the installed version untouched.
mkdir -p "$(dirname "$INSTALL_DIR")"
STAGE="$(mktemp -d "$(dirname "$INSTALL_DIR")/.katip-install.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
chmod 755 "$STAGE"

# Same files as the release zip. LICENSE is read by the About page.
cp metadata.json ./*.js stylesheet.css LICENSE CHANGELOG.md "$STAGE/"
cp -r providers ui icons schemas "$STAGE/"
glib-compile-schemas --strict "$STAGE/schemas/"

echo "==> Installing to $INSTALL_DIR ..."
rm -rf "$INSTALL_DIR"
mv "$STAGE" "$INSTALL_DIR"

cat <<MSG

==> Done.

  Log out and back in now. GNOME Shell keeps the old code in memory until
  then; disabling and enabling the extension does not load the new version.

  First install only, after logging back in:
    gnome-extensions enable $EXTENSION_UUID

  Open settings:  gnome-extensions prefs $EXTENSION_UUID
  Shortcut:       Ctrl+Space  (choose another in the settings if IBus uses it)

MSG
