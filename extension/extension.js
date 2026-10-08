import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const HELPER_PATH = '/usr/local/bin/hotspot-helper';
const LOG_PREFIX = '[concurrent-hotspot]';
const TIMEOUT_SECONDS = 30;
const HOTSPOT_IFACE = 'ap0';
const HOTSPOT_CON_NAME = 'hotspot-ap';

const HotspotToggle = GObject.registerClass(
class HotspotToggle extends QuickSettings.QuickToggle {
    _init(indicator) {
        super._init({
            title: 'Hotspot',
            icon_name: 'network-wireless-hotspot-symbolic',
            toggle_mode: false, // We control checked state manually based on backend
        });

        this._indicator = indicator;
        this._isActive = false;
        this._busy = false;
        this._helperCancellable = null;
        this._watchdogId = null;
        this._resetSubtitleId = null;

        this.subtitle = 'Off';
        this.checked = false;

        this.connect('clicked', () => this._onClicked());
    }

    _onClicked() {
        if (this._busy)
            return;

        const action = this._isActive ? 'stop' : 'start';
        const busyText = this._isActive ? 'Stopping…' : 'Starting…';

        console.log(`${LOG_PREFIX} User clicked tile. Initiating action: ${action}`);
        this._busy = true;
        this.reactive = false;
        this.subtitle = busyText;

        if (this._resetSubtitleId) {
            GLib.source_remove(this._resetSubtitleId);
            this._resetSubtitleId = null;
        }

        this._runHelper(action, (success, errorMsg, exitCode) => {
            console.log(`${LOG_PREFIX} Action '${action}' completed: success=${success}, exitCode=${exitCode}`);
            this._busy = false;
            this.reactive = true;

            if (success) {
                this._isActive = (action === 'start');
                this.checked = this._isActive;
                this._indicator.updateIcon(this._isActive);
                if (this._isActive) {
                    this.subtitle = 'MyHotspot';
                    this._queryClientsAsync();
                } else {
                    this.subtitle = 'Off';
                }
            } else {
                this.checked = this._isActive;
                this._indicator.updateIcon(this._isActive);

                if (exitCode === 126 || exitCode === 127) {
                    // Authorization dismissed by user
                    console.log(`${LOG_PREFIX} Authorization was cancelled.`);
                    this._syncRealState();
                } else {
                    const failureSummary = (action === 'start') ? 'Failed to start Hotspot' : 'Failed to stop Hotspot';
                    console.warn(`${LOG_PREFIX} ${failureSummary}: ${errorMsg}`);
                    this.subtitle = 'Failed';
                    Main.notify(failureSummary, errorMsg || 'An unknown error occurred');

                    // Reset subtitle back to actual state after 3 seconds
                    this._resetSubtitleId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
                        this._resetSubtitleId = null;
                        this._syncRealState();
                        return GLib.SOURCE_REMOVE;
                    });
                }
            }
        });
    }

    _runHelper(action, callback) {
        let finished = false;
        this._helperCancellable = new Gio.Cancellable();

        const finish = (success, errorMsg, exitCode) => {
            if (finished)
                return;
            finished = true;

            if (this._watchdogId) {
                GLib.source_remove(this._watchdogId);
                this._watchdogId = null;
            }
            this._helperCancellable = null;

            try {
                callback(success, errorMsg, exitCode);
            } catch (err) {
                console.error(`${LOG_PREFIX} Error in helper completion callback:`, err);
                this._busy = false;
                this.reactive = true;
            }
        };

        // 30-second watchdog timer: ensures tile NEVER gets permanently stuck
        this._watchdogId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIMEOUT_SECONDS, () => {
            console.warn(`${LOG_PREFIX} Watchdog triggered: helper timed out after ${TIMEOUT_SECONDS}s.`);
            if (this._helperCancellable) {
                this._helperCancellable.cancel();
            }
            finish(false, 'Operation timed out after 30 seconds', -1);
            return GLib.SOURCE_REMOVE;
        });

        try {
            console.log(`${LOG_PREFIX} Executing pkexec ${HELPER_PATH} ${action}`);
            const proc = Gio.Subprocess.new(
                ['pkexec', HELPER_PATH, action],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );

            proc.communicate_utf8_async(null, this._helperCancellable, (p, res) => {
                try {
                    const [, stdout, stderr] = p.communicate_utf8_finish(res);
                    const exitStatus = p.get_exit_status();
                    const success = p.get_successful();
                    const errMsg = (stderr || stdout || 'Command failed').trim();
                    finish(success, errMsg, exitStatus);
                } catch (e) {
                    if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                        console.log(`${LOG_PREFIX} Helper subprocess cancelled.`);
                    } else {
                        console.error(`${LOG_PREFIX} Subprocess communicate error:`, e);
                        finish(false, e.message, -1);
                    }
                }
            });
        } catch (e) {
            console.error(`${LOG_PREFIX} Failed to launch subprocess:`, e);
            finish(false, e.message, -1);
        }
    }

    updateState(isHotspotActive) {
        if (this._busy)
            return;

        this._isActive = isHotspotActive;
        this.checked = isHotspotActive;

        if (isHotspotActive) {
            this._queryClientsAsync();
        } else {
            this.subtitle = 'Off';
        }
    }

    _syncRealState() {
        if (this._isActive) {
            this.checked = true;
            this.subtitle = 'MyHotspot';
            this._queryClientsAsync();
        } else {
            this.checked = false;
            this.subtitle = 'Off';
        }
    }

    _queryClientsAsync() {
        try {
            const proc = Gio.Subprocess.new(
                ['iw', 'dev', HOTSPOT_IFACE, 'station', 'dump'],
                Gio.SubprocessFlags.STDOUT_PIPE
            );

            proc.communicate_utf8_async(null, null, (p, res) => {
                try {
                    const [, stdout] = p.communicate_utf8_finish(res);
                    const count = (stdout ? (stdout.match(/^Station\s/gm) || []).length : 0);
                    if (this._isActive && !this._busy) {
                        this.subtitle = count > 0 ? `MyHotspot (${count})` : 'MyHotspot';
                    }
                } catch {
                    if (this._isActive && !this._busy)
                        this.subtitle = 'MyHotspot';
                }
            });
        } catch {
            if (this._isActive && !this._busy)
                this.subtitle = 'MyHotspot';
        }
    }

    destroy() {
        if (this._watchdogId) {
            GLib.source_remove(this._watchdogId);
            this._watchdogId = null;
        }

        if (this._resetSubtitleId) {
            GLib.source_remove(this._resetSubtitleId);
            this._resetSubtitleId = null;
        }

        if (this._helperCancellable) {
            this._helperCancellable.cancel();
            this._helperCancellable = null;
        }

        super.destroy();
    }
});

const HotspotIndicator = GObject.registerClass(
class HotspotIndicator extends QuickSettings.SystemIndicator {
    _init() {
        super._init();

        // 1. Small top-panel indicator icon (visible ONLY when hotspot is active)
        this._indicatorIcon = this._addIndicator();
        this._indicatorIcon.icon_name = 'network-wireless-hotspot-symbolic';
        this._indicatorIcon.visible = false;

        // 2. Quick Settings Toggle tile
        this._toggle = new HotspotToggle(this);
        this.quickSettingsItems.push(this._toggle);

        this._pollTimerId = null;
        this._startPolling();
    }

    updateIcon(isActive) {
        this._indicatorIcon.visible = isActive;
    }

    _startPolling() {
        this._checkStatus();

        // Periodic background poll strictly for ap0 / hotspot-ap
        this._pollTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
            this._checkStatus();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _checkStatus() {
        if (this._toggle._busy)
            return;

        try {
            const proc = Gio.Subprocess.new(
                ['nmcli', '-t', '-f', 'NAME,DEVICE', 'con', 'show', '--active'],
                Gio.SubprocessFlags.STDOUT_PIPE
            );

            proc.communicate_utf8_async(null, null, (p, res) => {
                try {
                    const [, stdout] = p.communicate_utf8_finish(res);
                    const out = stdout || '';
                    const isHotspotActive = out.includes(HOTSPOT_CON_NAME) || out.includes(HOTSPOT_IFACE);

                    this.updateIcon(isHotspotActive);
                    this._toggle.updateState(isHotspotActive);
                } catch {
                    // Ignore transient errors
                }
            });
        } catch {
            // Ignore
        }
    }

    destroy() {
        if (this._pollTimerId) {
            GLib.source_remove(this._pollTimerId);
            this._pollTimerId = null;
        }

        if (this._toggle) {
            this._toggle.destroy();
            this._toggle = null;
        }

        super.destroy();
    }
});

export default class ConcurrentHotspotExtension extends Extension {
    enable() {
        console.log(`${LOG_PREFIX} Enabling Quick Settings Hotspot tile extension...`);

        this._indicator = new HotspotIndicator();
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);

        this._setupTimerId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._setupTimerId = null;

            // 1. Guarded tile positioning directly next to Wi-Fi tile
            try {
                const wifiToggle = Main.panel.statusArea.quickSettings._network?._wirelessToggle;
                if (wifiToggle && this._indicator?._toggle) {
                    const grid = this._indicator._toggle.get_parent();
                    if (grid && typeof grid.set_child_above_sibling === 'function') {
                        grid.set_child_above_sibling(this._indicator._toggle, wifiToggle);
                        console.log(`${LOG_PREFIX} Positioned Hotspot tile directly next to Wi-Fi tile.`);
                    }
                } else {
                    console.log(`${LOG_PREFIX} Wi-Fi toggle not found; keeping default grid position.`);
                }
            } catch (e) {
                console.log(`${LOG_PREFIX} Exception during tile positioning (using default placement):`, e);
            }

            // 2. Guarded Option B narrow Wi-Fi filter
            this._applyWifiPatch();

            return GLib.SOURCE_REMOVE;
        });
    }

    _applyWifiPatch() {
        try {
            const majorVersion = parseInt((Config.PACKAGE_VERSION || '').split('.')[0], 10);
            if (majorVersion !== 50) {
                console.log(`${LOG_PREFIX} GNOME Shell version (${Config.PACKAGE_VERSION}) is not 50.x; skipping Wi-Fi tile filtering patch.`);
                return;
            }

            const wifiToggle = Main.panel.statusArea.quickSettings._network?._wirelessToggle;
            if (!wifiToggle ||
                typeof wifiToggle._shouldShowDevice !== 'function' ||
                typeof wifiToggle._syncDeviceItem !== 'function' ||
                !(wifiToggle._nmDevices instanceof Set)) {
                console.log(`${LOG_PREFIX} Private Wi-Fi toggle structures not found or mismatched; skipping Wi-Fi filtering patch.`);
                return;
            }

            this._wifiToggle = wifiToggle;
            this._origShouldShowDevice = wifiToggle._shouldShowDevice;

            const origFunc = this._origShouldShowDevice;
            wifiToggle._shouldShowDevice = function (device) {
                try {
                    const iface = device.get_iface?.() || device.interface;
                    if (iface === HOTSPOT_IFACE)
                        return false;
                } catch {
                    // Fall through to original
                }
                return origFunc.call(this, device);
            };

            // Trigger resync for ap0 so it is immediately removed from wifiToggle._items
            for (const dev of wifiToggle._nmDevices) {
                try {
                    const iface = dev.get_iface?.() || dev.interface;
                    if (iface === HOTSPOT_IFACE) {
                        wifiToggle._syncDeviceItem(dev);
                    }
                } catch {
                    // Ignore
                }
            }

            console.log(`${LOG_PREFIX} Narrow Wi-Fi tile filtering patch applied successfully.`);
        } catch (e) {
            console.warn(`${LOG_PREFIX} Exception while applying Wi-Fi filtering patch:`, e);
        }
    }

    _removeWifiPatch() {
        try {
            if (this._wifiToggle && this._origShouldShowDevice) {
                this._wifiToggle._shouldShowDevice = this._origShouldShowDevice;
                this._origShouldShowDevice = null;

                // Trigger resync for ap0 so it is re-added back to wifiToggle._items
                for (const dev of this._wifiToggle._nmDevices) {
                    try {
                        const iface = dev.get_iface?.() || dev.interface;
                        if (iface === HOTSPOT_IFACE) {
                            this._wifiToggle._syncDeviceItem(dev);
                        }
                    } catch {
                        // Ignore
                    }
                }
                this._wifiToggle = null;
                console.log(`${LOG_PREFIX} Narrow Wi-Fi tile filtering patch removed cleanly.`);
            }
        } catch (e) {
            console.warn(`${LOG_PREFIX} Exception while removing Wi-Fi filtering patch:`, e);
        }
    }

    disable() {
        console.log(`${LOG_PREFIX} Disabling Quick Settings Hotspot tile extension...`);
        if (this._setupTimerId) {
            GLib.source_remove(this._setupTimerId);
            this._setupTimerId = null;
        }

        this._removeWifiPatch();

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
