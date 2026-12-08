// Codexus Vector desktop shell for Windows, macOS and Linux (Electron).
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const isMac = process.platform === 'darwin';
let mainWindow = null;
let pendingFile = null;

function fileFromArgs(argv) {
  return argv.slice(1).find((a) => /\.(cxv|svg)$/i.test(a) && fs.existsSync(a)) || null;
}

function sendOpenFile(filePath) {
  if (!filePath) return;
  if (!mainWindow || mainWindow.webContents.isLoading()) { pendingFile = filePath; return; }
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    mainWindow.webContents.send('codexus:open-file', { name: path.basename(filePath), content });
  } catch (err) {
    dialog.showErrorBox('Codexus Vector', `Could not open ${filePath}\n${err.message}`);
  }
}

function send(cmd) {
  if (mainWindow) mainWindow.webContents.send('codexus:command', cmd);
}

function buildMenu() {
  const mod = 'CmdOrCtrl';
  const template = [
    ...(isMac ? [{ role: 'appMenu', label: 'Codexus Vector' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Document…', accelerator: `${mod}+N`, registerAccelerator: false, click: () => send('file.new') },
        { label: 'Open…', accelerator: `${mod}+O`, registerAccelerator: false, click: () => send('file.open') },
        { label: 'Open Sample Artwork', click: () => send('file.sample') },
        { type: 'separator' },
        { label: 'Save', accelerator: `${mod}+S`, registerAccelerator: false, click: () => send('file.save') },
        { label: 'Save As…', accelerator: `${mod}+Shift+S`, registerAccelerator: false, click: () => send('file.saveAs') },
        { type: 'separator' },
        { label: 'Place Image…', accelerator: `${mod}+Shift+P`, registerAccelerator: false, click: () => send('file.place') },
        { label: 'Export…', accelerator: `${mod}+E`, registerAccelerator: false, click: () => send('file.export') },
        { type: 'separator' },
        { label: 'Document Setup…', click: () => send('file.setup') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: `${mod}+Z`, registerAccelerator: false, click: () => send('edit.undo') },
        { label: 'Redo', accelerator: `${mod}+Shift+Z`, registerAccelerator: false, click: () => send('edit.redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { label: 'Duplicate', accelerator: `${mod}+D`, registerAccelerator: false, click: () => send('edit.duplicate') },
        { type: 'separator' },
        { label: 'Select All', accelerator: `${mod}+A`, registerAccelerator: false, click: () => send('edit.selectAll') },
        { label: 'Command Palette', accelerator: `${mod}+K`, registerAccelerator: false, click: () => send('view.palette') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: `${mod}+=`, registerAccelerator: false, click: () => send('view.zoomIn') },
        { label: 'Zoom Out', accelerator: `${mod}+-`, registerAccelerator: false, click: () => send('view.zoomOut') },
        { label: 'Fit Artboard', accelerator: `${mod}+0`, registerAccelerator: false, click: () => send('view.fit') },
        { label: 'Actual Size', accelerator: `${mod}+1`, registerAccelerator: false, click: () => send('view.actual') },
        { type: 'separator' },
        { label: 'Toggle Theme', click: () => send('view.theme') },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])
      ]
    },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        { label: 'Keyboard Shortcuts', click: () => send('help.shortcuts') },
        { label: 'Codexus Vector on GitHub', click: () => shell.openExternal('https://github.com/CodexusTechnologies/Codexus-Vector') },
        { label: 'About Codexus Vector', click: () => send('help.about') }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Codexus Vector',
    backgroundColor: '#14162a',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingFile) { const f = pendingFile; pendingFile = null; sendOpenFile(f); }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
    sendOpenFile(fileFromArgs(argv));
  });
  app.on('open-file', (e, filePath) => { e.preventDefault(); sendOpenFile(filePath); });
  app.whenReady().then(() => {
    app.setAppUserModelId('com.codexus.vector');
    buildMenu();
    createWindow();
    pendingFile = pendingFile || fileFromArgs(process.argv);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}

ipcMain.handle('codexus:version', () => app.getVersion());
