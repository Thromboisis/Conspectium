const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const GITHUB_REPO = 'Thromboisis/Conspectium';
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

let adminWindow = null;
let tray = null;
let serverHandle = null;
let isQuitting = false;
let currentEnvPath = '';
let desktopPrefs = {
  prefsVersion: 2,
  minimizeToTray: true,
  openBrowserOnStartup: false,
  startOnLogin: false,
  allowExternalAccess: false,
};
function formatDisplayVersion(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  if (/^\d+\.\d+\.0$/.test(cleaned)) {
    return cleaned.slice(0, -2);
  }
  return cleaned || '1.0';
}

function getAppDisplayVersion() {
  const pkgVersion = formatDisplayVersion(app.getVersion());
  try {
    const versionFile = path.join(app.getAppPath(), 'VERSION');
    if (fs.existsSync(versionFile)) {
      const text = fs.readFileSync(versionFile, 'utf8').trim().replace(/^v/i, '');
      if (/^\d+\.\d+(\.\d+)?$/.test(text)) {
        return isNewerVersion(pkgVersion, text) ? pkgVersion : formatDisplayVersion(text);
      }
    }
  } catch {
    // fall back to package.json version
  }
  return pkgVersion;
}

function canUseAutoUpdater() {
  if (!autoUpdater || !app.isPackaged) return false;
  if (process.platform === 'win32') {
    // NSIS installs support in-place delta updates; portable .exe falls back to GitHub Releases
    return !process.env.PORTABLE_EXECUTABLE_FILE;
  }
  if (process.platform === 'linux') {
    // AppImage supports in-place delta updates; .deb is managed by system package manager
    return Boolean(process.env.APPIMAGE);
  }
  // Unsigned macOS builds cannot use Squirrel.Mac in-place replacement; use GitHub Releases download
  return false;
}

let updateState = {
  checking: false,
  status: 'idle', // 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded'
  canInstallInPlace: false,
  currentVersion: getAppDisplayVersion(),
  latestVersion: null,
  updateAvailable: false,
  downloadPercent: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  bytesPerSecond: 0,
  releaseUrl: RELEASES_PAGE_URL,
  checkedAt: null,
  lastCheckManual: false,
  error: null,
};

let autoUpdaterInitialized = false;
let lastProgressNotifyAt = 0;

function parseVersionParts(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
  return cleaned.split('.').map((n) => {
    const num = Number.parseInt(n, 10);
    return Number.isFinite(num) ? num : 0;
  });
}

function isNewerVersion(candidate, current) {
  const a = parseVersionParts(candidate);
  const b = parseVersionParts(current);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

function sanitizeReleaseUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'github.com' &&
      parsed.pathname.toLowerCase().startsWith(`/${GITHUB_REPO.toLowerCase()}/releases`)
    ) {
      return parsed.href;
    }
  } catch {
    // fall back to canonical releases URL
  }
  return RELEASES_PAGE_URL;
}

function initAutoUpdater() {
  if (autoUpdaterInitialized || !canUseAutoUpdater()) return;
  autoUpdaterInitialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    updateState = {
      ...updateState,
      checking: true,
      status: 'checking',
      error: null,
    };
    notifyAdminRefresh();
  });

  autoUpdater.on('update-available', (info) => {
    const currentVersion = getAppDisplayVersion();
    const latestVersion = formatDisplayVersion(info?.version || '');
    updateState = {
      ...updateState,
      checking: false,
      status: 'available',
      canInstallInPlace: true,
      currentVersion,
      latestVersion,
      updateAvailable: true,
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      bytesPerSecond: 0,
      releaseUrl: sanitizeReleaseUrl(
        latestVersion
          ? `https://github.com/${GITHUB_REPO}/releases/tag/v${latestVersion}`
          : RELEASES_PAGE_URL
      ),
      checkedAt: Date.now(),
      error: null,
    };
    refreshTrayMenu();
    notifyAdminRefresh();
  });

  autoUpdater.on('update-not-available', () => {
    updateState = {
      ...updateState,
      checking: false,
      status: 'idle',
      canInstallInPlace: true,
      currentVersion: getAppDisplayVersion(),
      latestVersion: null,
      updateAvailable: false,
      downloadPercent: 0,
      checkedAt: Date.now(),
      error: null,
    };
    refreshTrayMenu();
    notifyAdminRefresh();
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, Math.round(Number(progress?.percent) || 0)));
    updateState = {
      ...updateState,
      checking: false,
      status: 'downloading',
      downloadPercent: percent,
      downloadedBytes: Number(progress?.transferred) || 0,
      totalBytes: Number(progress?.total) || 0,
      bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
      error: null,
    };
    const now = Date.now();
    if (now - lastProgressNotifyAt >= 180 || percent === 100) {
      lastProgressNotifyAt = now;
      refreshTrayMenu();
      notifyAdminRefresh();
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    const latestVersion = formatDisplayVersion(info?.version || updateState.latestVersion || '');
    updateState = {
      ...updateState,
      checking: false,
      status: 'downloaded',
      canInstallInPlace: true,
      latestVersion: latestVersion || updateState.latestVersion,
      updateAvailable: true,
      downloadPercent: 100,
      error: null,
    };
    refreshTrayMenu();
    notifyAdminRefresh();
  });

  autoUpdater.on('error', (err) => {
    const wasDownloading = updateState.status === 'downloading';
    updateState = {
      ...updateState,
      checking: false,
      status: wasDownloading && updateState.updateAvailable ? 'available' : updateState.status === 'checking' ? 'idle' : updateState.status,
      error: wasDownloading
        ? err instanceof Error
          ? `Update download failed: ${err.message}`
          : 'Update download failed. You can still download the installer from GitHub.'
        : updateState.error,
    };
    refreshTrayMenu();
    notifyAdminRefresh();
  });
}

async function checkGitHubReleasesFallback(silent = false) {
  const currentVersion = getAppDisplayVersion();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Conspectium-Desktop/${currentVersion}`,
      },
      signal: controller.signal,
    });

    if (response.status === 404) {
      updateState = {
        ...updateState,
        checking: false,
        status: 'idle',
        canInstallInPlace: false,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: RELEASES_PAGE_URL,
        checkedAt: Date.now(),
        error: silent ? null : 'No published GitHub Releases found yet.',
      };
    } else if (!response.ok) {
      throw new Error(`GitHub returned status ${response.status}`);
    } else {
      const data = await response.json();
      const tag = String(data?.tag_name || '').trim();
      const latestVersion = tag.replace(/^v/i, '') || null;
      const updateAvailable = Boolean(latestVersion && isNewerVersion(latestVersion, currentVersion));
      updateState = {
        ...updateState,
        checking: false,
        status: updateAvailable ? 'available' : 'idle',
        canInstallInPlace: false,
        currentVersion,
        latestVersion,
        updateAvailable,
        releaseUrl: sanitizeReleaseUrl(data?.html_url),
        checkedAt: Date.now(),
        error: null,
      };
    }
  } catch (err) {
    updateState = {
      ...updateState,
      checking: false,
      status: 'idle',
      checkedAt: Date.now(),
      error: silent
        ? null
        : err instanceof Error && err.name === 'AbortError'
          ? 'Update check timed out.'
          : 'Could not reach GitHub Releases right now.',
    };
  } finally {
    clearTimeout(timeout);
  }

  refreshTrayMenu();
  notifyAdminRefresh();
  return updateState;
}

async function checkForUpdates(silent = false) {
  if (updateState.checking || updateState.status === 'downloading') return updateState;
  if (updateState.status === 'downloaded') {
    notifyAdminRefresh();
    return updateState;
  }

  const currentVersion = getAppDisplayVersion();
  updateState = {
    ...updateState,
    checking: true,
    status: 'checking',
    currentVersion,
    lastCheckManual: !silent,
    error: null,
  };
  notifyAdminRefresh();

  if (canUseAutoUpdater()) {
    initAutoUpdater();
    try {
      await autoUpdater.checkForUpdates();
      // If event listeners already updated state, return immediately
      if (!updateState.checking) {
        return updateState;
      }
      updateState = {
        ...updateState,
        checking: false,
        status: updateState.updateAvailable ? 'available' : 'idle',
        checkedAt: Date.now(),
      };
      refreshTrayMenu();
      notifyAdminRefresh();
      return updateState;
    } catch {
      // Gracefully fall back to GitHub Releases API if latest.yml isn't published on an older release yet
      return checkGitHubReleasesFallback(silent);
    }
  }

  return checkGitHubReleasesFallback(silent);
}

async function downloadAvailableUpdate() {
  if (!canUseAutoUpdater() || !updateState.updateAvailable) {
    void shell.openExternal(sanitizeReleaseUrl(updateState.releaseUrl));
    return updateState;
  }
  if (updateState.status === 'downloading' || updateState.status === 'downloaded') {
    return updateState;
  }

  initAutoUpdater();
  updateState = {
    ...updateState,
    status: 'downloading',
    downloadPercent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
    error: null,
  };
  refreshTrayMenu();
  notifyAdminRefresh();

  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    updateState = {
      ...updateState,
      status: 'available',
      error:
        err instanceof Error
          ? `Update download failed: ${err.message}`
          : 'Update download failed. You can still download from GitHub Releases.',
    };
    refreshTrayMenu();
    notifyAdminRefresh();
  }
  return updateState;
}

function installDownloadedUpdate() {
  if (!canUseAutoUpdater() || updateState.status !== 'downloaded') {
    return false;
  }
  isQuitting = true;
  if (serverHandle && typeof serverHandle.close === 'function') {
    try {
      serverHandle.close();
    } catch {
      // ignore close errors before relaunch
    }
  }
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
}

function notifyAdminRefresh() {
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.webContents.send('codexia:refresh');
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function getPrefsPath(userDataDir) {
  return path.join(userDataDir, 'desktop-prefs.json');
}

function loadDesktopPrefs(userDataDir) {
  const prefsFile = getPrefsPath(userDataDir);
  let needsSave = false;
  try {
    if (fs.existsSync(prefsFile)) {
      const parsed = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
      const isV2 = parsed.prefsVersion === 2;
      desktopPrefs = {
        prefsVersion: 2,
        minimizeToTray: parsed.minimizeToTray !== false,
        // Migrate older configs from old default (true) to new default (false)
        openBrowserOnStartup: isV2 ? Boolean(parsed.openBrowserOnStartup) : false,
        startOnLogin: Boolean(parsed.startOnLogin),
        allowExternalAccess: Boolean(parsed.allowExternalAccess),
      };
      if (!isV2) needsSave = true;
    }
  } catch {
    // keep defaults
  }

  // Sync login item setting on Windows/macOS where Electron natively supports it
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      const loginInfo = app.getLoginItemSettings();
      if (typeof loginInfo?.openAtLogin === 'boolean') {
        desktopPrefs.startOnLogin = loginInfo.openAtLogin;
      }
    } catch {
      // ignore in unsigned dev builds
    }
  }

  if (needsSave) {
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(prefsFile, JSON.stringify(desktopPrefs, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }
  return desktopPrefs;
}

function saveDesktopPrefs(userDataDir, partial) {
  desktopPrefs = {
    ...desktopPrefs,
    ...partial,
    prefsVersion: 2,
  };
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(getPrefsPath(userDataDir), JSON.stringify(desktopPrefs, null, 2), 'utf8');
  } catch {
    // non-fatal
  }

  if (
    typeof partial.startOnLogin === 'boolean' &&
    (process.platform === 'win32' || process.platform === 'darwin')
  ) {
    try {
      app.setLoginItemSettings({ openAtLogin: partial.startOnLogin });
    } catch {
      // ignore if restricted by OS policy
    }
  }
  return desktopPrefs;
}

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && info.address) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls.slice(0, 3);
}

function migrateLegacyUserDataIfNeeded(userDataDir) {
  try {
    const appDataDir = app.getPath('appData');
    const candidates = [
      path.join(appDataDir, 'Codexia'),
      path.join(appDataDir, 'codexia'),
    ].filter((dir) => path.resolve(dir) !== path.resolve(userDataDir) && fs.existsSync(dir));
    if (candidates.length === 0) return;

    fs.mkdirSync(userDataDir, { recursive: true });
    const filesToMigrate = ['.env', 'desktop-prefs.json', 'codexia-settings.json'];
    for (const legacyDir of candidates) {
      for (const fileName of filesToMigrate) {
        const src = path.join(legacyDir, fileName);
        const dest = path.join(userDataDir, fileName);
        if (fs.existsSync(src) && !fs.existsSync(dest)) {
          fs.copyFileSync(src, dest);
        }
      }
    }
  } catch {
    // non-fatal legacy migration fallback
  }
}

function ensureDesktopEnvFile(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const envPath = path.join(userDataDir, '.env');
  if (!fs.existsSync(envPath)) {
    fs.writeFileSync(
      envPath,
      [
        '# Conspectium Desktop Configuration',
        '# Changes to AI keys or settings are detected automatically when you save (no restart required).',
        '',
        '# Default AI Provider (Google Gemini)',
        'GEMINI_API_KEY=',
        '',
        '# Optional: Universal OpenAI-Compatible Override (OpenAI, OpenRouter, Ollama, LM Studio, etc.)',
        'AI_BASE_URL=',
        'AI_MODEL=',
        'AI_API_KEY=',
        '',
        '# Optional: Network Port & Access Protection (set APP_PASSWORD before port-forwarding; changing PORT requires restart)',
        'PORT=3000',
        'APP_PASSWORD=',
        'LOCK_DATA_DIR=false',
        '',
      ].join('\n'),
      'utf8'
    );
  }
  return envPath;
}

function loadDotEnvIntoProcess(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) {
      line = line.slice(7).trim();
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1).trim();
    }
    if (key && val) {
      process.env[key] = val;
    }
  }
}

async function startEmbeddedServer(userDataDir, envPath) {
  const defaultWikiDir = path.join(app.getPath('documents'), 'ConspectiumWiki');
  process.env.NODE_ENV = 'production';
  process.env.CODEXIA_ENV_FILE = envPath;
  process.env.CODEXIA_SETTINGS_FILE = path.join(userDataDir, 'codexia-settings.json');
  process.env.CODEXIA_DEFAULT_DATA_DIR = defaultWikiDir;
  process.env.CODEXIA_EMBEDDED = 'true';

  const appRoot = app.getAppPath();
  const distDir = path.join(appRoot, 'dist');
  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');

  const serverModule = await import(pathToFileURL(serverEntry).href);
  const preferredPort = Number(process.env.PORT) || 3000;
  const allowExternal = Boolean(desktopPrefs.allowExternalAccess);
  return serverModule.startCodexiaServer({
    port: preferredPort,
    host: allowExternal ? '0.0.0.0' : '127.0.0.1',
    allowExternalAccess: allowExternal,
    distDir,
    allowPortFallback: true,
  });
}

function getLocalWikiUrl() {
  const port = serverHandle?.port || 3000;
  return `http://localhost:${port}`;
}

function openWikiInBrowser() {
  void shell.openExternal(getLocalWikiUrl());
}

function hideAdminWindowToTray() {
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.hide();
  }
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }
}

function showAdminWindow() {
  if (process.platform === 'darwin' && app.dock) {
    void app.dock.show();
  }
  if (!adminWindow || adminWindow.isDestroyed()) {
    createAdminWindow();
  }
  if (adminWindow) {
    if (adminWindow.isMinimized()) adminWindow.restore();
    adminWindow.show();
    adminWindow.focus();
    adminWindow.webContents.send('codexia:refresh');
  }
}

function quitServerAndApp() {
  isQuitting = true;
  if (serverHandle && typeof serverHandle.close === 'function') {
    serverHandle.close();
  }
  app.quit();
}

function buildTrayMenu() {
  const status = serverHandle ? serverHandle.getStatus() : null;
  const projectSuffix = status?.hasActiveProject
    ? status.projectName || 'Active Project'
    : 'No Project Open';

  const items = [
    {
      label: `Conspectium Server v${getAppDisplayVersion()} · ${projectSuffix}`,
      enabled: false,
    },
  ];

  if (updateState.status === 'downloaded' && updateState.latestVersion) {
    items.push({
      label: `Install Update & Restart (v${updateState.latestVersion})`,
      click: () => {
        installDownloadedUpdate();
      },
    });
  } else if (updateState.status === 'downloading' && updateState.latestVersion) {
    items.push({
      label: `Downloading Update v${updateState.latestVersion} (${updateState.downloadPercent}%)…`,
      enabled: false,
    });
  } else if (updateState.updateAvailable && updateState.latestVersion) {
    items.push({
      label: updateState.canInstallInPlace
        ? `Update Available (v${updateState.latestVersion}) — Download Now`
        : `Update Available (v${updateState.latestVersion}) — Download`,
      click: () => {
        if (updateState.canInstallInPlace) {
          showAdminWindow();
          void downloadAvailableUpdate();
        } else {
          void shell.openExternal(sanitizeReleaseUrl(updateState.releaseUrl));
        }
      },
    });
  }

  items.push(
    { type: 'separator' },
    {
      label: 'Open Wiki in Browser',
      click: () => openWikiInBrowser(),
    },
    {
      label: 'Show Control Panel',
      click: () => showAdminWindow(),
    },
    { type: 'separator' },
    {
      label: 'Open Project Folder',
      enabled: Boolean(status?.hasActiveProject && status?.dataDir && fs.existsSync(status.dataDir)),
      click: () => {
        const current = serverHandle?.getStatus();
        if (current?.dataDir && fs.existsSync(current.dataDir)) {
          void shell.openPath(current.dataDir);
        }
      },
    },
    {
      label: 'Open .env Folder',
      click: () => {
        if (currentEnvPath) shell.showItemInFolder(currentEnvPath);
      },
    },
    {
      label: 'Reload .env Now',
      click: () => {
        serverHandle?.reloadEnv();
        notifyAdminRefresh();
      },
    },
    {
      label: 'Check for Updates',
      click: () => {
        showAdminWindow();
        void checkForUpdates(false);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Conspectium Server',
      click: () => quitServerAndApp(),
    }
  );

  return Menu.buildFromTemplate(items);
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const port = serverHandle?.port || 3000;
  tray.setToolTip(
    updateState.updateAvailable && updateState.latestVersion
      ? `Conspectium Server (Port ${port}) — Update v${updateState.latestVersion} available`
      : `Conspectium Server — Running on port ${port}`
  );
  tray.setContextMenu(buildTrayMenu());
}

function createSystemTray(envPath) {
  currentEnvPath = envPath;
  const iconPath = path.join(__dirname, 'icon.png');
  let trayIcon = nativeImage.createFromPath(iconPath);
  if (!trayIcon.isEmpty()) {
    const size = process.platform === 'darwin' ? 18 : 24;
    trayIcon = trayIcon.resize({ width: size, height: size });
  }

  tray = new Tray(trayIcon);
  refreshTrayMenu();

  tray.on('click', () => {
    if (process.platform === 'darwin') {
      tray.popUpContextMenu(buildTrayMenu());
    } else if (adminWindow && adminWindow.isVisible()) {
      hideAdminWindowToTray();
    } else {
      showAdminWindow();
    }
  });
  tray.on('double-click', () => {
    showAdminWindow();
  });
}

function createApplicationMenu(envPath) {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { label: 'Hide to Menu Bar', click: () => hideAdminWindowToTray() },
              { type: 'separator' },
              { label: 'Quit Conspectium Server', accelerator: 'Command+Q', click: () => quitServerAndApp() },
            ],
          },
        ]
      : []),
    {
      label: 'Server',
      submenu: [
        { label: 'Open Wiki in Browser', click: () => openWikiInBrowser() },
        { label: 'Open .env Folder', click: () => shell.showItemInFolder(envPath) },
        { type: 'separator' },
        { label: 'Hide to Tray', click: () => hideAdminWindowToTray() },
        { label: 'Quit Conspectium Server', click: () => quitServerAndApp() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createAdminWindow() {
  adminWindow = new BrowserWindow({
    width: 575,
    height: 760,
    minWidth: 460,
    minHeight: 560,
    title: 'Conspectium Server Control Panel',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  adminWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(targetUrl);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  void adminWindow.loadFile(path.join(__dirname, 'admin.html'));

  adminWindow.on('minimize', (event) => {
    if (desktopPrefs.minimizeToTray && process.platform === 'win32') {
      event.preventDefault();
      hideAdminWindowToTray();
    }
  });

  adminWindow.on('close', (event) => {
    if (!isQuitting && desktopPrefs.minimizeToTray) {
      event.preventDefault();
      hideAdminWindowToTray();
    }
  });

  adminWindow.on('closed', () => {
    adminWindow = null;
  });
}

function buildPanelPayload() {
  const status = serverHandle ? serverHandle.getStatus() : null;
  const port = serverHandle?.port || 3000;
  const allowExternal = Boolean(status ? status.allowExternalAccess : desktopPrefs.allowExternalAccess);
  return {
    port,
    localUrl: `http://localhost:${port}`,
    lanUrls: allowExternal ? getLanUrls(port) : [],
    platform: process.platform,
    supportsLoginItem: process.platform === 'win32' || process.platform === 'darwin',
    prefs: { ...desktopPrefs, allowExternalAccess: allowExternal },
    status,
    update: updateState,
  };
}

app.on('second-instance', () => {
  showAdminWindow();
});

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  migrateLegacyUserDataIfNeeded(userDataDir);
  const envPath = ensureDesktopEnvFile(userDataDir);
  loadDotEnvIntoProcess(envPath);
  loadDesktopPrefs(userDataDir);
  createApplicationMenu(envPath);

  ipcMain.handle('codexia-admin:get-status', async () => buildPanelPayload());

  ipcMain.handle('codexia-admin:open-browser', async () => {
    openWikiInBrowser();
    return true;
  });

  ipcMain.handle('codexia-admin:copy-text', async (_event, text) => {
    if (typeof text !== 'string' || !text.trim()) return false;
    clipboard.writeText(text.trim());
    return true;
  });

  ipcMain.handle('codexia-admin:create-new-project', async (_event, workspaceName) => {
    const result = await dialog.showOpenDialog(adminWindow || undefined, {
      title: 'Choose Folder for Your New Conspectium Project',
      defaultPath: app.getPath('documents'),
      buttonLabel: 'Create Here',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true, payload: buildPanelPayload() };
    }
    const targetDir = result.filePaths[0];
    try {
      serverHandle?.createNewProject(
        targetDir,
        typeof workspaceName === 'string' ? workspaceName.trim() : ''
      );
      refreshTrayMenu();
      return { canceled: false, payload: buildPanelPayload() };
    } catch (err) {
      return {
        canceled: false,
        error: err instanceof Error ? err.message : 'Unable to create new project.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:open-existing-project', async () => {
    const result = await dialog.showOpenDialog(adminWindow || undefined, {
      title: 'Open Existing Conspectium Project Folder',
      defaultPath: app.getPath('documents'),
      buttonLabel: 'Open Project',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true, payload: buildPanelPayload() };
    }
    const targetDir = result.filePaths[0];
    try {
      serverHandle?.openExistingProject(targetDir);
      refreshTrayMenu();
      return { canceled: false, payload: buildPanelPayload() };
    } catch (err) {
      return {
        canceled: false,
        error: err instanceof Error ? err.message : 'Unable to open project folder.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:deploy-example-project', async () => {
    const result = await dialog.showOpenDialog(adminWindow || undefined, {
      title: 'Choose Where to Deploy the Example Wiki Project',
      defaultPath: app.getPath('documents'),
      buttonLabel: 'Deploy Here',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true, payload: buildPanelPayload() };
    }
    const targetDir = result.filePaths[0];
    try {
      serverHandle?.deployExampleProject(targetDir);
      refreshTrayMenu();
      return { canceled: false, payload: buildPanelPayload() };
    } catch (err) {
      return {
        canceled: false,
        error: err instanceof Error ? err.message : 'Unable to deploy example project.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:open-project-folder', async () => {
    const status = serverHandle?.getStatus();
    if (!status?.dataDir || !fs.existsSync(status.dataDir)) return false;
    const err = await shell.openPath(status.dataDir);
    return err === '';
  });

  ipcMain.handle('codexia-admin:open-env-folder', async () => {
    shell.showItemInFolder(envPath);
    return envPath;
  });

  ipcMain.handle('codexia-admin:reload-env', async () => {
    serverHandle?.reloadEnv();
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:set-default-theme', async (_event, themeId) => {
    if (typeof themeId === 'string' && themeId.trim()) {
      serverHandle?.setDefaultTheme(themeId.trim());
    }
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:save-custom-theme', async (_event, themeInput) => {
    try {
      const saved = serverHandle?.saveCustomTheme(themeInput);
      return { ok: true, theme: saved?.theme || null, payload: buildPanelPayload() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save custom theme.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:delete-custom-theme', async (_event, themeId) => {
    try {
      if (typeof themeId === 'string' && themeId.trim()) {
        serverHandle?.deleteCustomTheme(themeId.trim());
      }
      return { ok: true, payload: buildPanelPayload() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete custom theme.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:set-default-page-style', async (_event, styleSetId) => {
    try {
      if (typeof styleSetId !== 'string' || !styleSetId.trim()) {
        return {
          ok: false,
          error: 'Please choose a valid page style.',
          payload: buildPanelPayload(),
        };
      }
      serverHandle?.setDefaultPageStyle(styleSetId.trim());
      return { ok: true, payload: buildPanelPayload() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update default project page style.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:set-default-ai-model', async (_event, modelId) => {
    if (typeof modelId === 'string') {
      serverHandle?.setDefaultAiModel(modelId.trim());
    }
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:refresh-ai-models', async () => {
    try {
      const result = await serverHandle?.refreshAiModels();
      return {
        ok: true,
        count: result?.count ?? 0,
        payload: buildPanelPayload(),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to refresh available AI models.',
        payload: buildPanelPayload(),
      };
    }
  });

  ipcMain.handle('codexia-admin:update-prefs', async (_event, partial) => {
    if (partial && typeof partial === 'object') {
      const safe = {};
      if (typeof partial.minimizeToTray === 'boolean') safe.minimizeToTray = partial.minimizeToTray;
      if (typeof partial.openBrowserOnStartup === 'boolean') {
        safe.openBrowserOnStartup = partial.openBrowserOnStartup;
      }
      if (typeof partial.startOnLogin === 'boolean') safe.startOnLogin = partial.startOnLogin;
      if (typeof partial.allowExternalAccess === 'boolean') {
        await serverHandle?.setAllowExternalAccess(partial.allowExternalAccess);
        safe.allowExternalAccess = partial.allowExternalAccess;
      }
      saveDesktopPrefs(userDataDir, safe);
      refreshTrayMenu();
    }
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:check-updates', async () => {
    await checkForUpdates(false);
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:download-update', async () => {
    await downloadAvailableUpdate();
    return buildPanelPayload();
  });

  ipcMain.handle('codexia-admin:install-update', async () => {
    return installDownloadedUpdate();
  });

  ipcMain.handle('codexia-admin:open-release-page', async () => {
    void shell.openExternal(sanitizeReleaseUrl(updateState.releaseUrl));
    return true;
  });

  ipcMain.handle('codexia-admin:hide-to-tray', async () => {
    hideAdminWindowToTray();
    return true;
  });

  ipcMain.handle('codexia-admin:quit', async () => {
    quitServerAndApp();
    return true;
  });

  try {
    serverHandle = await startEmbeddedServer(userDataDir, envPath);
    createSystemTray(envPath);
    createAdminWindow();

    if (desktopPrefs.openBrowserOnStartup) {
      openWikiInBrowser();
    }

    initAutoUpdater();

    // Quietly check Thromboisis/Conspectium GitHub Releases shortly after startup
    setTimeout(() => {
      void checkForUpdates(true);
    }, 3500);
  } catch (err) {
    dialog.showErrorBox(
      'Conspectium Failed to Start',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }

  app.on('activate', () => {
    showAdminWindow();
  });
});

app.on('window-all-closed', () => {
  // Stay running in system tray unless user explicitly chose Quit or disabled minimizeToTray
  if (isQuitting || !desktopPrefs.minimizeToTray) {
    quitServerAndApp();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverHandle && typeof serverHandle.close === 'function') {
    serverHandle.close();
  }
});
