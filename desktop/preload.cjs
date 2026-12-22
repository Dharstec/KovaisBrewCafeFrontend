'use strict';
const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame) {
  const version = process.argv.find(value => value.startsWith('--pos-version='))?.split('=')[1];
  async function call(channel, job) {
    const result = await ipcRenderer.invoke(channel, job);
    if (!result.ok) throw new Error(result.message);
    return result.value;
  }
  contextBridge.exposeInMainWorld('cafeDesktop', {
    platform: process.platform, version,
    printers: () => call('pos:printers'),
    print: job => call('pos:print', job)
  });
}
