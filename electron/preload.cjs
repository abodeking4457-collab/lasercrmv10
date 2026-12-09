'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const modeArg = process.argv.find((arg) => arg.startsWith('--laser-mode='));
const mode = modeArg ? modeArg.split('=')[1] : undefined;

const portArg = process.argv.find((arg) => arg.startsWith('--laser-server-port='));
const serverPort = portArg ? Number(portArg.split('=')[1]) || 3000 : 3000;

contextBridge.exposeInMainWorld('desktopApp', {
  mode: mode === 'admin' || mode === 'employee' ? mode : undefined,
  isElectron: true,
  platform: process.platform,
  serverPort,
  getServerInfo: () => ipcRenderer.invoke('desktop:get-server-info'),
  printHtml: (payload) => ipcRenderer.invoke('desktop:print-html', payload),
});
