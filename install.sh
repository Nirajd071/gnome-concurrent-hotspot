#!/usr/bin/env bash
#
# install.sh - Installer for Concurrent Hotspot on Ubuntu / GNOME Shell
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== Installing GNOME Concurrent Hotspot ==="

# 1. Dependency checks
echo "Checking required system dependencies..."
for cmd in nmcli iw ip systemctl pkexec; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: Required command '$cmd' is not installed." >&2
        exit 1
    fi
done

# 2. Check hardware capability
echo "Checking wireless hardware capability..."
if command -v iw >/dev/null 2>&1; then
    has_cap=$(iw list 2>/dev/null | awk '
        /valid interface combinations:/ { in_comb=1; next }
        in_comb && /^[[:space:]]*\*/ {
            comb=$0
            getline
            comb=comb " " $0
            if (comb ~ /managed/ && comb ~ /AP/) {
                print "yes"
                exit 0
            }
        }
        /^[[:space:]]*[A-Z]/ && !/valid interface combinations/ { in_comb=0 }
    ' || true)

    if [[ "$has_cap" == "yes" ]]; then
        echo "Hardware support: Managed + AP concurrent mode supported."
    else
        echo "Notice: Could not automatically confirm concurrent Managed + AP mode on your wireless chipset."
        echo "If your Wi-Fi card does not support concurrent AP mode, hotspot activation will fail."
    fi
fi

# 3. Install hotspot-helper
echo "Installing /usr/local/bin/hotspot-helper..."
sudo install -m 0755 -o root -g root "$SCRIPT_DIR/bin/hotspot-helper" /usr/local/bin/hotspot-helper

# 4. Install PolicyKit action
echo "Installing PolicyKit policy..."
sudo install -m 0644 -o root -g root "$SCRIPT_DIR/polkit/org.gnome.hotspot-helper.policy" /usr/share/polkit-1/actions/org.gnome.hotspot-helper.policy

# 5. Install configuration template if not present
if [[ ! -f /etc/hotspot-toggle.conf ]]; then
    echo "Creating default /etc/hotspot-toggle.conf (mode 0600)..."
    sudo install -m 0600 -o root -g root "$SCRIPT_DIR/config/hotspot-toggle.conf.example" /etc/hotspot-toggle.conf
else
    echo "Found existing /etc/hotspot-toggle.conf, preserving existing configuration."
fi

# 6. Install GNOME Shell Extension
EXT_UUID="concurrent-hotspot@local"
EXT_DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$EXT_UUID"
echo "Installing GNOME Shell extension to $EXT_DEST..."
mkdir -p "$EXT_DEST"
cp "$SCRIPT_DIR/extension/extension.js" "$EXT_DEST/extension.js"
cp "$SCRIPT_DIR/extension/metadata.json" "$EXT_DEST/metadata.json"

if command -v gnome-extensions >/dev/null 2>&1; then
    echo "Enabling GNOME extension $EXT_UUID..."
    gnome-extensions enable "$EXT_UUID" 2>/dev/null || true
fi

echo ""
echo "=== Installation complete ==="
echo "Configuration file: /etc/hotspot-toggle.conf (edit to change SSID or password)"
echo ""
echo "IMPORTANT: If you are running GNOME Shell on Wayland, you must log out"
echo "and log back in for GNOME Shell to index and load the new extension module."
