package com.suvarnatimes.pocketpass;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiInputPort;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "PocketMidi")
public class PocketMidiPlugin extends Plugin {
    private static final UUID BLE_MIDI_SERVICE_UUID = UUID.fromString("03b80e5a-ede8-4b33-a751-6ce34ec4c700");

    private MidiManager midiManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<Integer, MidiDevice> openedDevices = new ConcurrentHashMap<>();
    private final Map<Integer, MidiOutputPort> openOutputPorts = new ConcurrentHashMap<>();
    private final Map<Integer, MidiInputPort> openInputPorts = new ConcurrentHashMap<>();
    private boolean initialized = false;

    @PluginMethod
    public void initialize(PluginCall call) {
        if (!getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_MIDI)) {
            JSObject ret = new JSObject();
            ret.put("available", false);
            ret.put("devices", new JSArray());
            call.resolve(ret);
            return;
        }

        midiManager = (MidiManager) getContext().getSystemService(Context.MIDI_SERVICE);
        if (midiManager == null) {
            JSObject ret = new JSObject();
            ret.put("available", false);
            ret.put("devices", new JSArray());
            call.resolve(ret);
            return;
        }

        if (!initialized) {
            initialized = true;
            midiManager.registerDeviceCallback(new MidiManager.DeviceCallback() {
                @Override
                public void onDeviceAdded(MidiDeviceInfo device) {
                    openMidiDevice(device);
                    emitDevicesChanged();
                }

                @Override
                public void onDeviceRemoved(MidiDeviceInfo device) {
                    closeMidiDevice(device.getId());
                    emitDevicesChanged();
                }
            }, mainHandler);

            MidiDeviceInfo[] infos = midiManager.getDevices();
            if (infos != null) {
                for (MidiDeviceInfo info : infos) {
                    openMidiDevice(info);
                }
            }
        }

        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("devices", buildDevicesArray());
        call.resolve(ret);
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void scanBluetoothMidi(PluginCall call) {
        if (midiManager == null) {
            call.reject("MIDI service not initialized");
            return;
        }
        BluetoothManager btMgr = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = btMgr != null ? btMgr.getAdapter() : null;
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth is disabled or unavailable");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED
                    || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                getActivity().requestPermissions(
                        new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT},
                        4102
                );
                call.reject("Please grant Bluetooth permission and tap Connect again");
                return;
            }
        }

        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            call.reject("BLE Scanner unavailable");
            return;
        }

        ScanFilter filter = new ScanFilter.Builder()
                .setServiceUuid(new ParcelUuid(BLE_MIDI_SERVICE_UUID))
                .build();
        ScanSettings settings = new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .build();

        final ScanCallback scanCallback = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                BluetoothDevice btDevice = result.getDevice();
                if (btDevice != null) {
                    scanner.stopScan(this);
                    midiManager.openBluetoothDevice(btDevice, device -> {
                        if (device != null) {
                            attachDevicePorts(device);
                            emitDevicesChanged();
                        }
                    }, mainHandler);
                }
            }
        };

        scanner.startScan(Collections.singletonList(filter), settings, scanCallback);
        mainHandler.postDelayed(() -> {
            try {
                scanner.stopScan(scanCallback);
            } catch (Exception ignored) {
            }
        }, 8000);

        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("devices", buildDevicesArray());
        call.resolve(ret);
    }

    @PluginMethod
    public void sendMidi(PluginCall call) {
        JSArray arr = call.getArray("bytes");
        if (arr == null || arr.length() == 0) {
            call.resolve();
            return;
        }
        byte[] data = new byte[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            data[i] = (byte) (arr.optInt(i) & 0xFF);
        }
        for (MidiInputPort port : openInputPorts.values()) {
            try {
                port.send(data, 0, data.length);
            } catch (IOException ignored) {
            }
        }
        call.resolve();
    }

    private void openMidiDevice(MidiDeviceInfo info) {
        if (midiManager == null || openedDevices.containsKey(info.getId())) return;
        midiManager.openDevice(info, device -> {
            if (device != null) {
                attachDevicePorts(device);
                emitDevicesChanged();
            }
        }, mainHandler);
    }

    private void attachDevicePorts(MidiDevice device) {
        MidiDeviceInfo info = device.getInfo();
        int id = info.getId();
        openedDevices.put(id, device);
        final String devName = getDeviceDisplayName(info);

        if (info.getOutputPortCount() > 0 && !openOutputPorts.containsKey(id)) {
            MidiOutputPort outPort = device.openOutputPort(0);
            if (outPort != null) {
                openOutputPorts.put(id, outPort);
                outPort.connect(new MidiReceiver() {
                    @Override
                    public void onSend(byte[] msg, int offset, int count, long timestamp) {
                        JSArray bytes = new JSArray();
                        for (int i = 0; i < count; i++) {
                            bytes.put(msg[offset + i] & 0xFF);
                        }
                        JSObject payload = new JSObject();
                        payload.put("bytes", bytes);
                        payload.put("deviceName", devName);
                        notifyListeners("midiMessage", payload);
                    }
                });
            }
        }

        if (info.getInputPortCount() > 0 && !openInputPorts.containsKey(id)) {
            MidiInputPort inPort = device.openInputPort(0);
            if (inPort != null) {
                openInputPorts.put(id, inPort);
            }
        }
    }

    private void closeMidiDevice(int id) {
        MidiOutputPort out = openOutputPorts.remove(id);
        if (out != null) {
            try {
                out.close();
            } catch (IOException ignored) {
            }
        }
        MidiInputPort in = openInputPorts.remove(id);
        if (in != null) {
            try {
                in.close();
            } catch (IOException ignored) {
            }
        }
        MidiDevice dev = openedDevices.remove(id);
        if (dev != null) {
            try {
                dev.close();
            } catch (IOException ignored) {
            }
        }
    }

    private String getDeviceDisplayName(MidiDeviceInfo info) {
        Bundle props = info.getProperties();
        String name = props != null ? props.getString(MidiDeviceInfo.PROPERTY_NAME) : null;
        if (name == null || name.isEmpty()) {
            name = props != null ? props.getString(MidiDeviceInfo.PROPERTY_PRODUCT) : null;
        }
        return name != null && !name.isEmpty() ? name : ("Android MIDI #" + info.getId());
    }

    private JSArray buildDevicesArray() {
        JSArray arr = new JSArray();
        if (midiManager == null) return arr;
        MidiDeviceInfo[] infos = midiManager.getDevices();
        if (infos == null) return arr;

        for (MidiDeviceInfo info : infos) {
            Bundle props = info.getProperties();
            String manufacturer = props != null ? props.getString(MidiDeviceInfo.PROPERTY_MANUFACTURER, "Android") : "Android";
            String transport = info.getType() == MidiDeviceInfo.TYPE_BLUETOOTH
                    ? "bluetooth"
                    : info.getType() == MidiDeviceInfo.TYPE_USB ? "usb" : "android-native";

            JSObject obj = new JSObject();
            obj.put("id", String.valueOf(info.getId()));
            obj.put("name", getDeviceDisplayName(info));
            obj.put("manufacturer", manufacturer);
            obj.put("transport", transport);
            obj.put("state", "connected");
            arr.put(obj);
        }
        return arr;
    }

    private void emitDevicesChanged() {
        JSObject data = new JSObject();
        data.put("devices", buildDevicesArray());
        notifyListeners("devicesChanged", data);
    }
}
