#!/usr/bin/env bash
#
# uninstall.sh - Completely removes concurrent hotspot and restores baseline state
#
set -euo pipefail

echo "=== Uninstalling GNOME Concurrent Hotspot ==="

# 1. Stop service and hotspot
if command -v systemctl >/dev/null 2>&1; then
    if systemctl is-active hotspot-channel-watcher.service >/dev/null 2>&1; then
        echo "Stopping channel watcher service..."
        sudo systemctl stop hotspot-channel-watcher.service || true
        sudo systemctl disable hotspot-channel-watcher.service || true
    fi
fi

if command -v nmcli >/dev/null 2>&1; then
    if nmcli con show --active 2>/dev/null | grep -q "hotspot-ap"; then
        echo "Deactivating hotspot-ap connection..."
        nmcli con down hotspot-ap 2>/dev/null || true
    fi

    if nmcli con show "hotspot-ap" >/dev/null 2>&1; then
        echo "Deleting hotspot-ap NetworkManager profile..."
        nmcli con delete hotspot-ap 2>/dev/null || true
    fi
fi

if command -v iw >/dev/null 2>&1; then
    if iw dev ap0 info >/dev/null 2>&1; then
        echo "Deleting ap0 virtual interface..."
        sudo iw dev ap0 del 2>/dev/null || true
    fi
fi

# 2. Disable and remove GNOME extension
EXT_ID="concurrent-hotspot@local"
EXT_DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$EXT_ID"

if command -v gnome-extensions >/dev/null 2>&1; then
    if gnome-extensions list | grep -Fxq "$EXT_ID"; then
        echo "Disabling GNOME extension $EXT_ID..."
        gnome-extensions disable "$EXT_ID" 2>/dev/null || true
    fi
fi

if [[ -d "$EXT_DEST" ]]; then
    echo "Removing extension directory from $EXT_DEST..."
    rm -rf "$EXT_DEST"
fi

# 3. Remove installed system files
echo "Removing installed system files..."
sudo rm -f /usr/local/bin/hotspot-helper
sudo rm -f /usr/share/polkit-1/actions/org.gnome.hotspot-helper.policy

# 4. Optional purge of configuration
if [[ "${1:-}" == "--purge" ]]; then
    echo "Purging configuration /etc/hotspot-toggle.conf..."
    sudo rm -f /etc/hotspot-toggle.conf
else
    if [[ -f /etc/hotspot-toggle.conf ]]; then
        echo "Preserved /etc/hotspot-toggle.conf (use './uninstall.sh --purge' to remove it)."
    fi
fi

echo "=== GNOME Concurrent Hotspot uninstalled successfully ==="
