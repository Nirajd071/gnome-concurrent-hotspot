# GNOME Concurrent Hotspot

A lightweight GNOME Shell extension and system backend that provides a **one-tap Quick Settings tile for concurrent Wi-Fi hotspot (Wi-Fi Repeater)** on Linux.

Connect to a Wi-Fi network and share your internet connection over a virtual Wi-Fi access point simultaneously using a single Wi-Fi card—just like Windows Mobile Hotspot.

---

## 🌟 Features

- **One-Tap Quick Settings Tile:** Independent "Hotspot" toggle positioned right next to the native Wi-Fi tile.
- **Concurrent Station + AP Mode:** Stay connected to your upstream Wi-Fi network on `wlan0` while sharing internet via virtual AP `ap0` on the same physical radio.
- **Untouched Native Wi-Fi UI:** Does not hijack or merge with your native Wi-Fi tile. Your Wi-Fi network name and `>` network selection submenu remain completely intact.
- **Top Bar Status Indicator:** Clean panel icon appears in the top status bar only while the hotspot is running.
- **Live Client Counter:** Displays real-time connected client count (e.g., `MyHotspot (1)`).
- **Passwordless Polkit Integration:** Start and stop the hotspot from your user desktop session without root password popups.
- **Idempotent & Fault-Tolerant:** Automatic state cleanup on failure, concurrency locking via `flock`, and a 30-second watchdog timer to prevent frozen UI states.
- **Broad Compatibility:** Works with GNOME Shell 45 through 50+ on Wayland and X11.

---

## 📐 How It Works

```text
                        ┌─────────────────────────────────────────┐
                        │               GNOME Shell               │
                        │  [Wi-Fi: Upstream]    [Hotspot: ap0]    │
                        └────────────┬──────────────────┬─────────┘
                                     │                  │
                                     ▼                  ▼
                           NetworkManager          PolicyKit
                           (wlan0 / station)            │
                                     │                  ▼
                                     │         /usr/local/bin/hotspot-helper
                                     │                  │
                                     ▼                  ▼
                        ┌─────────────────────────────────────────┐
                        │      Kernel mac80211 / cfg80211         │
                        │                                         │
                        │  wlan0 (Managed)       ap0 (AP mode)    │
                        │     [Channel 161]       [Channel 161]   │
                        │          └─── Single PHY ───┘           │
                        └─────────────────────────────────────────┘
```

1. **Interface Creation:** When toggled on, the helper creates a virtual interface `ap0` on the active wireless PHY.
2. **Channel Matching:** The helper detects the current frequency of the upstream connection (`wlan0`) and configures `ap0` on the exact same channel to comply with single-radio hardware constraints.
3. **NAT & DHCP:** NetworkManager's built-in `shared` IPv4 mode provides local IP addressing (10.42.0.1/24) and DNS/DHCP to connected clients.
4. **UI Isolation (Option B Guard):** The GNOME extension filters `ap0` from the native Wi-Fi toggle's device list, ensuring GNOME doesn't collapse the tiles into `"2 connected"`.

---

## 💻 Hardware Prerequisites

Your Wi-Fi adapter must support concurrent **Managed + AP** interface combinations. Most modern Wi-Fi chipsets (e.g., MediaTek MT7921/MT7922, Intel AX200/AX201/AX210/AX211, Qualcomm Atheros) support this.

To verify your Wi-Fi card capability, run:

```bash
iw list | grep -A 10 "valid interface combinations"
```

Look for a combination line containing both `managed` and `AP` with `total <= 2`:

```text
valid interface combinations:
    * #{ managed } <= 1, #{ AP } <= 1,
      total <= 2, #channels <= 1
```

*(Note: `#channels <= 1` means both interfaces must share the same frequency channel, which this project manages automatically).*

---

## 🚀 Installation

### Option 1: Quick Install Script (Recommended)

Clone the repository and run `install.sh`:

```bash
git clone https://github.com/Nirajd071/gnome-concurrent-hotspot.git
cd gnome-concurrent-hotspot
./install.sh
```

### Option 2: Install via Debian Package (.deb)

Build and install the `.deb` package:

```bash
git clone https://github.com/Nirajd071/gnome-concurrent-hotspot.git
cd gnome-concurrent-hotspot
./packaging/build-deb.sh
sudo dpkg -i dist/gnome-shell-extension-concurrent-hotspot_1.0.0_all.deb
```

> **Important for Wayland users:** After initial installation, log out and log back in (or restart your session) so GNOME Shell can discover and load the new extension module.

---

## ⚙️ Configuration

Hotspot settings are stored in `/etc/hotspot-toggle.conf` (root-owned, permission `0600`):

```bash
sudo nano /etc/hotspot-toggle.conf
```

Available options:

```bash
# Hotspot SSID (1-32 characters)
SSID="MyHotspot"

# Hotspot WPA2 Passphrase (8-63 characters)
PASS="YourSecurePasswordHere"

# Fallback Wi-Fi band when station is disconnected ('bg' = 2.4 GHz, 'a' = 5 GHz)
BAND="bg"

# Fallback Wi-Fi channel when station is disconnected
CHANNEL="6"
```

After modifying the configuration, changes take effect the next time you toggle the hotspot.

---

## 🧪 CLI Testing & Verification

You can inspect the backend status and control the hotspot directly from the command line:

```bash
# Check current status
hotspot-helper status

# Manually start hotspot
pkexec /usr/local/bin/hotspot-helper start

# Manually stop hotspot
pkexec /usr/local/bin/hotspot-helper stop
```

Example status output:

```text
Status: active
Interface: ap0
SSID: MyHotspot
Band: a
Channel: 161
IP: 10.42.0.1
Connected clients: 1
```

---

## 🗑️ Uninstallation

To completely remove the extension, backend scripts, and PolicyKit rules:

```bash
./uninstall.sh
```

To also remove the configuration file (`/etc/hotspot-toggle.conf`):

```bash
./uninstall.sh --purge
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
