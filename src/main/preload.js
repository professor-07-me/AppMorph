'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CALLS = ['pickZip', 'analyze', 'check', 'build', 'cancel', 'stats', 'history', 'readLog', 'removeBuild', 'outputs', 'reveal', 'saveCopy', 'repair', 'copy', 'catalog', 'getSettings', 'setSettings', 'pickOutputDir', 'toolchain', 'installToolchain'];
const EVENTS = ['analyze-progress', 'build-progress', 'build-log'];

const api = Object.fromEntries(CALLS.map((c) => [c, (arg) => ipcRenderer.invoke(c, arg)]));
api.on = (channel, fn) => { if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data)); };
api.pathFor = (file) => webUtils.getPathForFile(file);
contextBridge.exposeInMainWorld('appmorph', api);
