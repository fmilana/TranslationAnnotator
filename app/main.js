const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const page = path.join(__dirname, 'index.html');
const cache = path.join(__dirname, 'data', 'cache');
const models = ['gpt', 'claude', 'gemini'];
const translators = ['knight', 'behn', 'glanvill'];
const tags = ['IIM', 'LS', 'NCE', 'RW', 'SC', 'UP'];
let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1100, minHeight: 700,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  const contents = mainWindow.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
  mainWindow.loadFile(page);
}

function checkSender(event) {
  if (event.sender !== mainWindow.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== pathToFileURL(page).href) {
    throw new Error('Unexpected viewer');
  }
}

ipcMain.handle('read-data', async (event, translator, tag, model) => {
  checkSender(event);
  if (!translators.includes(translator) || !tags.includes(tag) || !models.includes(model)) {
    throw new Error('Invalid comparison');
  }
  return JSON.parse(await fs.readFile(path.join(cache, model, translator + '_' + tag + '.json'), 'utf8'));
});

ipcMain.handle('save-files', async event => {
  checkSender(event);
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'], title: 'Select Save Location'
  });
  if (canceled) return;
  const destination = path.join(filePaths[0], 'Translation Annotator Results');
  // Never overwrite an earlier research export.
  await fs.mkdir(destination);
  const names = ['fontenelle', ...translators.flatMap(t => tags.map(tag => t + '_' + tag))];
  for (const model of models) {
    for (const ext of ['xml', 'txt']) {
      const folder = path.join(model, ext);
      await fs.mkdir(path.join(destination, folder), { recursive: true });
      for (const name of names) {
        const file = path.join(folder, name + '.' + ext);
        await fs.copyFile(path.join(cache, 'extracted', file), path.join(destination, file));
      }
    }
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
