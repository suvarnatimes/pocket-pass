const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('pocketPassDesktop', {
  platform: process.platform,
  arch: process.arch,
  isDesktop: true,
});
