'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, screen } = require('electron');
const path = require('node:path');
const { appPath, serve, trusted } = require('./shell.cjs');
const { createPrinter } = require('./printer.cjs');

const name = 'Kovais Brew POS';
const home = 'kbc://app/';
const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
let win;
let jobs = 0;

protocol.registerSchemesAsPrivileged([{
  scheme: 'kbc',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

function bindPrinters() {
  const directory = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'bundle');
  const printer = isWindows && createPrinter(path.join(directory, 'raw-print.ps1'));
  for (const action of ['printers', 'print']) {
    ipcMain.handle('pos:' + action, async (event, job) => {
      if (!trusted(event, win) || !printer) return { ok: false, message: 'Direct USB requires the Windows app.' };
      if (action === 'print') jobs++;
      try {
        const value = await printer[action](job);
        return { ok: true, value };
      } catch (err) {
        return { ok: false, message: err.message || 'Check Printer settings.' };
      } finally {
        if (action === 'print') jobs--;
      }
    });
  }
}

function bringToFront() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function openTill() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const till = win = new BrowserWindow({
    title: name, width: Math.min(width, 1500), height: Math.min(height, 940),
    minWidth: Math.min(width, 720), minHeight: Math.min(height, 510),
    show: false, backgroundColor: '#103f34', autoHideMenuBar: true,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      devTools: !app.isPackaged, spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: ['--pos-version=' + app.getVersion()]
    }
  });
  const content = till.webContents;
  content.setWindowOpenHandler(() => ({ action: 'deny' }));
  content.on('will-navigate', (event, url) => {
    if (appPath(url) !== 'index.html') event.preventDefault();
  });
  content.on('will-attach-webview', event => event.preventDefault());
  content.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(till, {
      type: 'warning', buttons: ['Stay', 'Leave'], defaultId: 0, cancelId: 0,
      message: 'Leave this order?',
      detail: 'Unsaved changes will be lost. If a payment is being saved, wait for confirmation. You can hold an open order from Billing.'
    });
    if (choice === 1) event.preventDefault();
  });
  till.on('close', event => {
    if (!jobs) return;
    event.preventDefault();
    dialog.showMessageBox(till, { type: 'info', message: 'Please wait for the receipt to finish printing.' });
  });
  till.on('closed', () => { if (till === win) win = undefined; });
  till.once('ready-to-show', () => {
    if (width <= 1536 && !isMac) till.maximize();
    till.show();
  });
  content.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || till.isDestroyed()) return;
    const answer = dialog.showMessageBoxSync(till, {
      type: 'error', buttons: ['Reopen', 'Close'], cancelId: 1,
      message: 'The billing window stopped responding.',
      detail: 'Check Completed and Pending before repeating a sale or reprinting a receipt.'
    });
    if (answer === 0) content.reload(); else till.destroy();
  });
  till.loadURL(home).catch(() => {
    if (till.isDestroyed()) return;
    dialog.showErrorBox(name, 'The desktop files could not be opened. Reinstall the café app and try again.');
    till.destroy();
  });
}

function setMenu() {
  // Native editing, zoom and full-screen shortcuts also work with the Windows menu hidden.
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { role: 'togglefullscreen' },
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => { if (!jobs) win?.reload(); } }
    ] },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.dharstec.kovaisbrew.pos');
  app.on('second-instance', bringToFront);
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
  app.whenReady().then(() => {
    protocol.handle('kbc', serve(path.join(__dirname, 'bundle/ui')));
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_contents, permission, respond) => {
      respond(permission === 'fullscreen');
    });
    ses.on('will-download', (event, item, source) => {
      if (source !== win?.webContents || !item.getURL().startsWith('blob:kbc://app/') ||
          !item.getFilename().toLowerCase().endsWith('.csv')) event.preventDefault();
    });
    setMenu();
    bindPrinters();
    openTill();
    app.on('activate', () => win ? bringToFront() : openTill());
  }).catch(error => {
    dialog.showErrorBox(name, 'The desktop app could not start. ' + error.message);
    app.exit(1);
  });
}
