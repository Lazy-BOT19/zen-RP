(function () {
  'use strict';

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  const Builder = window.ZenRpBuilder;
  const PosterResolver = window.ZenRpPosterResolver;
  const NATIVE_HOST_NAME = 'zen_rp';

  const posterResolver = PosterResolver
    ? PosterResolver.createPosterResolver()
    : null;

  let settings = Object.assign({}, Builder.DEFAULT_SETTINGS);
  let activeTabId = null;

  // Map key: `${tabId}:${frameId}` -> { tabId, frameId, incognito, media, updatedAt, pausedAt }
  const mediaRegistry = new Map();

  // Cache parent-page metadata per tabId: `${tabId}` -> { url, meta }
  const topPageMetaCache = new Map();

  // Native Messaging Host state
  let nativePort = null;
  let nativeReconnectTimer = null;
  let hostState = {
    hostConnected: false,
    discordConnected: false,
    discordUser: null,
    message: 'Connexion à l’hôte natif…',
    lastError: null,
  };

  let currentPresenceEntry = null;
  let lastSentKey = null;

  // --- Settings persistence ---

  async function loadSettings() {
    try {
      const stored = await ext.storage.local.get('zenRpSettings');
      if (stored && stored.zenRpSettings) {
        settings = Object.assign({}, Builder.DEFAULT_SETTINGS, stored.zenRpSettings);
      }
    } catch {
      settings = Object.assign({}, Builder.DEFAULT_SETTINGS);
    }
  }

  async function saveSettings(patch) {
    settings = Object.assign({}, settings, patch);
    await ext.storage.local.set({ zenRpSettings: settings });
    if (nativePort && settings.clientId) {
      sendNative({ type: 'INIT', clientId: settings.clientId });
    }
    evaluateAndSync(true);
    return settings;
  }

  // --- Native Messaging Host connection ---

  function sendNative(msg) {
    if (!nativePort) return false;
    try {
      nativePort.postMessage(msg);
      return true;
    } catch {
      return false;
    }
  }

  function connectNativeHost() {
    if (nativePort) return;
    if (nativeReconnectTimer) {
      clearTimeout(nativeReconnectTimer);
      nativeReconnectTimer = null;
    }

    try {
      nativePort = ext.runtime.connectNative(NATIVE_HOST_NAME);
    } catch (err) {
      hostState.hostConnected = false;
      hostState.discordConnected = false;
      hostState.message = 'Hôte natif non installé';
      hostState.lastError = err ? err.message : String(err);
      scheduleNativeReconnect(8000);
      updateToolbarBadge();
      return;
    }

    hostState.hostConnected = true;
    hostState.lastError = null;
    hostState.message = 'Hôte natif connecté, en attente de Discord…';

    nativePort.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'HOST_READY') {
        hostState.hostConnected = true;
        if (settings.clientId) {
          sendNative({ type: 'INIT', clientId: settings.clientId });
        } else {
          hostState.message = 'Configurez un Discord Client ID';
        }
        evaluateAndSync(true);
      } else if (msg.type === 'STATUS') {
        hostState.hostConnected = true;
        hostState.discordConnected = Boolean(msg.connected);
        hostState.discordUser = msg.user || null;
        hostState.message = msg.message || (msg.connected ? 'Connecté à Discord' : 'En attente de Discord');
        if (msg.connected) {
          hostState.lastError = null;
          evaluateAndSync(true);
        }
      } else if (msg.type === 'ERROR') {
        hostState.lastError = (msg.error && msg.error.message) || 'Erreur Discord RPC';
      }

      updateToolbarBadge();
    });

    nativePort.onDisconnect.addListener((port) => {
      const err = (port && port.error) || ext.runtime.lastError;
      nativePort = null;
      hostState.hostConnected = false;
      hostState.discordConnected = false;
      hostState.discordUser = null;
      hostState.lastError = err ? err.message : 'Connexion hôte natif interrompue';
      hostState.message = 'Hôte natif déconnecté (lancez install.sh)';
      lastSentKey = null;
      updateToolbarBadge();
      scheduleNativeReconnect(6000);
    });

    // Trigger initial status handshake
    if (settings.clientId) {
      sendNative({ type: 'INIT', clientId: settings.clientId });
    } else {
      sendNative({ type: 'STATUS' });
    }
    updateToolbarBadge();
  }

  function scheduleNativeReconnect(delayMs) {
    if (nativeReconnectTimer) return;
    nativeReconnectTimer = setTimeout(() => {
      nativeReconnectTimer = null;
      connectNativeHost();
    }, delayMs);
  }

  // --- Badge visual indicator ---

  function updateToolbarBadge() {
    if (!ext.browserAction || !ext.browserAction.setBadgeText) return;
    try {
      if (!settings.enabled) {
        ext.browserAction.setBadgeText({ text: 'OFF' });
        ext.browserAction.setBadgeBackgroundColor({ color: '#64748b' });
      } else if (!hostState.hostConnected || !settings.clientId) {
        ext.browserAction.setBadgeText({ text: '!' });
        ext.browserAction.setBadgeBackgroundColor({ color: '#ef4444' });
      } else if (currentPresenceEntry && currentPresenceEntry.media) {
        const isPlaying = currentPresenceEntry.media.state === 'playing';
        ext.browserAction.setBadgeText({ text: isPlaying ? '▶' : '⏸' });
        ext.browserAction.setBadgeBackgroundColor({
          color: isPlaying ? '#22c55e' : '#f59e0b',
        });
      } else {
        ext.browserAction.setBadgeText({ text: '' });
      }
    } catch {
      // ignore
    }
  }

  // --- Enrich subframe & streaming media with parent tab metadata + free poster APIs ---

  function isGenericOrMissingArtwork(artwork, mediaObj = null) {
    if (mediaObj && mediaObj._artworkIsFallback) return true;
    if (!artwork || typeof artwork !== 'string') return true;
    return /favicon|s2\/favicons|\/logo|site-logo|placeholder|\.ico($|\?)/i.test(artwork);
  }

  function formatHostnameLabel(hostname) {
    if (!hostname) return 'Web';
    const cleaned = hostname.replace(/^www\./i, '').replace(/^m\./i, '').split('.')[0];
    return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : hostname;
  }

  async function getTopFrameMeta(tab) {
    if (!tab || typeof tab.id !== 'number') return null;
    const cached = topPageMetaCache.get(tab.id);
    if (cached && cached.url === tab.url) {
      return cached.meta;
    }
    try {
      const meta = await ext.tabs.sendMessage(
        tab.id,
        { type: 'GET_PAGE_META' },
        { frameId: 0 }
      );
      if (meta && typeof meta === 'object') {
        topPageMetaCache.set(tab.id, { url: tab.url || '', meta });
        return meta;
      }
    } catch {
      // Top frame might not have content script ready
    }
    return null;
  }

  function enrichWithTabMetadata(media, tab, topMeta = null) {
    if (!media || !tab) return media;
    const enriched = Object.assign({}, media);

    if (enriched.isSubframe) {
      if (tab.url && /^https?:\/\//i.test(tab.url)) {
        try {
          const u = new URL(tab.url);
          enriched.url = tab.url;
          enriched.hostname = u.hostname;
          if (enriched.platform === 'universal') {
            enriched.siteName = formatHostnameLabel(u.hostname);
          }
        } catch {
          // ignore
        }
      }

      // Prefer parent page heading / tab title over iframe's generic player title (e.g. "Vidcloud", "Player")
      const parentTitle =
        (topMeta && topMeta.heading && topMeta.heading.length >= 2 && topMeta.heading) ||
        (tab.title && tab.title.replace(/^\(\d+\)\s*/, '').trim()) ||
        (topMeta && topMeta.ogTitle) ||
        '';

      if (parentTitle) {
        enriched.title = parentTitle;
      }

      // Keep raw parent tab title as hint for episode numbers (e.g. S01E03) if heading didn't include them
      if (tab.title) {
        enriched._rawTabTitle = tab.title;
      }

      if (isGenericOrMissingArtwork(enriched.artwork, enriched)) {
        if (topMeta && topMeta.poster) {
          enriched.artwork = topMeta.poster;
          enriched._artworkIsFallback = false;
        } else if (tab.favIconUrl && /^https?:\/\//i.test(tab.favIconUrl)) {
          enriched.artwork = tab.favIconUrl;
          enriched._artworkIsFallback = true;
        }
      }
    }

    // Clean streaming title clutter & extract SxxExx / episode info for universal videos
    if (
      PosterResolver &&
      enriched.platform === 'universal' &&
      enriched.mediaKind === 'video'
    ) {
      const rawForParsing =
        enriched._rawTabTitle && enriched.isSubframe
          ? enriched._rawTabTitle
          : enriched.title;
      const parsedFromTab = PosterResolver.parseStreamingTitle(
        rawForParsing,
        enriched.hostname
      );
      const parsedFromTitle = PosterResolver.parseStreamingTitle(
        enriched.title,
        enriched.hostname
      );

      const bestCleanTitle =
        (parsedFromTitle.cleanTitle && parsedFromTitle.cleanTitle.length >= 2
          ? parsedFromTitle.cleanTitle
          : parsedFromTab.cleanTitle) || enriched.title;
      const episodeLabel = parsedFromTitle.episodeLabel || parsedFromTab.episodeLabel;

      if (parsedFromTitle.wasCleaned || enriched.isSubframe) {
        enriched.title = bestCleanTitle;
      }

      if (episodeLabel) {
        enriched.artist = episodeLabel;
      } else if (
        enriched.isSubframe &&
        (!enriched.artist || enriched.artist === media.hostname || /player|embed|cloud/i.test(enriched.artist))
      ) {
        enriched.artist = '';
      }

      enriched._posterQuery = bestCleanTitle;
      enriched._posterYear = parsedFromTitle.year || parsedFromTab.year || null;
      enriched._episodeLabel = episodeLabel || '';
    }

    return enriched;
  }

  async function maybeFetchExternalPoster(key, tab, entryMedia) {
    if (!posterResolver || settings.autoFetchPosters === false) return;
    if (!entryMedia || entryMedia.platform !== 'universal' || entryMedia.mediaKind !== 'video') {
      return;
    }

    // Fetch parent frame meta first if this came from a subframe
    let topMeta = null;
    if (entryMedia.isSubframe) {
      topMeta = await getTopFrameMeta(tab);
      if (topMeta) {
        const current = mediaRegistry.get(key);
        if (!current) return;
        const reEnriched = enrichWithTabMetadata(current.media, tab, topMeta);
        current.media = reEnriched;
        entryMedia = reEnriched;
        evaluateAndSync(false);
      }
    }

    // If we already have a real non-generic poster (e.g. from parent page DOM), no external API call needed
    if (!isGenericOrMissingArtwork(entryMedia.artwork, entryMedia)) {
      return;
    }

    const queryTitle = entryMedia._posterQuery || entryMedia.title;
    if (!queryTitle || queryTitle.length < 2) return;

    const { parsed, result } = await posterResolver.resolve(
      entryMedia._rawTabTitle || queryTitle,
      entryMedia.hostname
    );
    if (!result || !result.artwork) return;

    // Apply poster to the live registry entry if it still matches this media
    const latest = mediaRegistry.get(key);
    if (!latest || !latest.media) return;
    const latestQuery = latest.media._posterQuery || latest.media.title;
    if (latestQuery !== queryTitle && latest.media.title !== entryMedia.title) {
      return;
    }

    latest.media = Object.assign({}, latest.media, {
      artwork: result.artwork,
      _artworkIsFallback: false,
      title: result.matchedTitle || latest.media.title,
      artist:
        latest.media._episodeLabel || parsed.episodeLabel
          ? latest.media._episodeLabel || parsed.episodeLabel
          : result.year && latest.media.isSubframe
            ? String(result.year)
            : latest.media.artist,
    });

    evaluateAndSync(false);
  }

  // --- Selection & RPC Synchronization ---

  function evaluateAndSync(forceSend = false) {
    const nowMs = Date.now();
    const chosen = Builder.selectBestMedia(Array.from(mediaRegistry.values()), {
      settings,
      activeTabId,
      nowMs,
    });

    currentPresenceEntry = chosen;

    if (!chosen || !chosen.media) {
      if (lastSentKey !== 'CLEARED' || forceSend) {
        lastSentKey = 'CLEARED';
        sendNative({ type: 'CLEAR_ACTIVITY' });
      }
      updateToolbarBadge();
      return;
    }

    const clientId = Builder.resolveClientId(chosen.media, settings);
    if (!clientId) {
      updateToolbarBadge();
      return;
    }

    const activity = Builder.buildActivityPayload(chosen.media, {
      settings,
      nowMs,
    });

    if (!activity) return;

    // Deduplicate identical RPC payloads (tolerating 2s timestamp jitter)
    const tsBucket = activity.timestamps
      ? [
          activity.timestamps.start ? Math.round(activity.timestamps.start / 2) : null,
          activity.timestamps.end ? Math.round(activity.timestamps.end / 2) : null,
        ]
      : null;

    const sendKey = JSON.stringify([
      clientId,
      activity.type,
      activity.details,
      activity.state,
      activity.status_display_type,
      activity.assets,
      activity.buttons,
      tsBucket,
    ]);

    if (forceSend || sendKey !== lastSentKey) {
      lastSentKey = sendKey;
      sendNative({
        type: 'SET_ACTIVITY',
        clientId,
        activity,
      });
    }

    updateToolbarBadge();
  }

  // --- Tab & Message Listeners ---

  ext.tabs.onActivated.addListener((info) => {
    activeTabId = info.tabId;
    evaluateAndSync(false);
  });

  ext.tabs.onRemoved.addListener((tabId) => {
    topPageMetaCache.delete(tabId);
    let changed = false;
    for (const key of mediaRegistry.keys()) {
      if (key.startsWith(`${tabId}:`)) {
        mediaRegistry.delete(key);
        changed = true;
      }
    }
    if (changed) evaluateAndSync(false);
  });

  ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading' && changeInfo.url) {
      topPageMetaCache.delete(tabId);
      let changed = false;
      for (const key of mediaRegistry.keys()) {
        if (key.startsWith(`${tabId}:`)) {
          mediaRegistry.delete(key);
          changed = true;
        }
      }
      if (changed) evaluateAndSync(false);
    }
  });

  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'MEDIA_UPDATE') {
      const tab = sender && sender.tab;
      if (!tab || typeof tab.id !== 'number') return false;
      const frameId = typeof sender.frameId === 'number' ? sender.frameId : 0;
      const key = `${tab.id}:${frameId}`;

      if (!msg.media) {
        if (mediaRegistry.delete(key)) {
          evaluateAndSync(false);
        }
        return false;
      }

      const nowMs = Date.now();
      const prev = mediaRegistry.get(key);
      const cachedTop = topPageMetaCache.get(tab.id);
      const topMeta = cachedTop && cachedTop.url === tab.url ? cachedTop.meta : null;
      const enriched = enrichWithTabMetadata(msg.media, tab, topMeta);

      // Preserve already-resolved external poster across subsequent 2s polling heartbeats
      if (
        prev &&
        prev.media &&
        !isGenericOrMissingArtwork(prev.media.artwork, prev.media) &&
        isGenericOrMissingArtwork(enriched.artwork, enriched) &&
        (prev.media._posterQuery || prev.media.title) === (enriched._posterQuery || enriched.title)
      ) {
        enriched.artwork = prev.media.artwork;
        enriched._artworkIsFallback = false;
        if (prev.media.title && prev.media.title.length >= 2) {
          enriched.title = prev.media.title;
        }
        if (prev.media.artist) {
          enriched.artist = prev.media.artist;
        }
      }

      let pausedAt = null;
      if (enriched.state !== 'playing') {
        pausedAt = prev && prev.pausedAt ? prev.pausedAt : nowMs;
      }

      mediaRegistry.set(key, {
        tabId: tab.id,
        frameId,
        incognito: Boolean(tab.incognito),
        media: enriched,
        updatedAt: nowMs,
        pausedAt,
      });

      evaluateAndSync(false);

      // Asynchronously enrich with parent-page poster and/or free IMDb/TVmaze/Jikan API
      if (isGenericOrMissingArtwork(enriched.artwork, enriched)) {
        maybeFetchExternalPoster(key, tab, enriched).catch(() => {});
      }
      return false;
    }

    if (msg.type === 'GET_POPUP_STATE') {
      (async () => {
        let currentTab = null;
        try {
          const tabs = await ext.tabs.query({ active: true, currentWindow: true });
          if (tabs && tabs[0]) {
            currentTab = {
              id: tabs[0].id,
              url: tabs[0].url || '',
              hostname: (() => {
                try {
                  return new URL(tabs[0].url).hostname;
                } catch {
                  return '';
                }
              })(),
            };
          }
        } catch {
          // ignore
        }

        const media = currentPresenceEntry ? currentPresenceEntry.media : null;
        const previewActivity = media
          ? Builder.buildActivityPayload(media, { settings, nowMs: Date.now() })
          : null;

        sendResponse({
          settings,
          hostState,
          activeMedia: media,
          previewActivity,
          currentTab,
          detectedCount: mediaRegistry.size,
        });
      })();
      return true;
    }

    if (msg.type === 'UPDATE_SETTINGS') {
      saveSettings(msg.patch || {}).then((updated) => {
        sendResponse({ ok: true, settings: updated });
      });
      return true;
    }

    if (msg.type === 'TOGGLE_IGNORE_DOMAIN') {
      const domain = String(msg.domain || '')
        .trim()
        .toLowerCase()
        .replace(/^www\./, '');
      if (!domain) {
        sendResponse({ ok: false });
        return false;
      }
      const list = Array.isArray(settings.ignoredDomains)
        ? settings.ignoredDomains.slice()
        : [];
      const idx = list.findIndex((d) => d.toLowerCase() === domain);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(domain);
      }
      saveSettings({ ignoredDomains: list }).then((updated) => {
        sendResponse({ ok: true, settings: updated });
      });
      return true;
    }

    if (msg.type === 'RECONNECT_NATIVE') {
      if (nativePort) {
        try {
          nativePort.disconnect();
        } catch {
          // ignore
        }
        nativePort = null;
      }
      connectNativeHost();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'FORCE_REFRESH_TABS') {
      ext.tabs.query({}).then((tabs) => {
        for (const t of tabs) {
          ext.tabs.sendMessage(t.id, { type: 'REQUEST_MEDIA_SYNC' }).catch(() => {});
        }
      });
      evaluateAndSync(true);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // Periodic housekeeping (expires paused timeout & stale entries)
  setInterval(() => {
    evaluateAndSync(false);
  }, 5000);

  // Boot
  (async function init() {
    await loadSettings();
    try {
      const tabs = await ext.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0]) activeTabId = tabs[0].id;
    } catch {
      // ignore
    }
    connectNativeHost();
  })();
})();
