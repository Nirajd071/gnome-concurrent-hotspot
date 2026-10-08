#!/usr/bin/env bash
#
# build-deb.sh - Build standalone .deb package for GNOME Concurrent Hotspot
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
STAGING_DIR="$REPO_DIR/build/staging"
OUTPUT_DIR="$REPO_DIR/dist"

echo "=== Building Debian Package ==="

# Clean build directory
rm -rf "$REPO_DIR/build"
mkdir -p "$STAGING_DIR/DEBIAN"
mkdir -p "$STAGING_DIR/usr/local/bin"
mkdir -p "$STAGING_DIR/usr/share/polkit-1/actions"
mkdir -p "$STAGING_DIR/usr/share/gnome-shell/extensions/concurrent-hotspot@local"
mkdir -p "$OUTPUT_DIR"

# Copy DEBIAN control and maintainer scripts
cp "$SCRIPT_DIR/DEBIAN/control" "$STAGING_DIR/DEBIAN/control"
cp "$SCRIPT_DIR/DEBIAN/postinst" "$STAGING_DIR/DEBIAN/postinst"
cp "$SCRIPT_DIR/DEBIAN/prerm" "$STAGING_DIR/DEBIAN/prerm"
chmod 0755 "$STAGING_DIR/DEBIAN/postinst" "$STAGING_DIR/DEBIAN/prerm"

# Copy binary
install -m 0755 "$REPO_DIR/bin/hotspot-helper" "$STAGING_DIR/usr/local/bin/hotspot-helper"

# Copy PolicyKit policy
install -m 0644 "$REPO_DIR/polkit/org.gnome.hotspot-helper.policy" "$STAGING_DIR/usr/share/polkit-1/actions/org.gnome.hotspot-helper.policy"

# Copy GNOME Shell extension
install -m 0644 "$REPO_DIR/extension/extension.js" "$STAGING_DIR/usr/share/gnome-shell/extensions/concurrent-hotspot@local/extension.js"
install -m 0644 "$REPO_DIR/extension/metadata.json" "$STAGING_DIR/usr/share/gnome-shell/extensions/concurrent-hotspot@local/metadata.json"

# Build package
PKG_NAME="gnome-shell-extension-concurrent-hotspot_1.0.0_all.deb"
dpkg-deb --build --root-owner-group "$STAGING_DIR" "$OUTPUT_DIR/$PKG_NAME"

echo ""
echo "Debian package successfully built at: $OUTPUT_DIR/$PKG_NAME"
