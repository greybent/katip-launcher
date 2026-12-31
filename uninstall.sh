#!/usr/bin/env bash
# uninstall.sh — Remove Katip Launcher
set -euo pipefail

EXTENSION_UUID="katip-launcher@local"
INSTALL_DIR="$HOME/.local/share/gnome-shell/extensions/$EXTENSION_UUID"

if [ ! -d "$INSTALL_DIR" ]; then
    echo "Extension not found at $INSTALL_DIR — nothing to do."
    exit 0
fi

if [ -e "$INSTALL_DIR/.git" ]; then
    echo "$INSTALL_DIR is a git checkout. Remove it yourself if you no longer need it." >&2
    exit 1
fi

echo "==> Disabling extension..."
gnome-extensions disable "$EXTENSION_UUID" 2>/dev/null || true

echo "==> Removing $INSTALL_DIR ..."
rm -rf "$INSTALL_DIR"

echo ""
echo "==> Done. Katip Launcher has been removed."
echo "    Log out and back in (Wayland) or press Alt+F2 → r (X11) to fully unload it."
echo "    Your usage and clipboard history is still in ~/.local/share/katip-launcher"
