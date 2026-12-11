(function () {
  const api = window.codexiaAdmin;
  if (!api) return;

  const $ = (id) => document.getElementById(id);

  let currentLocalUrl = 'http://localhost:3000';
  let editingThemeId = null;
  let lastPayload = null;
  let aiModelOptions = [{ id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash' }];
  let selectedAiModelId = 'gemini-4-hydrogen';
  let aiModelMenuOpen = false;
  let aiModelPickerDisabled = false;

  const BUILTIN_THEMES = [
    { id: 'light', label: 'Daylight (Light)' },
    { id: 'parchment', label: 'Parchment (Warm Light)' },
    { id: 'sage', label: 'Botanical (Soft Light)' },
    { id: 'dark', label: 'Obsidian (Dark)' },
    { id: 'midnight', label: 'Midnight Ink (Dark)' },
    { id: 'tavern', label: 'Hearthstone (Warm Dark)' },
  ];

  function isHexDark(hex) {
    const clean = String(hex || '').replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
  }

  const UI_FONT_SHORT_LABELS = [
    {
      value: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      label: 'System Sans',
    },
    { value: '"Fraunces", Georgia, Cambria, serif', label: 'Fraunces' },
    { value: 'Georgia, "Times New Roman", Times, serif', label: 'Georgia' },
    {
      value: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
      label: 'Palatino',
    },
    { value: 'Verdana, Geneva, Tahoma, sans-serif', label: 'Verdana' },
    { value: '"Trebuchet MS", "Gill Sans", "Segoe UI", sans-serif', label: 'Trebuchet' },
    {
      value: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      label: 'JetBrains Mono',
    },
  ];

  function formatThemeTypographySummary(ct) {
    if (!ct || typeof ct !== 'object') return '';
    const parts = [];
    const font = typeof ct.uiFontFamily === 'string' ? ct.uiFontFamily.trim() : '';
    if (font) {
      const match = UI_FONT_SHORT_LABELS.find((opt) => opt.value === font);
      const shortName = match
        ? match.label
        : (font.split(',')[0] || '').replace(/["']/g, '').trim() || 'Custom';
      parts.push(shortName);
    }
    if (typeof ct.fontScale === 'number' && Number.isFinite(ct.fontScale)) {
      const pct = Math.round(ct.fontScale * 100);
      if (pct !== 100) parts.push(`Font ${pct}%`);
    }
    if (typeof ct.uiScale === 'number' && Number.isFinite(ct.uiScale)) {
      const pct = Math.round(ct.uiScale * 100);
      if (pct !== 100) parts.push(`UI ${pct}%`);
    }
    return parts.join(' · ');
  }

  function ensureFontOptionPresent(selectEl, fontValue) {
    if (!selectEl) return;
    const prevCustom = selectEl.querySelector('option[data-custom-font="1"]');
    if (prevCustom) prevCustom.remove();
    const cleaned = typeof fontValue === 'string' ? fontValue.trim() : '';
    if (!cleaned) return;
    const exists = Array.from(selectEl.options).some((opt) => opt.value === cleaned);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = cleaned;
      opt.dataset.customFont = '1';
      const primary = (cleaned.split(',')[0] || '').replace(/["']/g, '').trim() || 'Custom';
      opt.textContent = `Custom (${primary})`;
      selectEl.insertBefore(opt, selectEl.options[1] || null);
    }
  }

  function updateSharedThemePreview() {
    const bg = $('sharedColorBg').value;
    const sidebar = $('sharedColorSidebar').value;
    const heading = $('sharedColorHeading').value;
    const text = $('sharedColorText').value;
    const accent = $('sharedColorAccent').value;
    const fontFamily = $('sharedThemeFontFamily') ? $('sharedThemeFontFamily').value : '';
    const fontScalePct = $('sharedThemeFontScale')
      ? Number($('sharedThemeFontScale').value) || 100
      : 100;
    const uiScalePct = $('sharedThemeUiScale')
      ? Number($('sharedThemeUiScale').value) || 100
      : 100;
    const fontScale = fontScalePct / 100;
    const uiScale = uiScalePct / 100;

    if ($('sharedThemeFontScaleVal')) {
      $('sharedThemeFontScaleVal').textContent = `${fontScalePct}%`;
    }
    if ($('sharedThemeUiScaleVal')) {
      $('sharedThemeUiScaleVal').textContent = `${uiScalePct}%`;
    }
    if ($('resetSharedFontScaleBtn')) {
      $('resetSharedFontScaleBtn').classList.toggle('hidden', fontScalePct === 100);
    }
    if ($('resetSharedUiScaleBtn')) {
      $('resetSharedUiScaleBtn').classList.toggle('hidden', uiScalePct === 100);
    }
    if ($('sharedThemeFontFamily')) {
      $('sharedThemeFontFamily').style.fontFamily = fontFamily || '';
    }

    const previewCard = $('sharedThemePreview');
    const previewSidebar = $('previewSidebar');
    const previewBrand = $('previewBrand');
    const previewMain = $('previewMain');
    const previewHeading = $('previewHeading');
    const previewText = $('previewText');
    const previewAccent = $('previewAccent');

    if (previewCard) {
      previewCard.style.fontFamily = fontFamily || '';
    }
    previewSidebar.style.background = sidebar;
    previewSidebar.style.color = text;
    previewSidebar.style.padding = `${Math.round(8 * uiScale)}px`;
    previewSidebar.style.gap = `${Math.round(4 * uiScale)}px`;
    previewSidebar.style.fontSize = `${(10.5 * uiScale * fontScale).toFixed(1)}px`;

    previewBrand.style.color = heading;
    previewBrand.style.fontSize = `${(11.5 * uiScale * fontScale).toFixed(1)}px`;

    previewMain.style.background = bg;
    previewMain.style.padding = `${Math.round(8 * uiScale)}px ${Math.round(10 * uiScale)}px`;
    previewMain.style.gap = `${Math.round(4 * uiScale)}px`;

    previewHeading.style.color = heading;
    previewHeading.style.fontSize = `${(13 * uiScale * fontScale).toFixed(1)}px`;

    previewText.style.color = text;
    previewText.style.fontSize = `${(11 * uiScale * fontScale).toFixed(1)}px`;

    previewAccent.style.background = accent;
    previewAccent.style.color = isHexDark(accent) ? '#ffffff' : '#0f172a';
    previewAccent.style.fontSize = `${(10 * uiScale * fontScale).toFixed(1)}px`;
    previewAccent.style.padding = `${Math.round(2 * uiScale)}px ${Math.round(7 * uiScale)}px`;
  }

  function openSharedThemeEditor(themeToEdit) {
    editingThemeId = themeToEdit ? themeToEdit.id : null;
    $('sharedThemeNameInput').value = themeToEdit ? themeToEdit.label : '';
    $('sharedColorBg').value = themeToEdit?.colors?.bg || '#121624';
    $('sharedColorSidebar').value = themeToEdit?.colors?.sidebar || '#1a2136';
    $('sharedColorHeading').value = themeToEdit?.colors?.heading || '#ffffff';
    $('sharedColorText').value = themeToEdit?.colors?.text || '#d6e0f5';
    $('sharedColorAccent').value = themeToEdit?.colors?.accent || '#6366f1';

    const fontSelect = $('sharedThemeFontFamily');
    if (fontSelect) {
      const savedFont = typeof themeToEdit?.uiFontFamily === 'string' ? themeToEdit.uiFontFamily : '';
      ensureFontOptionPresent(fontSelect, savedFont);
      fontSelect.value = savedFont;
    }
    if ($('sharedThemeFontScale')) {
      const savedFontScale =
        typeof themeToEdit?.fontScale === 'number' && Number.isFinite(themeToEdit.fontScale)
          ? Math.round(themeToEdit.fontScale * 100)
          : 100;
      $('sharedThemeFontScale').value = String(Math.max(85, Math.min(130, savedFontScale)));
    }
    if ($('sharedThemeUiScale')) {
      const savedUiScale =
        typeof themeToEdit?.uiScale === 'number' && Number.isFinite(themeToEdit.uiScale)
          ? Math.round(themeToEdit.uiScale * 100)
          : 100;
      $('sharedThemeUiScale').value = String(Math.max(80, Math.min(125, savedUiScale)));
    }

    $('saveSharedThemeBtn').textContent = themeToEdit ? 'Update Shared Theme' : 'Save Shared Theme';
    updateSharedThemePreview();
    $('sharedThemeForm').classList.remove('hidden');
    $('sharedThemeNameInput').focus();
  }

  function closeSharedThemeEditor() {
    editingThemeId = null;
    $('sharedThemeForm').classList.add('hidden');
  }

  function showNotice(el, text, isOk) {
    if (!el) return;
    el.textContent = text;
    el.className = `notice ${isOk ? 'ok-text' : 'warn-text'}`;
    el.classList.remove('hidden');
  }

  function flashButton(btn, tempText) {
    const orig = btn.textContent;
    btn.textContent = tempText;
    setTimeout(() => {
      btn.textContent = orig;
    }, 1500);
  }

  function setProjectActionButtonsDisabled(disabled) {
    const ids = [
      'firstNewProjectBtn',
      'firstOpenProjectBtn',
      'firstExampleBtn',
      'newProjectBtn',
      'openExistingBtn',
      'deployExampleBtn',
      'confirmNewProjectBtn',
    ];
    for (const id of ids) {
      const el = $(id);
      if (el) el.disabled = disabled;
    }
  }

  function openNewProjectPrompt() {
    const form = $('newProjectForm');
    form.classList.remove('hidden');
    const input = $('newProjectNameInput');
    input.value = '';
    input.focus();
  }

  function closeNewProjectPrompt() {
    $('newProjectForm').classList.add('hidden');
  }

  function renderPayload(payload) {
    if (!payload) return;
    lastPayload = payload;

    currentLocalUrl = payload.localUrl || `http://localhost:${payload.port || 3000}`;
    $('serverStatusText').textContent = `Running on port ${payload.port || 3000}`;
    $('localUrlText').textContent = currentLocalUrl;

    const lanContainer = $('lanUrlContainer');
    const lanList = $('lanUrlList');
    lanList.textContent = '';
    if (Array.isArray(payload.lanUrls) && payload.lanUrls.length > 0) {
      lanContainer.classList.remove('hidden');
      for (const url of payload.lanUrls) {
        const row = document.createElement('div');
        row.className = 'url-row';

        const box = document.createElement('div');
        box.className = 'mono-box';
        box.textContent = url;

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn-sm';
        copyBtn.textContent = 'Copy';
        copyBtn.addEventListener('click', async () => {
          await api.copyText(url);
          flashButton(copyBtn, 'Copied');
        });

        row.appendChild(box);
        row.appendChild(copyBtn);
        lanList.appendChild(row);
      }
    } else {
      lanContainer.classList.add('hidden');
    }

    const st = payload.status;
    if (st) {
      const hasProject = Boolean(st.hasActiveProject && st.dataDir);
      const projectCard = $('projectCard');
      const noProjectState = $('noProjectState');
      const activeProjectState = $('activeProjectState');
      const projectBadge = $('projectBadge');

      if (hasProject) {
        projectCard.classList.remove('card-highlight');
        noProjectState.classList.add('hidden');
        activeProjectState.classList.remove('hidden');
        const label = st.projectName || 'Active Project';
        const pageLabel = `${st.pageCount || 0} ${st.pageCount === 1 ? 'page' : 'pages'}`;
        projectBadge.textContent = `${label} · ${pageLabel}`;
        projectBadge.className = 'kv-value ok-text';
        $('projectFolderPath').textContent = st.dataDir;
      } else {
        projectCard.classList.add('card-highlight');
        activeProjectState.classList.add('hidden');
        noProjectState.classList.remove('hidden');
        projectBadge.textContent = 'No Project Open';
        projectBadge.className = 'kv-value warn-text';
      }

      setProjectActionButtonsDisabled(Boolean(st.dataDirLocked));

      const pageStyleSelect = $('defaultPageStyleSelect');
      if (pageStyleSelect) {
        const styleSets = Array.isArray(st.styleSets) ? st.styleSets : [];
        const builtInStyles = styleSets.filter((s) => s.builtIn);
        const customStyles = styleSets.filter((s) => !s.builtIn);
        pageStyleSelect.textContent = '';

        if (builtInStyles.length > 0) {
          const builtInGroup = document.createElement('optgroup');
          builtInGroup.label = 'Built-in Page Styles';
          for (const s of builtInStyles) {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = s.name;
            builtInGroup.appendChild(opt);
          }
          pageStyleSelect.appendChild(builtInGroup);
        }

        if (customStyles.length > 0) {
          const customGroup = document.createElement('optgroup');
          customGroup.label = 'Custom Project Styles';
          for (const s of customStyles) {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = `${s.name} (Custom)`;
            customGroup.appendChild(opt);
          }
          pageStyleSelect.appendChild(customGroup);
        }

        if (styleSets.length === 0) {
          const fallbackOpt = document.createElement('option');
          fallbackOpt.value = 'dark-chronicle';
          fallbackOpt.textContent = 'Dark Chronicle';
          pageStyleSelect.appendChild(fallbackOpt);
        }

        pageStyleSelect.disabled = !hasProject;
        pageStyleSelect.value = st.defaultStyleSetId || 'dark-chronicle';
      }

      const lockBadge = $('accessLockBadge');
      if (!st.allowExternalAccess) {
        lockBadge.textContent = 'Localhost Only';
        lockBadge.className = 'kv-value ok-text';
      } else if (st.passwordProtected) {
        lockBadge.textContent = 'LAN Enabled · Password Protected';
        lockBadge.className = 'kv-value ok-text';
      } else {
        lockBadge.textContent = 'LAN Enabled · Open Network';
        lockBadge.className = 'kv-value warn-text';
      }

      const customThemes = Array.isArray(st.customThemes) ? st.customThemes : [];
      const themeSelect = $('defaultThemeSelect');
      if (themeSelect) {
        themeSelect.textContent = '';
        const builtInGroup = document.createElement('optgroup');
        builtInGroup.label = 'Built-in Themes';
        for (const t of BUILTIN_THEMES) {
          const opt = document.createElement('option');
          opt.value = t.id;
          opt.textContent = t.label;
          builtInGroup.appendChild(opt);
        }
        themeSelect.appendChild(builtInGroup);

        if (customThemes.length > 0) {
          const customGroup = document.createElement('optgroup');
          customGroup.label = 'Shared Custom Themes';
          for (const ct of customThemes) {
            const opt = document.createElement('option');
            opt.value = ct.id;
            opt.textContent = `${ct.label} (Custom)`;
            customGroup.appendChild(opt);
          }
          themeSelect.appendChild(customGroup);
        }
        themeSelect.value = st.defaultTheme || 'dark';
      }

      const customList = $('sharedCustomThemesList');
      if (customList) {
        customList.textContent = '';
        for (const ct of customThemes) {
          const item = document.createElement('div');
          item.className = 'custom-theme-item';

          const meta = document.createElement('div');
          meta.className = 'custom-theme-meta';

          const swatch = document.createElement('div');
          swatch.className = 'theme-swatch-mini';
          swatch.style.background = ct.colors?.bg || '#121624';

          const side = document.createElement('div');
          side.className = 'theme-swatch-mini-side';
          side.style.background = ct.colors?.sidebar || '#1a2136';

          const body = document.createElement('div');
          body.className = 'theme-swatch-mini-body';

          const hLine = document.createElement('div');
          hLine.className = 'theme-swatch-line';
          hLine.style.width = '75%';
          hLine.style.background = ct.colors?.heading || '#ffffff';

          const aLine = document.createElement('div');
          aLine.className = 'theme-swatch-line';
          aLine.style.width = '50%';
          aLine.style.background = ct.colors?.accent || '#6366f1';

          body.appendChild(hLine);
          body.appendChild(aLine);
          swatch.appendChild(side);
          swatch.appendChild(body);

          const textWrap = document.createElement('div');
          textWrap.className = 'custom-theme-text';

          const labelSpan = document.createElement('span');
          labelSpan.className = 'kv-value';
          labelSpan.style.textAlign = 'left';
          labelSpan.textContent =
            st.defaultTheme === ct.id ? `${ct.label} (Default)` : ct.label;
          textWrap.appendChild(labelSpan);

          const typographySummary = formatThemeTypographySummary(ct);
          if (typographySummary) {
            const subSpan = document.createElement('span');
            subSpan.className = 'custom-theme-sub';
            subSpan.textContent = typographySummary;
            textWrap.appendChild(subSpan);
          }

          meta.appendChild(swatch);
          meta.appendChild(textWrap);

          const btns = document.createElement('div');
          btns.className = 'actions';
          btns.style.gap = '5px';

          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'btn-sm';
          editBtn.textContent = 'Edit';
          editBtn.addEventListener('click', () => openSharedThemeEditor(ct));

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-sm btn-danger';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', async () => {
            const res = await api.deleteCustomTheme(ct.id);
            if (res?.payload) renderPayload(res.payload);
            if (editingThemeId === ct.id) closeSharedThemeEditor();
            showNotice($('themeNotice'), `Deleted shared theme "${ct.label}".`, true);
          });

          btns.appendChild(editBtn);
          btns.appendChild(delBtn);

          item.appendChild(meta);
          item.appendChild(btns);
          customList.appendChild(item);
        }
      }

      const ai = st.ai || {};
      $('aiProviderText').textContent = ai.providerLabel || 'Google Gemini';
      const keyBadge = $('aiKeyBadge');
      keyBadge.textContent = ai.configured ? 'Key Configured' : 'Not Detected Yet';
      keyBadge.className = `kv-value ${ai.configured ? 'ok-text' : 'warn-text'}`;
      $('envFilePath').textContent = st.envFilePath || '.env';

      const modelList =
        Array.isArray(ai.availableModels) && ai.availableModels.length > 0
          ? ai.availableModels
          : [{ id: ai.model || 'gemini-4-hydrogen', label: ai.model || 'Gemini 4 Flash' }];
      aiModelOptions = modelList;
      selectedAiModelId = ai.model || modelList[0].id;
      renderAiModelPicker();
    }

    const prefs = payload.prefs || {};
    $('prefMinimizeToTray').checked = prefs.minimizeToTray !== false;
    $('prefOpenBrowser').checked = Boolean(prefs.openBrowserOnStartup);
    $('prefStartOnLogin').checked = Boolean(prefs.startOnLogin);
    $('prefAllowExternalAccess').checked = Boolean(prefs.allowExternalAccess);

    const loginRow = $('loginItemRow');
    if (payload.supportsLoginItem) {
      loginRow.classList.remove('hidden');
    } else {
      loginRow.classList.add('hidden');
    }

    const upd = payload.update;
    if (upd) {
      if (upd.currentVersion) {
        $('appVersionText').textContent = `v${upd.currentVersion}`;
      }
      const banner = $('updateBanner');
      const bannerText = $('updateBannerText');
      const bannerSub = $('updateBannerSub');
      const actionBtn = $('downloadUpdateBtn');
      const notesBtn = $('releaseNotesBtn');
      const progressTrack = $('updateProgressTrack');
      const progressFill = $('updateProgressFill');

      if (upd.updateAvailable && upd.latestVersion) {
        banner.classList.remove('hidden');

        if (upd.status === 'downloading') {
          const pct = Math.max(0, Math.min(100, Number(upd.downloadPercent) || 0));
          bannerText.textContent = `Downloading update v${upd.latestVersion}… ${pct}%`;
          if (upd.totalBytes > 0) {
            const doneMb = (upd.downloadedBytes / (1024 * 1024)).toFixed(1);
            const totalMb = (upd.totalBytes / (1024 * 1024)).toFixed(1);
            const speedText =
              upd.bytesPerSecond > 0
                ? ` · ${(upd.bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`
                : '';
            bannerSub.textContent = `${doneMb} / ${totalMb} MB${speedText}`;
            bannerSub.classList.remove('hidden');
          } else {
            bannerSub.classList.add('hidden');
          }
          progressFill.style.width = `${pct}%`;
          progressTrack.classList.remove('hidden');
          actionBtn.disabled = true;
          actionBtn.textContent = `Downloading… ${pct}%`;
          notesBtn.classList.add('hidden');
        } else if (upd.status === 'downloaded') {
          bannerText.textContent = `Update v${upd.latestVersion} is ready to install`;
          bannerSub.textContent = 'Conspectium will restart automatically after applying the update.';
          bannerSub.classList.remove('hidden');
          progressTrack.classList.add('hidden');
          actionBtn.disabled = false;
          actionBtn.textContent = 'Install & Restart';
          notesBtn.classList.remove('hidden');
        } else if (upd.canInstallInPlace) {
          bannerText.textContent = `Update v${upd.latestVersion} is available (installed: v${upd.currentVersion})`;
          bannerSub.textContent = 'In-place delta update ready — no manual installer needed.';
          bannerSub.classList.remove('hidden');
          progressTrack.classList.add('hidden');
          actionBtn.disabled = false;
          actionBtn.textContent = 'Download Update';
          notesBtn.classList.remove('hidden');
        } else {
          bannerText.textContent = `Update v${upd.latestVersion} is available (installed: v${upd.currentVersion})`;
          bannerSub.classList.add('hidden');
          progressTrack.classList.add('hidden');
          actionBtn.disabled = false;
          actionBtn.textContent = 'Download from GitHub';
          notesBtn.classList.add('hidden');
        }
      } else {
        banner.classList.add('hidden');
      }

      const notice = $('updateStatusNotice');
      if (upd.error) {
        showNotice(notice, upd.error, false);
      } else if (upd.lastCheckManual) {
        if (upd.checking) {
          showNotice(notice, 'Checking GitHub Releases for updates…', true);
        } else if (upd.updateAvailable && upd.latestVersion) {
          notice.classList.add('hidden');
        } else if (upd.checkedAt) {
          showNotice(
            notice,
            `You're up to date (v${upd.currentVersion || ''}).`,
            true
          );
        }
      } else {
        notice.classList.add('hidden');
      }
    }
  }

  async function refreshStatus() {
    try {
      const payload = await api.getStatus();
      renderPayload(payload);
    } catch {
      $('serverStatusText').textContent = 'Unable to query server status';
    }
  }

  async function handleCreateNewProject() {
    setProjectActionButtonsDisabled(true);
    try {
      const name = $('newProjectNameInput').value.trim();
      const res = await api.createNewProject(name);
      if (res?.payload) renderPayload(res.payload);
      if (res?.error) {
        showNotice($('folderNotice'), res.error, false);
      } else if (res && !res.canceled) {
        closeNewProjectPrompt();
        showNotice(
          $('folderNotice'),
          'New blank project created and loaded! Click "Open Wiki in Browser" to start writing.',
          true
        );
      }
    } catch (err) {
      showNotice(
        $('folderNotice'),
        err instanceof Error ? err.message : 'Unable to create new project.',
        false
      );
    } finally {
      await refreshStatus();
    }
  }

  async function handleOpenExistingProject() {
    closeNewProjectPrompt();
    setProjectActionButtonsDisabled(true);
    try {
      const res = await api.openExistingProject();
      if (res?.payload) renderPayload(res.payload);
      if (res?.error) {
        showNotice($('folderNotice'), res.error, false);
      } else if (res && !res.canceled) {
        showNotice(
          $('folderNotice'),
          'Project opened! Click "Open Wiki in Browser" (or focus your open browser tab) to view it.',
          true
        );
      }
    } catch (err) {
      showNotice(
        $('folderNotice'),
        err instanceof Error ? err.message : 'Unable to open project folder.',
        false
      );
    } finally {
      await refreshStatus();
    }
  }

  async function handleDeployExampleProject() {
    closeNewProjectPrompt();
    setProjectActionButtonsDisabled(true);
    try {
      const res = await api.deployExampleProject();
      if (res?.payload) renderPayload(res.payload);
      if (res?.error) {
        showNotice($('folderNotice'), res.error, false);
      } else if (res && !res.canceled) {
        showNotice(
          $('folderNotice'),
          'Example project (Aethelgard Codex) deployed and loaded! Click "Open Wiki in Browser" to explore it.',
          true
        );
      }
    } catch (err) {
      showNotice(
        $('folderNotice'),
        err instanceof Error ? err.message : 'Unable to deploy example project.',
        false
      );
    } finally {
      await refreshStatus();
    }
  }

  $('openBrowserBtn').addEventListener('click', () => {
    void api.openBrowser();
  });

  $('copyLocalBtn').addEventListener('click', async () => {
    await api.copyText(currentLocalUrl);
    flashButton($('copyLocalBtn'), 'Copied');
  });

  $('firstNewProjectBtn').addEventListener('click', openNewProjectPrompt);
  $('newProjectBtn').addEventListener('click', openNewProjectPrompt);
  $('cancelNewProjectBtn').addEventListener('click', closeNewProjectPrompt);
  $('confirmNewProjectBtn').addEventListener('click', () => {
    void handleCreateNewProject();
  });
  $('newProjectNameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleCreateNewProject();
    } else if (e.key === 'Escape') {
      closeNewProjectPrompt();
    }
  });

  $('firstOpenProjectBtn').addEventListener('click', () => {
    void handleOpenExistingProject();
  });
  $('openExistingBtn').addEventListener('click', () => {
    void handleOpenExistingProject();
  });

  $('firstExampleBtn').addEventListener('click', () => {
    void handleDeployExampleProject();
  });
  $('deployExampleBtn').addEventListener('click', () => {
    void handleDeployExampleProject();
  });

  $('openFolderBtn').addEventListener('click', () => {
    void api.openProjectFolder();
  });

  $('openEnvBtn').addEventListener('click', () => {
    void api.openEnvFolder();
  });

  $('reloadEnvBtn').addEventListener('click', async () => {
    const btn = $('reloadEnvBtn');
    btn.disabled = true;
    try {
      const payload = await api.reloadEnv();
      renderPayload(payload);
      if (payload?.status?.ai?.configured) {
        showNotice(
          $('envNotice'),
          `Reloaded .env — ${payload.status.ai.providerLabel} is ready.`,
          true
        );
      } else {
        showNotice(
          $('envNotice'),
          'Reloaded .env, but no API key was found yet. Ensure the file is named ".env" (not ".env.txt") and has GEMINI_API_KEY=... with no leading #.',
          false
        );
      }
    } catch (err) {
      showNotice(
        $('envNotice'),
        err instanceof Error ? err.message : 'Failed to reload .env.',
        false
      );
    } finally {
      btn.disabled = false;
    }
  });

  $('refreshAiModelsBtn').addEventListener('click', async () => {
    const btn = $('refreshAiModelsBtn');
    const prevLabel = btn.textContent;
    btn.disabled = true;
    aiModelPickerDisabled = true;
    closeAiModelMenu();
    updateAiModelPickerDisabled();
    btn.textContent = 'Refreshing…';
    try {
      const res = await api.refreshAiModels();
      if (res?.payload) renderPayload(res.payload);
      if (res?.ok) {
        const count = Number(res.count || 0);
        showNotice(
          $('envNotice'),
          `Loaded ${count} available ${count === 1 ? 'model' : 'models'} from your AI provider.`,
          true
        );
      } else {
        showNotice(
          $('envNotice'),
          res?.error || 'Unable to refresh available AI models.',
          false
        );
      }
    } catch (err) {
      showNotice(
        $('envNotice'),
        err instanceof Error ? err.message : 'Unable to refresh available AI models.',
        false
      );
    } finally {
      btn.textContent = prevLabel;
      btn.disabled = false;
      aiModelPickerDisabled = false;
      updateAiModelPickerDisabled();
    }
  });

  $('prefAllowExternalAccess').addEventListener('change', async (e) => {
    const checkbox = e.target;
    const allow = Boolean(checkbox.checked);
    checkbox.disabled = true;
    try {
      const payload = await api.updatePrefs({ allowExternalAccess: allow });
      renderPayload(payload);
      showNotice(
        $('networkNotice'),
        allow
          ? 'External / LAN access enabled (listening on 0.0.0.0). Set APP_PASSWORD in .env if sharing beyond trusted devices.'
          : 'External access disabled — server is now bound strictly to localhost (127.0.0.1).',
        true
      );
    } catch (err) {
      showNotice(
        $('networkNotice'),
        err instanceof Error ? err.message : 'Unable to switch network binding.',
        false
      );
      await refreshStatus();
    } finally {
      checkbox.disabled = false;
    }
  });

  $('defaultPageStyleSelect').addEventListener('change', async (e) => {
    const selectEl = e.target;
    const styleSetId = selectEl.value;
    const selectedLabel =
      selectEl.options && selectEl.selectedIndex >= 0
        ? selectEl.options[selectEl.selectedIndex].textContent
        : styleSetId;
    selectEl.disabled = true;
    try {
      const res = await api.setDefaultPageStyle(styleSetId);
      if (res?.payload) renderPayload(res.payload);
      if (res?.ok) {
        showNotice(
          $('folderNotice'),
          `Default page style for this project set to "${selectedLabel}".`,
          true
        );
      } else {
        showNotice(
          $('folderNotice'),
          res?.error || 'Could not update default page style for this project.',
          false
        );
      }
    } catch (err) {
      showNotice(
        $('folderNotice'),
        err instanceof Error ? err.message : 'Unable to update default page style.',
        false
      );
      await refreshStatus();
    } finally {
      selectEl.disabled = !Boolean(lastPayload?.status?.hasActiveProject && lastPayload?.status?.dataDir);
    }
  });

  $('defaultThemeSelect').addEventListener('change', async (e) => {
    const theme = e.target.value;
    const payload = await api.setDefaultTheme(theme);
    renderPayload(payload);
    showNotice($('themeNotice'), 'Updated server default wiki theme.', true);
  });

  $('newSharedThemeBtn').addEventListener('click', () => {
    openSharedThemeEditor(null);
  });

  $('cancelSharedThemeBtn').addEventListener('click', closeSharedThemeEditor);

  for (const colorId of [
    'sharedColorBg',
    'sharedColorSidebar',
    'sharedColorHeading',
    'sharedColorText',
    'sharedColorAccent',
  ]) {
    $(colorId).addEventListener('input', updateSharedThemePreview);
  }

  if ($('sharedThemeFontFamily')) {
    $('sharedThemeFontFamily').addEventListener('change', updateSharedThemePreview);
  }
  if ($('sharedThemeFontScale')) {
    $('sharedThemeFontScale').addEventListener('input', updateSharedThemePreview);
  }
  if ($('sharedThemeUiScale')) {
    $('sharedThemeUiScale').addEventListener('input', updateSharedThemePreview);
  }
  if ($('resetSharedFontScaleBtn')) {
    $('resetSharedFontScaleBtn').addEventListener('click', () => {
      if ($('sharedThemeFontScale')) $('sharedThemeFontScale').value = '100';
      updateSharedThemePreview();
    });
  }
  if ($('resetSharedUiScaleBtn')) {
    $('resetSharedUiScaleBtn').addEventListener('click', () => {
      if ($('sharedThemeUiScale')) $('sharedThemeUiScale').value = '100';
      updateSharedThemePreview();
    });
  }

  $('saveSharedThemeBtn').addEventListener('click', async () => {
    const label = $('sharedThemeNameInput').value.trim();
    if (!label) {
      showNotice($('themeNotice'), 'Please enter a name for your custom theme.', false);
      $('sharedThemeNameInput').focus();
      return;
    }
    const fontFamily = $('sharedThemeFontFamily') ? $('sharedThemeFontFamily').value.trim() : '';
    const fontScalePct = $('sharedThemeFontScale')
      ? Number($('sharedThemeFontScale').value) || 100
      : 100;
    const uiScalePct = $('sharedThemeUiScale')
      ? Number($('sharedThemeUiScale').value) || 100
      : 100;

    const themeInput = {
      id: editingThemeId || undefined,
      label,
      colors: {
        bg: $('sharedColorBg').value,
        sidebar: $('sharedColorSidebar').value,
        heading: $('sharedColorHeading').value,
        text: $('sharedColorText').value,
        accent: $('sharedColorAccent').value,
      },
      uiFontFamily: fontFamily || undefined,
      fontScale: fontScalePct / 100,
      uiScale: uiScalePct / 100,
    };
    const res = await api.saveCustomTheme(themeInput);
    if (res?.payload) renderPayload(res.payload);
    if (res?.ok) {
      closeSharedThemeEditor();
      showNotice(
        $('themeNotice'),
        `Saved shared theme "${label}" — available now to all browser users.`,
        true
      );
    } else {
      showNotice($('themeNotice'), res?.error || 'Could not save custom theme.', false);
    }
  });

  function formatModelDisplay(modelObj) {
    if (!modelObj) return selectedAiModelId || 'Default';
    return modelObj.label && modelObj.label !== modelObj.id
      ? `${modelObj.label} (${modelObj.id})`
      : modelObj.id;
  }

  function updateAiModelPickerDisabled() {
    const trigger = $('defaultAiModelTrigger');
    if (trigger) trigger.disabled = aiModelPickerDisabled;
  }

  function closeAiModelMenu() {
    aiModelMenuOpen = false;
    const menu = $('defaultAiModelMenu');
    const trigger = $('defaultAiModelTrigger');
    if (menu) menu.classList.add('hidden');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function openAiModelMenu() {
    if (aiModelPickerDisabled) return;
    aiModelMenuOpen = true;
    const menu = $('defaultAiModelMenu');
    const trigger = $('defaultAiModelTrigger');
    if (menu) {
      menu.classList.remove('hidden');
      const selectedEl = menu.querySelector('.is-selected');
      if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
  }

  async function selectAiModel(modelId) {
    closeAiModelMenu();
    if (!modelId || modelId === selectedAiModelId) return;
    selectedAiModelId = modelId;
    renderAiModelPicker();
    try {
      const payload = await api.setDefaultAiModel(modelId);
      renderPayload(payload);
      showNotice($('envNotice'), `Default AI model set to ${modelId}.`, true);
    } catch (err) {
      showNotice(
        $('envNotice'),
        err instanceof Error ? err.message : 'Unable to update default AI model.',
        false
      );
      await refreshStatus();
    }
  }

  function renderAiModelPicker() {
    const triggerText = $('defaultAiModelTriggerText');
    const menu = $('defaultAiModelMenu');
    if (!triggerText || !menu) return;

    const currentOpt =
      aiModelOptions.find((m) => m.id === selectedAiModelId) ||
      aiModelOptions[0] || { id: selectedAiModelId, label: selectedAiModelId };
    triggerText.textContent = formatModelDisplay(currentOpt);
    updateAiModelPickerDisabled();

    menu.textContent = '';
    for (const m of aiModelOptions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      const isSelected = m.id === selectedAiModelId;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.className = `model-picker-option${isSelected ? ' is-selected' : ''}`;

      const labelEl = document.createElement('span');
      labelEl.className = 'model-picker-option-label';
      labelEl.textContent = m.label || m.id;
      btn.appendChild(labelEl);

      if (m.label && m.label !== m.id) {
        const idEl = document.createElement('span');
        idEl.className = 'model-picker-option-id';
        idEl.textContent = m.id;
        btn.appendChild(idEl);
      }

      btn.addEventListener('click', () => {
        void selectAiModel(m.id);
      });
      menu.appendChild(btn);
    }
  }

  $('defaultAiModelTrigger').addEventListener('click', () => {
    if (aiModelMenuOpen) {
      closeAiModelMenu();
    } else {
      openAiModelMenu();
    }
  });

  document.addEventListener('click', (e) => {
    if (!aiModelMenuOpen) return;
    const picker = $('defaultAiModelPicker');
    if (picker && !picker.contains(e.target)) {
      closeAiModelMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aiModelMenuOpen) {
      closeAiModelMenu();
      $('defaultAiModelTrigger')?.focus();
    }
  });

  $('prefMinimizeToTray').addEventListener('change', async (e) => {
    const payload = await api.updatePrefs({ minimizeToTray: Boolean(e.target.checked) });
    renderPayload(payload);
  });

  $('prefOpenBrowser').addEventListener('change', async (e) => {
    const payload = await api.updatePrefs({ openBrowserOnStartup: Boolean(e.target.checked) });
    renderPayload(payload);
  });

  $('prefStartOnLogin').addEventListener('change', async (e) => {
    const payload = await api.updatePrefs({ startOnLogin: Boolean(e.target.checked) });
    renderPayload(payload);
  });

  $('checkUpdatesBtn').addEventListener('click', async () => {
    const btn = $('checkUpdatesBtn');
    const notice = $('updateStatusNotice');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      const payload = await api.checkUpdates();
      renderPayload(payload);
      const upd = payload?.update;
      if (upd?.updateAvailable && upd.latestVersion) {
        notice.classList.add('hidden');
      } else if (upd?.error) {
        showNotice(notice, upd.error, false);
      } else {
        showNotice(notice, `You're up to date (v${upd?.currentVersion || ''}).`, true);
      }
    } catch {
      showNotice(notice, 'Could not check GitHub Releases right now.', false);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Check for Updates';
    }
  });

  $('downloadUpdateBtn').addEventListener('click', async () => {
    const upd = lastPayload?.update;
    if (!upd) {
      void api.openReleasePage();
      return;
    }
    if (upd.status === 'downloaded' && upd.canInstallInPlace) {
      $('downloadUpdateBtn').disabled = true;
      $('downloadUpdateBtn').textContent = 'Installing…';
      await api.installUpdate();
      return;
    }
    if (upd.canInstallInPlace) {
      $('downloadUpdateBtn').disabled = true;
      $('downloadUpdateBtn').textContent = 'Starting…';
      const payload = await api.downloadUpdate();
      if (payload) renderPayload(payload);
      return;
    }
    void api.openReleasePage();
  });

  $('releaseNotesBtn').addEventListener('click', () => {
    void api.openReleasePage();
  });

  $('hideToTrayBtn').addEventListener('click', () => {
    void api.hideToTray();
  });

  $('quitBtn').addEventListener('click', () => {
    void api.quit();
  });

  api.onRefresh(() => {
    void refreshStatus();
  });

  window.addEventListener('focus', () => {
    void refreshStatus();
  });

  void refreshStatus();
})();
