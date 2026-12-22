(function (root) {
  'use strict';

  const DEFAULT_SETTINGS = {
    enabled: true,
    clientId: '',
    youtubeMusicClientId: '',
    youtubeClientId: '',
    enableYouTubeMusic: true,
    enableYouTube: true,
    enableUniversal: true,
    showPaused: true,
    pauseTimeoutMinutes: 10, // 0 = never auto-clear paused media
    showRemainingTime: true,
    showPlaybackBadgeInState: true,
    showButtons: true,
    autoFetchPosters: true,
    allowIncognito: false,
    statusDisplayType: 2, // 0 = App Name, 1 = State, 2 = Details
    ignoredDomains: [],
  };

  function clampDiscordText(text, maxLen = 128) {
    if (text === null || text === undefined) return '';
    let str = String(text).replace(/\s+/g, ' ').trim();
    if (!str) return '';
    if (str.length > maxLen) {
      str = str.slice(0, maxLen - 1).trimEnd() + '…';
    }
    // Discord RPC rejects strings shorter than 2 characters in details/state/large_text/small_text
    if (str.length === 1) {
      str = str + '\u200B';
    }
    return str;
  }

  function formatDuration(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
      return '';
    }
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (hrs > 0) {
      return `${hrs}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  }

  function isSafeHttpUrl(url, maxLen = 512) {
    if (!url || typeof url !== 'string') return false;
    if (url.length > maxLen) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function isDomainIgnored(hostname, ignoredDomains) {
    if (!hostname || !Array.isArray(ignoredDomains) || ignoredDomains.length === 0) {
      return false;
    }
    const h = hostname.toLowerCase().replace(/^www\./, '');
    return ignoredDomains.some((entry) => {
      const clean = String(entry || '').trim().toLowerCase().replace(/^www\./, '');
      if (!clean) return false;
      return h === clean || h.endsWith('.' + clean);
    });
  }

  function isPlatformEnabled(media, settings) {
    if (!media) return false;
    if (media.platform === 'youtube-music') return settings.enableYouTubeMusic !== false;
    if (media.platform === 'youtube') return settings.enableYouTube !== false;
    return settings.enableUniversal !== false;
  }

  function resolveClientId(media, settings) {
    if (!media) return (settings.clientId || '').trim();
    if (media.platform === 'youtube-music' && settings.youtubeMusicClientId) {
      return settings.youtubeMusicClientId.trim();
    }
    if (media.platform === 'youtube' && settings.youtubeClientId) {
      return settings.youtubeClientId.trim();
    }
    return (settings.clientId || '').trim();
  }

  /**
   * Estimate live playback position (in seconds) given a media snapshot and current wall clock.
   */
  function estimateCurrentTime(media, nowMs = Date.now()) {
    if (!media || typeof media.currentTime !== 'number' || !Number.isFinite(media.currentTime)) {
      return null;
    }
    let pos = media.currentTime;
    if (media.state === 'playing' && typeof media.detectedAt === 'number') {
      const elapsedSec = Math.max(0, (nowMs - media.detectedAt) / 1000);
      pos += elapsedSec * (media.playbackRate || 1);
      if (typeof media.duration === 'number' && Number.isFinite(media.duration) && pos > media.duration) {
        pos = media.duration;
      }
    }
    return Math.max(0, pos);
  }

  /**
   * Select the highest-priority active media entry across all open tabs/frames.
   */
  function selectBestMedia(entries, options = {}) {
    const settings = Object.assign({}, DEFAULT_SETTINGS, options.settings || {});
    const activeTabId = options.activeTabId ?? null;
    const nowMs = options.nowMs ?? Date.now();
    const pauseTimeoutMs =
      settings.pauseTimeoutMinutes > 0 ? settings.pauseTimeoutMinutes * 60 * 1000 : Infinity;

    if (!settings.enabled) return null;

    let best = null;
    let bestScore = -Infinity;

    for (const entry of entries) {
      if (!entry || !entry.media) continue;
      const m = entry.media;

      if (entry.incognito && !settings.allowIncognito) continue;
      if (!isPlatformEnabled(m, settings)) continue;
      if (isDomainIgnored(m.hostname, settings.ignoredDomains)) continue;
      if (!m.title || !m.title.trim()) continue;

      const isPlaying = m.state === 'playing';
      if (!isPlaying) {
        if (!settings.showPaused) continue;
        const pausedSince = entry.pausedAt || entry.updatedAt || m.detectedAt || nowMs;
        if (nowMs - pausedSince > pauseTimeoutMs) continue;
      }

      // Discard stale entries that haven't sent an update or heartbeat in > 90s while supposedly playing
      if (isPlaying && entry.updatedAt && nowMs - entry.updatedAt > 90000) {
        continue;
      }

      let score = 0;
      if (isPlaying) {
        score += 10000;
        if (!m.isMuted) score += 2000;
      } else {
        score += 1000;
      }

      if (activeTabId !== null && entry.tabId === activeTabId) {
        score += 600;
      }

      // Prefer dedicated extractors slightly over generic subframe matches when tied
      if (m.platform === 'youtube-music' || m.platform === 'youtube') {
        score += 200;
      }
      if (!m.isSubframe) {
        score += 100;
      }

      // Recency tie-breaker (up to 50 points)
      const ageSec = Math.max(0, (nowMs - (entry.updatedAt || nowMs)) / 1000);
      score += Math.max(0, 50 - ageSec * 0.1);

      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }

    return best;
  }

  /**
   * Build the Discord SET_ACTIVITY payload for a media object.
   */
  function buildActivityPayload(media, options = {}) {
    if (!media || !media.title) return null;

    const settings = Object.assign({}, DEFAULT_SETTINGS, options.settings || {});
    const nowMs = options.nowMs ?? Date.now();
    const nowSec = Math.floor(nowMs / 1000);

    const isPlaying = media.state === 'playing';
    const rate = media.playbackRate && media.playbackRate > 0 ? media.playbackRate : 1;
    const currentTime = estimateCurrentTime(media, nowMs);
    const hasDuration =
      !media.isLive &&
      typeof media.duration === 'number' &&
      Number.isFinite(media.duration) &&
      media.duration > 0;
    const remainingSec =
      hasDuration && currentTime !== null ? Math.max(0, media.duration - currentTime) : null;

    // 1. Details line (Track / Video Title)
    const details = clampDiscordText(media.title, 128);

    // 2. Base artist / channel / subtitle (keep album for line 3 / large_text to avoid duplication)
    const siteName = media.siteName || media.hostname || 'Zen Browser';
    let baseState = (media.artist || '').trim();
    if (baseState.toLowerCase() === siteName.toLowerCase()) {
      baseState = '';
    }

    // 3. Playback state & remaining time text (displayed once in state)
    let playbackLabel = '';
    if (media.isLive && isPlaying) {
      playbackLabel = '🔴 En direct';
    } else if (isPlaying) {
      playbackLabel = '▶ En lecture';
    } else {
      const remStr =
        settings.showRemainingTime && remainingSec !== null
          ? ` (-${formatDuration(remainingSec)})`
          : '';
      playbackLabel = `⏸ En pause${remStr}`;
    }

    let stateText = baseState;
    if (settings.showPlaybackBadgeInState || !isPlaying || media.isLive) {
      stateText = baseState ? `${baseState} · ${playbackLabel}` : playbackLabel;
    } else if (!stateText) {
      stateText = siteName;
    }
    const state = clampDiscordText(stateText, 128);

    // 4. Timestamps (Discord IPC expects Unix seconds)
    let timestamps;
    if (isPlaying && settings.showRemainingTime) {
      if (media.isLive) {
        const startSec =
          currentTime !== null ? Math.max(0, Math.floor(nowSec - currentTime)) : nowSec;
        timestamps = { start: startSec };
      } else if (hasDuration && currentTime !== null) {
        const startSec = Math.max(0, Math.floor(nowSec - currentTime / rate));
        const endSec = Math.max(startSec + 1, Math.floor(nowSec + remainingSec / rate));
        timestamps = {
          start: startSec,
          end: endSec,
        };
      } else if (currentTime !== null) {
        timestamps = {
          start: Math.max(0, Math.floor(nowSec - currentTime / rate)),
        };
      }
    }

    // 5. Assets (artwork + clean 3rd line: Album / Site name — never repeating playback state)
    const assets = {};
    if (isSafeHttpUrl(media.artwork, 256)) {
      assets.large_image = media.artwork;
    } else if (media.hostname) {
      const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
        media.hostname
      )}&sz=128`;
      if (faviconUrl.length <= 256) {
        assets.large_image = faviconUrl;
      }
    }

    const largeTextParts = [];
    if (
      media.mediaKind === 'music' &&
      media.album &&
      media.album.toLowerCase() !== media.title.toLowerCase()
    ) {
      largeTextParts.push(media.album);
    }
    largeTextParts.push(siteName);
    assets.large_text = clampDiscordText(largeTextParts.join(' · '), 128);

    // 6. Optional clickable button
    const buttons = [];
    if (settings.showButtons && isSafeHttpUrl(media.url, 512)) {
      let label = `Ouvrir sur ${media.siteName || 'le web'}`;
      if (media.platform === 'youtube-music') label = 'Écouter sur YouTube Music';
      else if (media.platform === 'youtube') label = 'Regarder sur YouTube';
      else if (media.mediaKind === 'music') label = `Écouter sur ${media.siteName || 'le web'}`;
      else label = `Regarder sur ${media.siteName || 'le web'}`;

      buttons.push({
        label: clampDiscordText(label, 32),
        url: media.url,
      });
    }

    // 7. Assemble final Discord SET_ACTIVITY object
    const activity = {
      type: media.activityType === 2 ? 2 : 3, // 2 = Listening, 3 = Watching
      details,
      state,
      assets,
      instance: false,
    };

    if (
      settings.statusDisplayType === 0 ||
      settings.statusDisplayType === 1 ||
      settings.statusDisplayType === 2
    ) {
      activity.status_display_type = settings.statusDisplayType;
    }

    if (timestamps) {
      activity.timestamps = timestamps;
    }

    if (buttons.length > 0) {
      activity.buttons = buttons;
    }

    return activity;
  }

  const exported = {
    DEFAULT_SETTINGS,
    clampDiscordText,
    formatDuration,
    isSafeHttpUrl,
    isDomainIgnored,
    isPlatformEnabled,
    resolveClientId,
    estimateCurrentTime,
    selectBestMedia,
    buildActivityPayload,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.ZenRpBuilder = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
