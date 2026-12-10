const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexiaAdmin', {
  getStatus: () => ipcRenderer.invoke('codexia-admin:get-status'),
  openBrowser: () => ipcRenderer.invoke('codexia-admin:open-browser'),
  copyText: (text) => ipcRenderer.invoke('codexia-admin:copy-text', text),
  createNewProject: (workspaceName) =>
    ipcRenderer.invoke('codexia-admin:create-new-project', workspaceName),
  openExistingProject: () => ipcRenderer.invoke('codexia-admin:open-existing-project'),
  deployExampleProject: () => ipcRenderer.invoke('codexia-admin:deploy-example-project'),
  openProjectFolder: () => ipcRenderer.invoke('codexia-admin:open-project-folder'),
  openEnvFolder: () => ipcRenderer.invoke('codexia-admin:open-env-folder'),
  reloadEnv: () => ipcRenderer.invoke('codexia-admin:reload-env'),
  setDefaultTheme: (theme) => ipcRenderer.invoke('codexia-admin:set-default-theme', theme),
  saveCustomTheme: (themeInput) => ipcRenderer.invoke('codexia-admin:save-custom-theme', themeInput),
  deleteCustomTheme: (themeId) => ipcRenderer.invoke('codexia-admin:delete-custom-theme', themeId),
  setDefaultPageStyle: (styleSetId) =>
    ipcRenderer.invoke('codexia-admin:set-default-page-style', styleSetId),
  setDefaultAiModel: (model) => ipcRenderer.invoke('codexia-admin:set-default-ai-model', model),
  refreshAiModels: () => ipcRenderer.invoke('codexia-admin:refresh-ai-models'),
  updatePrefs: (partial) => ipcRenderer.invoke('codexia-admin:update-prefs', partial),
  checkUpdates: () => ipcRenderer.invoke('codexia-admin:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('codexia-admin:download-update'),
  installUpdate: () => ipcRenderer.invoke('codexia-admin:install-update'),
  openReleasePage: () => ipcRenderer.invoke('codexia-admin:open-release-page'),
  hideToTray: () => ipcRenderer.invoke('codexia-admin:hide-to-tray'),
  quit: () => ipcRenderer.invoke('codexia-admin:quit'),
  onRefresh: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('codexia:refresh', () => callback());
  },
});
