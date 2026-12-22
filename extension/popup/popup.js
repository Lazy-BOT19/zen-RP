(function () {
  'use strict';

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const Builder = window.ZenRpBuilder;

  let currentState = null;

  const els = {
    toggleEnabled: document.getElementById('toggle-enabled'),
    statusDot: document.getElementById('status-dot'),
    statusTitle: document.getElementById('status-title'),
    statusDetail: document.getElementById('status-detail'),
    btnReconnect: document.getElementById('btn-reconnect'),
    missingBanner: document.getElementById('missing-client-banner'),
    previewCard: document.getElementById('preview-card'),
    emptyCard: document.getElementById('empty-card'),
    previewVerb: document.getElementById('preview-verb'),
    previewSite: document.getElementById('preview-site'),
    previewArtwork: document.getElementById('preview-artwork'),
    previewStateBadge: document.getElementById('preview-state-badge'),
    previewTitle: document.getElementById('preview-title'),
    previewArtist: document.getElementById('preview-artist'),
    previewStateText: document.getElementById('preview-state-text'),
    progressSection: document.getElementById('progress-section'),
    progressFill: document.getElementById('progress-fill'),
    timeElapsed: document.getElementById('time-elapsed'),
    timeRemaining: document.getElementById('time-remaining'),
    toggleYtm: document.getElementById('toggle-ytm'),
    toggleYt: document.getElementById('toggle-yt'),
    toggleUniversal: document.getElementById('toggle-universal'),
    togglePaused: document.getElementById('toggle-paused'),
    siteActionRow: document.getElementById('site-action-row'),
    btnToggleDomain: document.getElementById('btn-toggle-domain'),

    // Settings tab
    inputClientId: document.getElementById('input-client-id'),
    inputYtmId: document.getElementById('input-ytm-id'),
    inputYtId: document.getElementById('input-yt-id'),
    selectDisplayType: document.getElementById('select-display-type'),
    inputPauseTimeout: document.getElementById('input-pause-timeout'),
    toggleRemaining: document.getElementById('toggle-remaining'),
    toggleButtons: document.getElementById('toggle-buttons'),
    togglePosters: document.getElementById('toggle-posters'),
    toggleIncognito: document.getElementById('toggle-incognito'),
    inputIgnored: document.getElementById('input-ignored'),
    btnSave: document.getElementById('btn-save'),
    saveFeedback: document.getElementById('save-feedback'),
  };

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  function renderConnection(state) {
    const { hostState, settings } = state;
    els.statusDot.className = 'dot';

    if (!hostState.hostConnected) {
      els.statusDot.classList.add('err');
      els.statusTitle.textContent = 'Hôte natif non connecté';
      els.statusDetail.textContent = 'Exécutez ./native-host/install.sh puis rechargez';
    } else if (!settings.clientId) {
      els.statusDot.classList.add('warn');
      els.statusTitle.textContent = 'Client ID Discord manquant';
      els.statusDetail.textContent = 'Ajoutez votre Application ID dans Réglages';
    } else if (hostState.discordConnected) {
      els.statusDot.classList.add('ok');
      els.statusTitle.textContent = 'Connecté à Discord';
      const user = hostState.discordUser;
      els.statusDetail.textContent = user
        ? `Compte : ${user.global_name || user.username}`
        : 'IPC Discord actif';
    } else {
      els.statusDot.classList.add('warn');
      els.statusTitle.textContent = hostState.message || 'En attente de Discord…';
      els.statusDetail.textContent = hostState.lastError || 'Vérifiez que l’app Discord est ouverte';
    }

    els.missingBanner.classList.toggle('hidden', Boolean(settings.clientId));
  }

  function renderPreview(state) {
    const media = state.activeMedia;
    if (!media || !state.settings.enabled) {
      els.previewCard.classList.add('hidden');
      els.emptyCard.classList.remove('hidden');
      return;
    }

    els.emptyCard.classList.add('hidden');
    els.previewCard.classList.remove('hidden');

    const isPlaying = media.state === 'playing';
    els.previewVerb.textContent = media.activityType === 2 ? 'Écoute' : 'Regarde';
    els.previewSite.textContent = media.siteName || media.hostname || 'Web';
    els.previewTitle.textContent = media.title || 'Média sans titre';
    els.previewArtist.textContent =
      media.mediaKind === 'music' && media.album
        ? `${media.artist} — ${media.album}`
        : media.artist || media.siteName || '';

    const art =
      media.artwork ||
      (media.hostname
        ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(media.hostname)}&sz=128`
        : '../icons/icon-96.svg');
    if (els.previewArtwork.src !== art) {
      els.previewArtwork.src = art;
    }

    els.previewStateBadge.className = 'state-badge';
    if (media.isLive && isPlaying) {
      els.previewStateBadge.classList.add('live');
      els.previewStateBadge.textContent = '●';
      els.previewStateText.textContent = '🔴 En direct';
    } else if (isPlaying) {
      els.previewStateBadge.textContent = '▶';
      els.previewStateText.textContent = '▶ En lecture';
    } else {
      els.previewStateBadge.classList.add('paused');
      els.previewStateBadge.textContent = '⏸';
      els.previewStateText.textContent = '⏸ En pause';
    }

    updateLiveProgress(media);
  }

  function updateLiveProgress(media) {
    if (!media) return;
    const nowMs = Date.now();
    const cur = Builder.estimateCurrentTime(media, nowMs);
    const hasDur =
      !media.isLive &&
      typeof media.duration === 'number' &&
      Number.isFinite(media.duration) &&
      media.duration > 0;

    if (media.isLive) {
      els.progressSection.classList.remove('hidden');
      els.progressFill.style.width = '100%';
      els.timeElapsed.textContent = cur !== null ? Builder.formatDuration(cur) : 'LIVE';
      els.timeRemaining.textContent = 'En direct';
    } else if (hasDur && cur !== null) {
      els.progressSection.classList.remove('hidden');
      const pct = Math.min(100, Math.max(0, (cur / media.duration) * 100));
      const rem = Math.max(0, media.duration - cur);
      els.progressFill.style.width = `${pct.toFixed(1)}%`;
      els.timeElapsed.textContent = Builder.formatDuration(cur);
      els.timeRemaining.textContent = `-${Builder.formatDuration(rem)} restant`;
    } else {
      els.progressSection.classList.add('hidden');
    }
  }

  function renderControls(state) {
    const s = state.settings;
    els.toggleEnabled.checked = s.enabled !== false;
    els.toggleYtm.checked = s.enableYouTubeMusic !== false;
    els.toggleYt.checked = s.enableYouTube !== false;
    els.toggleUniversal.checked = s.enableUniversal !== false;
    els.togglePaused.checked = s.showPaused !== false;

    const host = state.currentTab && state.currentTab.hostname;
    if (host) {
      const ignored = Builder.isDomainIgnored(host, s.ignoredDomains);
      els.siteActionRow.classList.remove('hidden');
      els.btnToggleDomain.textContent = ignored
        ? `Réactiver sur ${host}`
        : `Ignorer ce site (${host})`;
      els.btnToggleDomain.dataset.domain = host;
    } else {
      els.siteActionRow.classList.add('hidden');
    }
  }

  function hydrateSettingsForm(s) {
    els.inputClientId.value = s.clientId || '';
    els.inputYtmId.value = s.youtubeMusicClientId || '';
    els.inputYtId.value = s.youtubeClientId || '';
    els.selectDisplayType.value = String(s.statusDisplayType ?? 2);
    els.inputPauseTimeout.value = String(s.pauseTimeoutMinutes ?? 10);
    els.toggleRemaining.checked = s.showRemainingTime !== false;
    els.toggleButtons.checked = s.showButtons !== false;
    els.togglePosters.checked = s.autoFetchPosters !== false;
    els.toggleIncognito.checked = Boolean(s.allowIncognito);
    els.inputIgnored.value = (s.ignoredDomains || []).join('\n');
  }

  async function refreshState(populateForm = false) {
    try {
      const state = await ext.runtime.sendMessage({ type: 'GET_POPUP_STATE' });
      if (!state) return;
      currentState = state;
      renderConnection(state);
      renderPreview(state);
      renderControls(state);
      if (populateForm) {
        hydrateSettingsForm(state.settings);
      }
    } catch {
      // ignore
    }
  }

  async function updatePatch(patch) {
    await ext.runtime.sendMessage({ type: 'UPDATE_SETTINGS', patch });
    await refreshState(false);
  }

  // Event listeners
  els.toggleEnabled.addEventListener('change', () =>
    updatePatch({ enabled: els.toggleEnabled.checked })
  );
  els.toggleYtm.addEventListener('change', () =>
    updatePatch({ enableYouTubeMusic: els.toggleYtm.checked })
  );
  els.toggleYt.addEventListener('change', () =>
    updatePatch({ enableYouTube: els.toggleYt.checked })
  );
  els.toggleUniversal.addEventListener('change', () =>
    updatePatch({ enableUniversal: els.toggleUniversal.checked })
  );
  els.togglePaused.addEventListener('change', () =>
    updatePatch({ showPaused: els.togglePaused.checked })
  );

  els.btnToggleDomain.addEventListener('click', async () => {
    const domain = els.btnToggleDomain.dataset.domain;
    if (!domain) return;
    await ext.runtime.sendMessage({ type: 'TOGGLE_IGNORE_DOMAIN', domain });
    await refreshState(true);
  });

  els.btnReconnect.addEventListener('click', async () => {
    await ext.runtime.sendMessage({ type: 'RECONNECT_NATIVE' });
    await ext.runtime.sendMessage({ type: 'FORCE_REFRESH_TABS' });
    setTimeout(() => refreshState(false), 400);
  });

  els.btnSave.addEventListener('click', async () => {
    const ignored = els.inputIgnored.value
      .split(/\r?\n/)
      .map((l) => l.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
      .filter(Boolean);

    const patch = {
      clientId: els.inputClientId.value.trim(),
      youtubeMusicClientId: els.inputYtmId.value.trim(),
      youtubeClientId: els.inputYtId.value.trim(),
      statusDisplayType: Number(els.selectDisplayType.value),
      pauseTimeoutMinutes: Math.max(0, Number(els.inputPauseTimeout.value) || 0),
      showRemainingTime: els.toggleRemaining.checked,
      showButtons: els.toggleButtons.checked,
      autoFetchPosters: els.togglePosters.checked,
      allowIncognito: els.toggleIncognito.checked,
      ignoredDomains: ignored,
    };

    await ext.runtime.sendMessage({ type: 'UPDATE_SETTINGS', patch });
    els.saveFeedback.textContent = 'Enregistré ✓';
    setTimeout(() => {
      els.saveFeedback.textContent = '';
    }, 2000);
    await refreshState(false);
  });

  // Live progress bar ticker while popup is open
  setInterval(() => {
    if (currentState && currentState.activeMedia) {
      updateLiveProgress(currentState.activeMedia);
    }
  }, 1000);

  // Periodic sync with background
  setInterval(() => refreshState(false), 2500);

  // Initial load
  ext.runtime.sendMessage({ type: 'FORCE_REFRESH_TABS' }).catch(() => {});
  refreshState(true);
})();
