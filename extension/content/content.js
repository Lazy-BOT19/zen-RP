(function () {
  'use strict';

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  if (!ext || !ext.runtime) return;

  const CHANNEL = '__ZEN_RP_MEDIA_SESSION__';
  const POLL_INTERVAL_MS = 2000;

  const mediaSessionState = {
    metadata: null,
    playbackState: 'none',
    positionState: null,
  };

  // Listen to MediaSession updates emitted by page-hook.js
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL) return;

    if (data.kind === 'metadata') {
      mediaSessionState.metadata = data.payload;
      scheduleSync(150);
    } else if (data.kind === 'playbackState') {
      mediaSessionState.playbackState = data.payload || 'none';
      scheduleSync(150);
    } else if (data.kind === 'positionState') {
      mediaSessionState.positionState = data.payload;
      scheduleSync(250);
    }
  });

  // Also read navigator.mediaSession directly if accessible
  function snapshotMediaSession() {
    const snapshot = {
      metadata: mediaSessionState.metadata,
      playbackState: mediaSessionState.playbackState,
      positionState: mediaSessionState.positionState,
    };

    try {
      const ms = navigator.mediaSession;
      if (ms) {
        if (!snapshot.metadata && ms.metadata) {
          snapshot.metadata = {
            title: ms.metadata.title || '',
            artist: ms.metadata.artist || '',
            album: ms.metadata.album || '',
            artwork: Array.isArray(ms.metadata.artwork)
              ? ms.metadata.artwork.map((a) => ({
                  src: a.src || '',
                  sizes: a.sizes || '',
                  type: a.type || '',
                }))
              : [],
          };
        }
        if (snapshot.playbackState === 'none' && ms.playbackState) {
          snapshot.playbackState = ms.playbackState;
        }
      }
    } catch {
      // Ignore cross-compartment access errors
    }

    return snapshot;
  }

  function detectMedia() {
    const extractors = window.__ZenRpExtractors;
    if (!extractors) return null;

    const ms = snapshotMediaSession();

    try {
      if (extractors.youtubeMusic && extractors.youtubeMusic.matches()) {
        return extractors.youtubeMusic.extract(ms);
      }
      if (extractors.youtube && extractors.youtube.matches()) {
        return extractors.youtube.extract(ms);
      }
      if (extractors.universal) {
        return extractors.universal.extract(ms);
      }
    } catch {
      // Never break page execution
    }

    return null;
  }

  let lastSignature = null;
  let lastSentAt = 0;
  let syncTimer = null;

  function buildSignature(media) {
    if (!media) return 'NONE';
    // Quantize currentTime to detect seeks without spamming every second while playing smoothly
    const driftKey =
      media.state === 'playing' && typeof media.currentTime === 'number'
        ? Math.floor(media.detectedAt / 1000 - media.currentTime / (media.playbackRate || 1))
        : Math.floor(media.currentTime || 0);

    return JSON.stringify([
      media.platform,
      media.siteName,
      media.mediaKind,
      media.title,
      media.artist,
      media.album,
      media.artwork,
      media.state,
      Math.floor(media.duration || 0),
      media.playbackRate,
      media.isLive,
      media.isMuted,
      // Bucket driftKey by 3s so minor timer jitter doesn't trigger extra RPC sends
      Math.round(driftKey / 3),
    ]);
  }

  function sendUpdate(force = false) {
    const media = detectMedia();
    const signature = buildSignature(media);
    const now = Date.now();

    // Send immediately when state changes, or heartbeat every 15s while active
    const needsHeartbeat = media !== null && now - lastSentAt >= 15000;
    if (!force && signature === lastSignature && !needsHeartbeat) {
      return;
    }

    lastSignature = signature;
    lastSentAt = now;

    try {
      ext.runtime
        .sendMessage({
          type: 'MEDIA_UPDATE',
          media,
        })
        .catch(() => {});
    } catch {
      // Extension context may have been reloaded
    }
  }

  function scheduleSync(delayMs = 200) {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      sendUpdate(false);
    }, delayMs);
  }

  // Listen to native HTML5 media events via capture phase so play/pause/seek feel instant
  for (const evt of ['play', 'pause', 'ended', 'seeked', 'ratechange', 'loadedmetadata', 'volumechange']) {
    document.addEventListener(
      evt,
      (e) => {
        if (e.target && (e.target.tagName === 'VIDEO' || e.target.tagName === 'AUDIO')) {
          scheduleSync(150);
        }
      },
      true
    );
  }

  // YouTube SPA navigation hooks
  window.addEventListener('yt-navigate-finish', () => scheduleSync(400));
  window.addEventListener('popstate', () => scheduleSync(400));

  // Clear state when leaving page
  window.addEventListener('pagehide', () => {
    try {
      ext.runtime.sendMessage({ type: 'MEDIA_UPDATE', media: null }).catch(() => {});
    } catch {
      // ignore
    }
  });

  // Periodic polling for SPA DOM changes & MediaSession-only sites
  setInterval(() => sendUpdate(false), POLL_INTERVAL_MS);

  function collectTopPageMeta() {
    const getMeta = (sel) => {
      const el = document.querySelector(sel);
      const val = el && el.getAttribute('content');
      return val ? val.trim() : '';
    };

    const headingEl = document.querySelector(
      '.heading-name a, .heading-name, [class*="film-name"], [class*="movie-title"], h1'
    );
    const heading =
      headingEl && headingEl.textContent ? headingEl.textContent.replace(/\s+/g, ' ').trim() : '';

    // Look for poster images in common streaming page layouts before falling back to og:image
    let poster = '';
    const posterSelectors = [
      '.film-poster-img',
      '.movie-poster img',
      '.poster img',
      '[class*="poster"] img',
      'img[itemprop="image"]',
    ];
    for (const sel of posterSelectors) {
      const img = document.querySelector(sel);
      if (!img) continue;
      const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
      if (!/^https?:\/\//i.test(src) || src.length > 256) continue;
      if (/logo|favicon|icon|avatar|banner|placeholder/i.test(src)) continue;
      poster = src;
      break;
    }

    if (!poster) {
      const ogImg =
        getMeta('meta[property="og:image"]') || getMeta('meta[name="twitter:image"]');
      if (
        ogImg &&
        /^https?:\/\//i.test(ogImg) &&
        ogImg.length <= 256 &&
        !/logo|favicon|icon|default/i.test(ogImg)
      ) {
        poster = ogImg;
      }
    }

    return {
      title: document.title || '',
      heading,
      ogTitle: getMeta('meta[property="og:title"]'),
      poster,
    };
  }

  // Allow background/popup to request an immediate fresh reading or top-page metadata
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'REQUEST_MEDIA_SYNC') {
      sendUpdate(true);
      sendResponse({ ok: true });
    } else if (msg && msg.type === 'GET_PAGE_META' && window.top === window) {
      sendResponse(collectTopPageMeta());
    }
  });

  // Initial detection
  scheduleSync(500);
})();
