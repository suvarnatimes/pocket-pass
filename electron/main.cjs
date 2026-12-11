const { app, BrowserWindow, session } = require('electron');
const path = require('path');

// Low-latency live audio & hardware MIDI flags
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'WebMidi,WebBluetooth');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#090c12',
    title: 'PocketPass — Live MIDI Octapad Studio',
    icon: path.join(__dirname, '../build/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Grant MIDI, SysEx, and Audio Capture permissions cleanly for live hardware
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (
      permission === 'midi' ||
      permission === 'midiSysex' ||
      permission === 'media' ||
      permission === 'audioCapture'
    ) {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return (
      permission === 'midi' ||
      permission === 'midiSysex' ||
      permission === 'media' ||
      permission === 'audioCapture'
    );
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
