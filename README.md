<div align="center">

# 📡 GNOME Concurrent Hotspot

### **One-Tap GNOME Quick Settings Tile for Simultaneous Wi-Fi Station &amp; Virtual AP (`ap0`) Mode on Single-Radio Linux Systems**

[![Case Study](https://img.shields.io/badge/Portfolio-Case%20Study-10B981?style=for-the-badge&logo=githubpages&logoColor=white)](https://nirajd071.github.io/projects/gnome-concurrent-hotspot/)
[![GNOME Shell 45–50](https://img.shields.io/badge/GNOME%20Shell-45%E2%80%9350-4A86CF?style=for-the-badge&logo=gnome&logoColor=white)](extension/metadata.json)
[![UUID](https://img.shields.io/badge/Extension-concurrent--hotspot%40local-0F766E?style=for-the-badge)](extension/metadata.json)
[![NetworkManager + iw](https://img.shields.io/badge/Backend-NetworkManager%20%2B%20mac80211-111827?style=for-the-badge&logo=linux&logoColor=white)](bin/hotspot-helper)
[![Polkit Policy](https://img.shields.io/badge/Polkit-Active%20Session%20Allowed-7C3AED?style=for-the-badge)](polkit/org.gnome.hotspot-helper.policy)
[![Debian Packaging](https://img.shields.io/badge/Packaging-.deb%20%2B%20install.sh-D70A53?style=for-the-badge&logo=debian&logoColor=white)](packaging/build-deb.sh)
[![License: MIT](https://img.shields.io/badge/License-MIT-2563EB?style=for-the-badge)](LICENSE)

<p>
  <a href="#highlights">Highlights</a> •
  <a href="#architecture">How It Works</a> •
  <a href="#prerequisites">Prerequisites</a> •
  <a href="#quick-start">Installation</a> •
  <a href="#usage">CLI &amp; Config</a> •
  <a href="#structure">Structure</a>
</p>

</div>

---

> [!IMPORTANT]
> **Why GNOME Concurrent Hotspot?** GNOME's built-in hotspot tears down your active Wi-Fi client connection because it reuses the station interface. **GNOME Concurrent Hotspot** keeps your upstream Wi-Fi connected in **Managed** mode while creating a virtual AP interface (`ap0` via `iw dev <sta> interface add ap0 type __ap`) on the exact same physical radio and channel, sharing IPv4 connectivity via NetworkManager (`ipv4.method shared`), and hiding `ap0` from the native Wi-Fi tile on GNOME Shell 50 so your Wi-Fi submenu stays intact.

---

<a id="highlights"></a>

## 📊 At a Glance

<table>
  <tr>
    <td align="center" width="25%">
      <h3>🔘 Quick Settings Tile</h3>
      <sub><b>Adjacent to Native Wi-Fi</b><br/>Dedicated <code>Hotspot</code> toggle + top-bar status indicator shown only while active</sub>
    </td>
    <td align="center" width="25%">
      <h3>🔀 Single-PHY Repeater</h3>
      <sub><b>Auto Channel Matching</b><br/>Mirrors active 2.4 GHz (<code>bg</code>) or 5 GHz (<code>a</code>) station channel onto virtual <code>ap0</code></sub>
    </td>
    <td align="center" width="25%">
      <h3>🛡️ Guarded Lifecycle</h3>
      <sub><b><code>flock</code> + 30 s Watchdog</b><br/>Idempotent start checks, failure cleanup, <code>3 s</code> status polling &amp; live peer counter</sub>
    </td>
    <td align="center" width="25%">
      <h3>🔐 Passwordless Polkit</h3>
      <sub><b><code>org.gnome.hotspot-helper</code></b><br/>Active sessions run privileged helper without password prompts; root <code>0600</code> config</sub>
    </td>
  </tr>
</table>

---

<a id="architecture"></a>

## 🧭 Architecture &amp; Signal Flow

```mermaid
flowchart TD
    UI["GNOME Shell Quick Settings (HotspotToggle and HotspotIndicator)"] --> POLKIT["Polkit (pkexec /usr/local/bin/hotspot-helper start or stop)"]
    POLKIT --> LOCK["hotspot-helper (flock /run/lock/hotspot-helper.lock and 0600 Config)"]
    LOCK --> CAP["iw phy Capability Check (managed and AP Concurrent Support)"]
    CAP --> CHAN{"Active Station Frequency?"}
    CHAN -- "2.4 GHz or 5 GHz" --> MATCH["Match Upstream Band and Channel"]
    CHAN -- "Disconnected or 6 GHz" --> FALLBACK["Use Config Fallback BAND and CHANNEL (bg / 6)"]
    MATCH --> VIF["Create Virtual AP (iw dev sta interface add ap0 type __ap)"]
    FALLBACK --> VIF
    VIF --> NM["NetworkManager Profile hotspot-ap (WPA2-PSK RSN and ipv4.method shared)"]
    NM --> PHY["Single Wireless PHY (wlan0 Managed and ap0 AP on Shared Channel)"]
    NM --> POLL["3 s nmcli Poll and iw dev ap0 station dump Client Count"]
    POLL --> UI
    UI --> GUARD["GNOME 50 _shouldShowDevice Filter (Hides ap0 from Native Wi-Fi Tile)"]
```

<details>
<summary><b>🔬 Deep Dive: Privileged Helper, GNOME Shell UI Isolation &amp; Polkit Security (Click to Expand)</b></summary>

1. **Privileged Backend Helper** ([bin/hotspot-helper](bin/hotspot-helper))
   - Runs under `LC_ALL=C` and acquires an exclusive `flock` (`-w 10` on `/run/lock/hotspot-helper.lock`) to serialize concurrent start/stop calls.
   - Enforces strict configuration integrity on `$CONF` (default `/etc/hotspot-toggle.conf`, overridable via `HOTSPOT_CONF`): file must be owned by UID `0` with mode `0600`, `SSID` must be `1–32` bytes, and `PASS` must be `8–63` characters.
   - Resolves the station interface (`get_sta_if`: connected non-`ap0` Wi-Fi device via `nmcli`, fallback to any non-`ap0` Wi-Fi device or `iw dev`), then verifies `managed` + `AP` concurrency in `iw phy <phy> info`.
   - Maps upstream frequency (`2412–2472 MHz` -> `bg 1–13`, `2484 MHz` -> `bg 14`, `5000–5924 MHz` -> `a` channel); `5925–7125 MHz` (6 GHz) logs a warning and falls back to `BAND` / `CHANNEL`.
   - Creates `ap0` (`type __ap`), waits up to `4 s` (`20 × 0.2 s`) for NetworkManager device detection, recreates the `hotspot-ap` connection (`mode ap`, `wpa-psk`, `rsn`, `ccmp`, `pmf 1`, `ipv4.method shared`, `connection.autoconnect no`), activates it, and starts `hotspot-channel-watcher.service` if that unit file exists on the host.
   - Any failure invokes `cleanup_on_failure` to deactivate `hotspot-ap` and delete `ap0`.

2. **GNOME Shell Extension &amp; Option B UI Guard** ([extension/extension.js](extension/extension.js), [extension/metadata.json](extension/metadata.json))
   - Registered as `concurrent-hotspot@local` (metadata `version: 5`, declaring support for GNOME Shell `45` through `50`).
   - `HotspotToggle` spawns `pkexec /usr/local/bin/hotspot-helper {start|stop}` asynchronously via `Gio.Subprocess` under a `30 s` `GLib.timeout_add_seconds` watchdog (`Gio.Cancellable`) so the toggle can never hang indefinitely.
   - Polkit cancellation exit codes (`126`, `127`) silently re-sync real state; genuine errors display `Failed` for `3 s` and raise `Main.notify(...)`.
   - `HotspotIndicator` shows a top-panel `network-wireless-hotspot-symbolic` icon strictly while `hotspot-ap` or `ap0` appears in `nmcli -t -f NAME,DEVICE con show --active` (polled every `3 s`), and updates connected peer counts via `iw dev ap0 station dump` (`MyHotspot` / `MyHotspot (N)` in the tile subtitle).
   - On `enable()`, `ConcurrentHotspotExtension` places the `Hotspot` tile directly adjacent to `_wirelessToggle` (`set_child_above_sibling`). On GNOME Shell `50.x`, `_applyWifiPatch()` wraps `_wirelessToggle._shouldShowDevice` to hide `ap0` (preventing GNOME from collapsing tiles into `"2 connected"`) and restores it cleanly on `disable()`. On GNOME `45–49`, it safely skips this private patch while keeping the Quick Settings toggle and indicator functional.

3. **PolicyKit Integration** ([polkit/org.gnome.hotspot-helper.policy](polkit/org.gnome.hotspot-helper.policy))
   - Action `org.gnome.hotspot-helper` sets `<allow_active>yes</allow_active>`, `<allow_inactive>no</allow_inactive>`, and `<allow_any>no</allow_any>` for `/usr/local/bin/hotspot-helper`.

</details>

---

<a id="prerequisites"></a>

## 💻 Hardware &amp; Software Prerequisites

Your wireless adapter must support simultaneous **Managed + AP** interface combinations on a single radio (common on Intel AX200/AX201/AX210/AX211, MediaTek MT7921/MT7922, and Qualcomm Atheros chipsets):

```bash
iw list | grep -A 10 "valid interface combinations"
```

Verify that an entry permits both `managed` and `AP` with `total <= 2`:

```text
valid interface combinations:
    * #{ managed } <= 1, #{ AP } <= 1,
      total <= 2, #channels <= 1
```

*(`#channels <= 1` means both interfaces must share one channel, which `hotspot-helper` enforces automatically.)*

**System Packages Checked / Required:** `gnome-shell (>= 45)`, `network-manager` (`nmcli`), `iw`, `iproute2` (`ip`), `policykit-1 | polkitd` (`pkexec`), and `systemd` (`systemctl`).

---

<a id="quick-start"></a>

## 🚀 Installation &amp; Removal

### Option 1: Quick Install Script (Recommended)

```bash
git clone https://github.com/Nirajd071/gnome-concurrent-hotspot.git
cd gnome-concurrent-hotspot
./install.sh
```

Installs `/usr/local/bin/hotspot-helper` (`0755`), `/usr/share/polkit-1/actions/org.gnome.hotspot-helper.policy` (`0644`), `/etc/hotspot-toggle.conf` (`0600`, preserving any existing file), and copies the extension to `${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/concurrent-hotspot@local` before calling `gnome-extensions enable concurrent-hotspot@local`.

### Option 2: Build &amp; Install Debian Package (`.deb`)

```bash
git clone https://github.com/Nirajd071/gnome-concurrent-hotspot.git
cd gnome-concurrent-hotspot
./packaging/build-deb.sh
sudo dpkg -i dist/gnome-shell-extension-concurrent-hotspot_1.0.0_all.deb
```

Builds `dist/gnome-shell-extension-concurrent-hotspot_1.0.0_all.deb` (installing the extension system-wide under `/usr/share/gnome-shell/extensions/concurrent-hotspot@local`, seeding `/etc/hotspot-toggle.conf` via `postinst` if absent, and stopping active hotspots via `prerm` on removal).

> [!NOTE]
> **Wayland Session Reload:** After initial installation, log out and log back in (or restart your GNOME session) so GNOME Shell discovers `concurrent-hotspot@local`. If installing via `.deb`, run `gnome-extensions enable concurrent-hotspot@local` after logging back in.

### Uninstallation

```bash
./uninstall.sh          # Stops hotspot, removes ap0, extension, helper & polkit (preserves /etc/hotspot-toggle.conf)
./uninstall.sh --purge  # Also removes /etc/hotspot-toggle.conf
```

---

<a id="usage"></a>

## ⚙️ Configuration &amp; CLI Usage

Edit `/etc/hotspot-toggle.conf` (must remain owned by `root:root` with mode `0600`; template in [config/hotspot-toggle.conf.example](config/hotspot-toggle.conf.example)):

```bash
sudo nano /etc/hotspot-toggle.conf
```

```bash
SSID="MyHotspot"          # 1-32 bytes
PASS="ChangeMe12345"      # WPA2-PSK passphrase (8-63 characters)
BAND="bg"                 # Fallback band when station disconnected ('bg' = 2.4 GHz, 'a' = 5 GHz)
CHANNEL="6"               # Fallback channel when station disconnected
```

### CLI Testing &amp; Verification

```bash
# Inspect live hotspot status, band, channel, shared IP & connected client count
hotspot-helper status

# Start or stop via PolicyKit from an active desktop session
pkexec /usr/local/bin/hotspot-helper start
pkexec /usr/local/bin/hotspot-helper stop
```

Example active output:

```text
Status: active
Interface: ap0
SSID: MyHotspot
Band: a
Channel: 161
IP: 10.42.0.1
Connected clients: 1
```

<details>
<summary><b>🎛️ Configuration Keys, Helper Exit Codes &amp; GNOME Shell Log Inspection</b></summary>

**Configuration &amp; Environment Knobs**

| Key / Variable | Default | Validation / Behavior |
|---|---|---|
| `SSID` | `MyHotspot` | `1–32` bytes enforced by `hotspot-helper` |
| `PASS` | `ChangeMe12345` | `8–63` characters WPA2-PSK (`rsn` / `ccmp` / `pmf 1`) |
| `BAND` | `bg` | Fallback band (`bg` or `a`) when upstream station is offline or on `6 GHz` |
| `CHANNEL` | `6` | Fallback channel when upstream station is offline or on `6 GHz` |
| `HOTSPOT_CONF` | `/etc/hotspot-toggle.conf` | Optional env override for config file path (still requires UID `0` &amp; mode `0600`) |

**`hotspot-helper` Exit Codes**

| Code | Meaning |
|---:|---|
| `0` | Success (`start` active or idempotent, `stop` clean, `status` active) |
| `1` | Lock busy (`flock` 10 s timeout), bad config ownership/mode/length, missing STA, unsupported PHY, or NM failure |
| `2` | Invalid CLI arguments (expected `{start\|stop\|status}`) |
| `3` | `status` probed while hotspot is inactive (`Status: inactive`) |

**Extension Debug Logs**

```bash
journalctl -f /usr/bin/gnome-shell | grep concurrent-hotspot
```

</details>

---

<a id="structure"></a>

## 📁 Project Structure

<details>
<summary><b>🗂️ Expand Repository File Tree (`gnome-concurrent-hotspot/`)</b></summary>

```text
gnome-concurrent-hotspot/
├── LICENSE                                      # MIT license
├── README.md                                    # Project documentation
├── install.sh                                   # Dependency/PHY check & user + system installation script
├── uninstall.sh                                 # Clean teardown & removal (--purge removes /etc/hotspot-toggle.conf)
├── bin/
│   └── hotspot-helper                           # Privileged Bash backend (flock, channel sync, iw ap0 & nmcli shared AP)
├── config/
│   └── hotspot-toggle.conf.example              # Default SSID, PASS, BAND & CHANNEL template (0600 root-owned)
├── extension/
│   ├── extension.js                             # GNOME QuickSettings toggle, indicator, 30 s watchdog & GNOME 50 Wi-Fi filter
│   └── metadata.json                            # Extension manifest (concurrent-hotspot@local, shell-version 45..50, v5)
├── polkit/
│   └── org.gnome.hotspot-helper.policy          # PolicyKit action allowing active sessions passwordless helper calls
└── packaging/
    ├── build-deb.sh                             # Builds dist/gnome-shell-extension-concurrent-hotspot_1.0.0_all.deb
    └── DEBIAN/
        ├── control                              # Debian package metadata & runtime dependencies
        ├── postinst                             # Seeds /etc/hotspot-toggle.conf (0600) if missing
        └── prerm                                # Stops active hotspot before package removal or purge
```

</details>

---

## 📄 License

Distributed under the [MIT License](LICENSE).
