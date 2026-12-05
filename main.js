'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app, BrowserWindow, ipcMain, nativeImage, globalShortcut, clipboard, screen, dialog, Tray, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const { FightTracker } = require('./src/parser');
const { SessionStats } = require('./src/session');
const { tailLines } = require('./src/tail');
const { loadPortraits } = require('./src/portraits');
const { CLASSES } = require('./src/classes');
const { findWakfuFiles, searchRoots } = require('./src/logpath');
const { startHelper } = require('./src/winhelper');
const { ChatHistory } = require('./src/chatcopy');
const { colorId, readChatColors } = require('./src/chatcolors');

// Default locations (Ankama launcher), used when nothing better is found.
const DEFAULT_LOG = path.join(app.getPath('appData'), 'zaap', 'gamesLogs', 'wakfu', 'logs', 'wakfu_chat.log');
const DEFAULT_GUI_JAR = path.join(app.getPath('home'), 'AppData', 'Local', 'Ankama', 'Wakfu', 'contents', 'gui_jar', 'gui.jar');

// Global shortcuts (work while the game has focus) -> command sent to the page.
const SHORTCUTS = {
  'Control+Alt+W': 'toggle-visible',
  'Control+Alt+C': 'click-through',
  'Control+Alt+T': 'next-tab',
  'Control+Alt+R': 'reset',
};

// The app was called "Wakfu Meter": its data folder (settings, challenges,
// position, the page's storage) is taken over by the new name, then removed.
// Electron has already created the new folder, nearly empty, at this point.
(function takeOverOldData() {
  const dir = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'Wakfu Meter');
  if (!fs.existsSync(old)) return;
  try {
    for (const f of fs.readdirSync(old)) {
      if (f.endsWith('.json') || f === 'Local Storage') fs.cpSync(path.join(old, f), path.join(dir, f), { recursive: true });
    }
    fs.rmSync(old, { recursive: true, force: true });
  } catch {} // old app still running: tried again at the next launch
})();

// Small JSON files in the app's data folder.
function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), name), 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(name, value) {
  try {
    fs.writeFileSync(path.join(app.getPath('userData'), name), JSON.stringify(value));
  } catch {}
}

let win;
let status = null;
let portraits = {};
let live = false; // false while the logs already on disk are being read at launch
const settings = { launchWithWakfu: false, hideOutOfCombat: false, hideInBackground: false, ...readJson('settings.json', {}) };
const BOOLEAN_SETTINGS = ['launchWithWakfu', 'hideOutOfCombat', 'hideInBackground'];
// name -> { won, lost, by: { player: failures } }, kept across sessions
const challenges = readJson('challenges.json', {});
const tracker = new FightTracker();
const session = new SessionStats();
const chat = new ChatHistory();
tracker.onChallenge = (name, won, culprit) => {
  if (!live) return; // old log lines must not be counted again at each launch
  const c = (challenges[name] ||= { won: 0, lost: 0 });
  c[won ? 'won' : 'lost']++;
  if (!won) {
    c.by ||= {};
    const who = culprit || '?';
    c.by[who] = (c.by[who] || 0) + 1;
  }
  writeJson('challenges.json', challenges);
};

// Everything the overlay shows.
// Players' messages listed in the chat tab, in their channel's colour in the game.
const CHAT_SHOWN = 40; // per channel
let chatColors = {};
function chatView() {
  return chat.recent(CHAT_SHOWN).map((m) => ({ ...m, color: chatColors[colorId(m.channel)] || null }));
}
function view() {
  return { fight: tracker.snapshot(), cumul: tracker.cumulSnapshot(), session: session.snapshot(), challenges, chat: chatView() };
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

// Class portraits as data URLs, read from the local game install.
function loadPortraitUrls(guiJar) {
  try {
    const urls = {};
    for (const [key, { width, height, bgra }] of Object.entries(loadPortraits(guiJar))) {
      urls[key] = nativeImage.createFromBitmap(bgra, { width, height }).toDataURL();
    }
    return urls;
  } catch (err) {
    console.warn(`Portraits indisponibles (${guiJar}) : ${err.message}`);
    return {};
  }
}

function sendClasses() {
  send('classes', { classes: CLASSES, portraits, version: app.getVersion() });
}

// Where the game writes its logs depends on how it was installed: a file
// chosen by hand wins, else the newest one found on this PC. Without any,
// the search is retried until the game has written one.
async function locateWakfu() {
  const found = await findWakfuFiles(await searchRoots());
  const exists = (p) => p && fs.existsSync(p);
  const chosen = process.env.WAKFU_CHAT_LOG || (exists(settings.logPath) ? settings.logPath : null);
  return { chatLog: chosen || found.chatLog, guiJar: found.guiJar || DEFAULT_GUI_JAR };
}

// Window position, remembered between launches.
function savedPosition() {
  const pos = readJson('position.json', null);
  if (!pos) return {};
  const { x, y } = pos;
  // Ignore it if that spot is no longer on a screen (e.g. monitor unplugged).
  const area = screen.getDisplayMatching({ x, y, width: 50, height: 20 }).workArea;
  const visible = x >= area.x - 40 && y >= area.y - 10 && x < area.x + area.width - 40 && y < area.y + area.height - 20;
  return visible ? { x, y } : {};
}

function rememberPosition() {
  let timer = null;
  win.on('moved', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const [x, y] = win.getPosition();
      writeJson('position.json', { x, y });
    }, 500);
  });
}

function createWindow(show) {
  win = new BrowserWindow({
    ...savedPosition(),
    width: 260,
    height: 74,
    show,
    transparent: true,
    frame: false,
    resizable: false, // transparent windows can't be edge-resized on Windows; see the grip
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  // 'screen-saver' keeps it above the game in borderless/fullscreen-windowed mode.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  rememberPosition();
  win.webContents.on('did-finish-load', () => {
    sendClasses();
    send('settings', settings);
    send('fight', view());
    if (status) send('status', status);
  });
}

// Shown by hand (relaunch, tray icon, Ctrl+Alt+W): auto-hide leaves it on
// screen until the next fight starts or ends.
let shownByHand = false;
function showByHand() {
  shownByHand = true;
  win.showInactive();
}

function toggleVisible() {
  if (win.isVisible()) {
    shownByHand = false;
    win.hide();
  } else showByHand();
}

// Icon next to the clock: brings back the overlay once reduced.
let tray = null;
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Waktools');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Afficher / masquer (Ctrl+Alt+W)', click: toggleVisible },
      { type: 'separator' },
      { label: 'Quitter', click: () => app.quit() },
    ])
  );
  tray.on('click', toggleVisible);
}

function registerShortcuts() {
  for (const [accelerator, command] of Object.entries(SHORTCUTS)) {
    const ok = globalShortcut.register(accelerator, () => {
      if (command === 'toggle-visible') {
        toggleVisible();
      } else {
        send('command', command);
      }
    });
    if (!ok) console.warn(`Raccourci déjà utilisé par une autre application : ${accelerator}`);
  }
}

// --- "Launch with Wakfu": the app starts with Windows (hidden), shows up when
// the game runs and hides when it closes.
const STARTED_AT_LOGIN = process.argv.includes('--with-wakfu');

function applyLaunchSetting() {
  if (!app.isPackaged) return; // only the installed app can register itself
  app.setLoginItemSettings({ openAtLogin: settings.launchWithWakfu, args: ['--with-wakfu'] });
}

// Wakfu runs as javaw.exe with a window titled "<character> - WAKFU".
function isWakfuRunning() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/V', '/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq javaw.exe'], { windowsHide: true }, (err, out) => {
      resolve(!err && /WAKFU"\s*$/m.test(out));
    });
  });
}

let wakfuWasRunning = null;
async function watchWakfu() {
  if (settings.launchWithWakfu) {
    const running = await isWakfuRunning();
    if (running && wakfuWasRunning !== true) win.showInactive();
    if (!running && wakfuWasRunning === true) win.hide();
    wakfuWasRunning = running;
  } else {
    wakfuWasRunning = null;
  }
  setTimeout(watchWakfu, 5000);
}

// --- Auto-hide (optional): out of combat, and/or while another app than
// Wakfu is in front. Applied on changes only, so Ctrl+Alt+W still shows or
// hides the overlay by hand in between.
const AFTER_FIGHT = 30 * 1000; // time to read the results of a fight
let fightOn = false;
let wakfuInFront = true;
let afterFight = null;

function autoVisibility() {
  if (!win || win.isDestroyed()) return;
  const show = (!settings.hideOutOfCombat || fightOn) && (!settings.hideInBackground || wakfuInFront);
  if (show && !win.isVisible()) win.showInactive();
  if (!show && !shownByHand && win.isVisible()) win.hide();
}

// apply = false while reading the old logs at launch: only remember the state.
function trackFight(apply) {
  const on = !!tracker.fight && !tracker.ended;
  if (on === fightOn) return;
  fightOn = on;
  shownByHand = false;
  clearTimeout(afterFight);
  if (!apply) return;
  if (on) autoVisibility();
  // not while the overlay is in use (e.g. reading a player's detail)
  else afterFight = setTimeout(() => win?.isFocused() || autoVisibility(), AFTER_FIGHT);
}

// The Windows helper tells which window is in front, for "hide when Wakfu is
// in the background"; it runs only while that option is on.
let helper = null;
function updateHelper() {
  if (helper && !settings.hideInBackground) {
    helper.stop();
    helper = null;
  }
  if (!settings.hideInBackground || helper) return;
  helper = startHelper(app.getPath('userData'), {
    onForeground({ pid, title }) {
      // The overlay itself (clicked, or one of its dialogs) counts as the game.
      const front = /- WAKFU$/.test(title) || pid === process.pid;
      if (front === wakfuInFront) return;
      wakfuInFront = front;
      autoVisibility();
    },
    onExit() {
      helper = null;
      wakfuInFront = true;
    },
  });
}

// One overlay at a time: launching it again just shows the running one.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => win && showByHand());

function setStatus(s) {
  status = s;
  send('status', s);
}

// Reads the chat log (and the technical log next to it) as it grows.
function follow(chatLog) {
  chatColors = readChatColors(path.dirname(chatLog));
  // The game moves its log to .1, .2 every ~1 MB (often, during fights): the
  // chat messages still on screen may be in those older files.
  for (const old of [`${chatLog}.2`, `${chatLog}.1`]) {
    try {
      for (const line of fs.readFileSync(old, 'utf8').split(/\r?\n/)) chat.feed(line);
    } catch {}
  }
  tailLines(
    chatLog,
    (lines) => {
      let changed = false;
      for (const line of lines) {
        changed = tracker.feed(line) || changed;
        changed = session.feed(line) || changed;
        changed = chat.feed(line) || changed;
      }
      // The cumul and the session start at launch, not with the old fights
      // already in the log; only a fight still going on is shown.
      if (!live) {
        const now = new Date();
        tracker.forgetPast(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
        tracker.resetCumul();
        session.reset();
      }
      trackFight(live);
      live = true;
      if (changed) send('fight', view());
    },
    setStatus
  );
  // Optional: lists the fighters (and their class) of each fight; without it,
  // players and classes are inferred from the chat log alone.
  tailLines(
    path.join(path.dirname(chatLog), 'wakfu.log'),
    (lines) => {
      let changed = false;
      for (const line of lines) changed = tracker.feedTech(line) || changed;
      if (changed) send('fight', view());
    },
    () => {}
  );
}

function waitForLog(chatLog) {
  if (chatLog) return follow(chatLog);
  setStatus({ ok: false, path: null });
  setTimeout(async () => waitForLog((await locateWakfu()).chatLog), 10000);
}

app.whenReady().then(async () => {
  createWindow(!STARTED_AT_LOGIN); // at login, wait for Wakfu before showing up
  registerShortcuts();
  createTray();
  applyLaunchSetting();
  watchWakfu();
  updateHelper();
  // Installed app: look for a newer release on GitHub; it downloads in the
  // background and installs when the app quits (with a Windows notification).
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch((err) => console.warn(`Mise à jour impossible : ${err.message}`));
  }

  ipcMain.on('reset', () => {
    tracker.reset();
    send('fight', view());
  });
  ipcMain.on('reset-cumul', () => {
    tracker.resetCumul();
    send('fight', view());
  });
  ipcMain.on('reset-session', () => {
    session.reset();
    send('fight', view());
  });
  ipcMain.on('reset-challenges', () => {
    for (const name of Object.keys(challenges)) delete challenges[name];
    writeJson('challenges.json', challenges);
    send('fight', view());
  });
  ipcMain.on('set-setting', (_e, key, on) => {
    if (!BOOLEAN_SETTINGS.includes(key)) return;
    settings[key] = !!on;
    writeJson('settings.json', settings);
    applyLaunchSetting();
    updateHelper();
    send('settings', settings);
  });
  // The log file chosen by hand; the app restarts to read it from scratch.
  ipcMain.on('choose-log', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Choisir le log de chat de Wakfu (wakfu_chat.log)',
      defaultPath: status?.path || DEFAULT_LOG,
      filters: [{ name: 'Log de chat Wakfu', extensions: ['log'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths[0]) return;
    settings.logPath = filePaths[0];
    writeJson('settings.json', settings);
    app.relaunch();
    app.exit(0);
  });
  ipcMain.on('copy', (_e, text) => clipboard.writeText(String(text)));
  // Click-through: the page asks to ignore mouse events except over its
  // interactive parts; 'forward' keeps mouse moves coming to detect those.
  ipcMain.on('ignore-mouse', (_e, ignore) => {
    if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!!ignore, { forward: true });
  });
  ipcMain.on('close', () => app.quit());
  ipcMain.on('minimize', () => {
    shownByHand = false;
    win.hide();
  }); // still running, back with the tray icon or Ctrl+Alt+W
  // The page scales its content and asks for the matching window size.
  ipcMain.on('fit', (_e, { width, height }) => {
    if (!win || win.isDestroyed()) return;
    const [w, h] = win.getContentSize();
    if (w !== width || h !== height) win.setContentSize(Math.max(40, width), Math.max(20, height));
  });

  const { chatLog, guiJar } = await locateWakfu();
  portraits = loadPortraitUrls(guiJar);
  sendClasses();
  waitForLog(chatLog);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  helper?.stop();
});
app.on('window-all-closed', () => app.quit());
