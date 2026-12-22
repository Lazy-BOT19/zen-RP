(function (root) {
  'use strict';

  const ns = (root.__ZenRpExtractors = root.__ZenRpExtractors || {});

  const SITE_PROFILES = [
    { match: /(^|\.)open\.spotify\.com$/i, name: 'Spotify', kind: 'music' },
    { match: /(^|\.)soundcloud\.com$/i, name: 'SoundCloud', kind: 'music' },
    { match: /(^|\.)deezer\.com$/i, name: 'Deezer', kind: 'music' },
    { match: /(^|\.)music\.apple\.com$/i, name: 'Apple Music', kind: 'music' },
    { match: /(^|\.)tidal\.com$/i, name: 'Tidal', kind: 'music' },
    { match: /(^|\.)bandcamp\.com$/i, name: 'Bandcamp', kind: 'music' },
    { match: /(^|\.)qobuz\.com$/i, name: 'Qobuz', kind: 'music' },
    { match: /(^|\.)mixcloud\.com$/i, name: 'Mixcloud', kind: 'music' },
    { match: /(^|\.)radiofrance\.fr$/i, name: 'Radio France', kind: 'music' },
    { match: /(^|\.)twitch\.tv$/i, name: 'Twitch', kind: 'video' },
    { match: /(^|\.)kick\.com$/i, name: 'Kick', kind: 'video' },
    { match: /(^|\.)netflix\.com$/i, name: 'Netflix', kind: 'video' },
    { match: /(^|\.)crunchyroll\.com$/i, name: 'Crunchyroll', kind: 'video' },
    { match: /(^|\.)disneyplus\.com$/i, name: 'Disney+', kind: 'video' },
    { match: /(^|\.)primevideo\.com$/i, name: 'Prime Video', kind: 'video' },
    { match: /(^|\.)vimeo\.com$/i, name: 'Vimeo', kind: 'video' },
    { match: /(^|\.)dailymotion\.com$/i, name: 'Dailymotion', kind: 'video' },
    { match: /(^|\.)arte\.tv$/i, name: 'Arte', kind: 'video' },
    { match: /(^|\.)france\.tv$/i, name: 'France.tv', kind: 'video' },
    { match: /(^|\.)bilibili\.com$/i, name: 'Bilibili', kind: 'video' },
    { match: /(^|\.)plex\.tv$/i, name: 'Plex', kind: 'video' },
  ];

  function getSiteProfile(hostname) {
    for (const profile of SITE_PROFILES) {
      if (profile.match.test(hostname)) return profile;
    }
    // Format hostname nicely, e.g. "www.example.com" -> "Example"
    const cleaned = hostname
      .replace(/^www\./i, '')
      .replace(/^m\./i, '')
      .split('.')[0];
    const name = cleaned
      ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
      : hostname;
    return { name, kind: null };
  }

  /**
   * Recursively collect all <video> and <audio> elements, including open Shadow DOMs.
   */
  function collectMediaElements(rootNode, results = [], depth = 0) {
    if (!rootNode || depth > 5) return results;
    try {
      const media = rootNode.querySelectorAll('video, audio');
      for (const el of media) {
        results.push(el);
      }
      const all = rootNode.querySelectorAll('*');
      for (let i = 0; i < all.length && i < 1500; i++) {
        if (all[i].shadowRoot) {
          collectMediaElements(all[i].shadowRoot, results, depth + 1);
        }
      }
    } catch {
      // Ignore DOM traversal errors
    }
    return results;
  }

  function isDecorativeLoop(el) {
    if (el.tagName !== 'VIDEO') return false;
    const isMuted = el.muted || el.volume === 0;
    const hasNoControls = !el.controls;
    const shortLoop =
      el.loop && Number.isFinite(el.duration) && el.duration > 0 && el.duration < 20;
    // Muted looping background video without controls (e.g. landing page hero or GIF)
    if (isMuted && hasNoControls && shortLoop) return true;
    // Very short muted videos (< 8s) with no audio tracks
    if (isMuted && Number.isFinite(el.duration) && el.duration > 0 && el.duration < 8) {
      return true;
    }
    return false;
  }

  function scoreMediaElement(el) {
    if (el.readyState < 1) return -1;
    if (isDecorativeLoop(el)) return -1;

    const isPlaying = !el.paused && !el.ended;
    const hasProgress = el.currentTime > 0;
    if (!isPlaying && !hasProgress) return -1;

    let score = 0;
    if (isPlaying) score += 1000;
    if (!el.muted && el.volume > 0) score += 250;
    if (el.readyState >= 2) score += 100;
    if (Number.isFinite(el.duration) && el.duration > 30) score += 80;
    if (el.duration === Infinity) score += 90; // Live stream

    if (el.tagName === 'VIDEO') {
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area > 40000) score += 120; // > 200x200 visible video
      else if (area === 0 && el.muted) score -= 300;
    } else if (el.tagName === 'AUDIO') {
      score += 110;
    }

    return score;
  }

  function pickBestMediaElement() {
    const elements = collectMediaElements(document);
    let best = null;
    let bestScore = -1;
    for (const el of elements) {
      const s = scoreMediaElement(el);
      if (s > bestScore) {
        bestScore = s;
        best = el;
      }
    }
    return best;
  }

  function getMetaContent(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const val = el && el.getAttribute('content');
      if (val && val.trim()) return val.trim();
    }
    return '';
  }

  function pickBestArtwork(artworkList) {
    if (!Array.isArray(artworkList) || artworkList.length === 0) return '';
    let best = '';
    let bestSize = -1;
    for (const item of artworkList) {
      if (!item || !item.src || !/^https?:\/\//i.test(item.src)) continue;
      if (item.src.length > 256) continue;
      let size = 0;
      const m = String(item.sizes || '').match(/(\d+)\s*x\s*(\d+)/i);
      if (m) size = Math.min(Number(m[1]), Number(m[2]));
      if (size >= bestSize) {
        bestSize = size;
        best = item.src;
      }
    }
    return best;
  }

  function cleanDocumentTitle(siteName) {
    let t = (document.title || '').replace(/^\(\d+\)\s*/, '').trim();
    if (!t) return '';
    if (siteName) {
      const escaped = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp(`\\s*[-|•—–:]\\s*${escaped}\\s*$`, 'i'), '').trim();
    }
    return t;
  }

  function extractTwitchMeta() {
    const titleEl = document.querySelector(
      '[data-a-target="stream-title"], h2[data-a-target="stream-title"]'
    );
    const channelEl = document.querySelector(
      'h1.tw-title, [data-a-target="user-channel-header-item"] h1, a[data-a-target="stream-game-link"]'
    );
    const channelName =
      document.querySelector('h1.tw-title')?.textContent?.trim() ||
      location.pathname.replace(/^\//, '').split('/')[0] ||
      '';
    const gameEl = document.querySelector('[data-a-target="stream-game-link"]');
    const streamTitle = titleEl?.textContent?.trim() || '';
    const gameName = gameEl?.textContent?.trim() || '';
    return {
      title: streamTitle || channelName,
      artist:
        channelName && gameName
          ? `${channelName} · ${gameName}`
          : channelName || (channelEl && channelEl.textContent?.trim()) || '',
    };
  }

  function computeMediaSessionPosition(positionState, isPlaying) {
    if (!positionState) return { currentTime: null, duration: null, playbackRate: 1 };
    const duration =
      typeof positionState.duration === 'number' &&
      Number.isFinite(positionState.duration) &&
      positionState.duration > 0
        ? positionState.duration
        : null;
    const playbackRate = positionState.playbackRate || 1;
    let currentTime =
      typeof positionState.position === 'number' && Number.isFinite(positionState.position)
        ? positionState.position
        : null;

    if (isPlaying && currentTime !== null && positionState.updatedAt) {
      const elapsedSec = Math.max(0, (Date.now() - positionState.updatedAt) / 1000);
      currentTime = currentTime + elapsedSec * playbackRate;
      if (duration !== null && currentTime > duration) {
        currentTime = duration;
      }
    }

    return { currentTime, duration, playbackRate };
  }

  function extract(mediaSession) {
    const profile = getSiteProfile(location.hostname);
    const mediaEl = pickBestMediaElement();
    const msMeta = mediaSession && mediaSession.metadata;
    const msPlayback = (mediaSession && mediaSession.playbackState) || 'none';
    const msPos = mediaSession && mediaSession.positionState;

    const hasValidMediaSession =
      Boolean(msMeta && msMeta.title) &&
      (msPlayback === 'playing' || (msPlayback === 'paused' && Boolean(msPos)));

    if (!mediaEl && !hasValidMediaSession) {
      return null;
    }

    // Determine playback state & timing
    let isPlaying = false;
    let currentTime = null;
    let duration = null;
    let playbackRate = 1;
    let isLive = false;
    let isMuted = false;

    if (mediaEl) {
      isPlaying = !mediaEl.paused && !mediaEl.ended;
      currentTime = Number.isFinite(mediaEl.currentTime) ? mediaEl.currentTime : null;
      if (mediaEl.duration === Infinity) {
        isLive = true;
      } else if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
        duration = mediaEl.duration;
      }
      playbackRate = mediaEl.playbackRate || 1;
      isMuted = Boolean(mediaEl.muted || mediaEl.volume === 0);
    } else {
      isPlaying = msPlayback === 'playing';
      const computed = computeMediaSessionPosition(msPos, isPlaying);
      currentTime = computed.currentTime;
      duration = computed.duration;
      playbackRate = computed.playbackRate;
      if (msPos && msPos.duration === Infinity) {
        isLive = true;
      }
    }

    // Determine mediaKind (music vs video)
    let mediaKind = profile.kind;
    if (!mediaKind) {
      if (mediaEl && mediaEl.tagName === 'AUDIO') {
        mediaKind = 'music';
      } else if (mediaEl && mediaEl.tagName === 'VIDEO') {
        // Video element with zero dimensions might actually be an audio stream
        mediaKind =
          mediaEl.videoWidth === 0 && mediaEl.videoHeight === 0 ? 'music' : 'video';
      } else if (msMeta && (msMeta.album || msMeta.artist)) {
        mediaKind = 'music';
      } else {
        mediaKind = 'video';
      }
    }

    // Extract title, artist/subtitle, album
    let title = (msMeta && msMeta.title && msMeta.title.trim()) || '';
    let artist = (msMeta && msMeta.artist && msMeta.artist.trim()) || '';
    const album = (msMeta && msMeta.album && msMeta.album.trim()) || '';

    if (/twitch\.tv$/i.test(location.hostname)) {
      const tw = extractTwitchMeta();
      if (!title && tw.title) title = tw.title;
      if (!artist && tw.artist) artist = tw.artist;
      if (duration === null || (duration > 0 && isPlaying && document.querySelector('.tw-channel-status-text-indicator'))) {
        isLive = true;
        duration = null;
      }
    }

    if (!title) {
      title =
        getMetaContent([
          'meta[property="og:title"]',
          'meta[name="twitter:title"]',
        ]) || cleanDocumentTitle(profile.name);
    }

    if (!artist) {
      artist =
        getMetaContent([
          'meta[name="author"]',
          'meta[property="article:author"]',
          'meta[property="og:site_name"]',
        ]) || profile.name;
    }

    // Artwork
    let artwork = pickBestArtwork(msMeta && msMeta.artwork);
    if (!artwork && mediaEl && mediaEl.tagName === 'VIDEO' && mediaEl.poster) {
      if (/^https?:\/\//i.test(mediaEl.poster) && mediaEl.poster.length <= 256) {
        artwork = mediaEl.poster;
      }
    }
    if (!artwork) {
      const ogImg = getMetaContent([
        'meta[property="og:image"]',
        'meta[name="twitter:image"]',
      ]);
      if (ogImg && /^https?:\/\//i.test(ogImg) && ogImg.length <= 256) {
        artwork = ogImg;
      }
    }

    const isSubframe = window.top !== window;
    // In cross-origin iframes, title might be empty/generic; background script will enrich with tab title!
    if (!title && !isSubframe) return null;

    return {
      platform: 'universal',
      siteName: profile.name,
      hostname: location.hostname,
      mediaKind,
      activityType: mediaKind === 'music' ? 2 : 3,
      title: title || '',
      artist: artist || profile.name,
      album,
      artwork,
      url: location.href,
      state: isPlaying ? 'playing' : 'paused',
      currentTime,
      duration,
      playbackRate,
      isLive,
      isMuted,
      isSubframe,
      detectedAt: Date.now(),
    };
  }

  ns.universal = {
    matches: () => true,
    extract,
  };
})(typeof window !== 'undefined' ? window : globalThis);
