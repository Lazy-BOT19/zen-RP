(function (root) {
  'use strict';

  const ns = (root.__ZenRpExtractors = root.__ZenRpExtractors || {});

  function parseTimeString(str) {
    if (!str) return null;
    const parts = str
      .trim()
      .split(':')
      .map((p) => Number(p.trim()));
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function pickBestArtwork(artworkList) {
    if (!Array.isArray(artworkList) || artworkList.length === 0) return '';
    let best = null;
    let bestScore = -1;
    for (const item of artworkList) {
      if (!item || !item.src || !/^https?:\/\//i.test(item.src)) continue;
      let score = 0;
      const m = String(item.sizes || '').match(/(\d+)\s*x\s*(\d+)/i);
      if (m) {
        score = Math.min(Number(m[1]), Number(m[2]));
      }
      // Prefer reasonably sized URLs (Discord max 256 chars)
      if (item.src.length <= 256 && score >= bestScore) {
        bestScore = score;
        best = item.src;
      }
    }
    return best || '';
  }

  function upgradeYtmImageUrl(url) {
    if (!url || !/^https?:\/\//i.test(url)) return '';
    return url.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
  }

  function extractVideoId() {
    try {
      const urlParams = new URLSearchParams(location.search);
      const fromQuery = urlParams.get('v');
      if (fromQuery) return fromQuery;

      const titleLink = document.querySelector(
        'ytmusic-player-bar a.ytp-title-link, a.ytp-title-link[href*="v="]'
      );
      if (titleLink && titleLink.href) {
        const u = new URL(titleLink.href);
        if (u.searchParams.get('v')) return u.searchParams.get('v');
      }
    } catch {
      // ignore
    }
    return null;
  }

  function isAdPlaying() {
    const player = document.querySelector('#movie_player, .html5-video-player');
    if (!player) return false;
    return (
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting')
    );
  }

  function extract(mediaSession) {
    if (location.hostname !== 'music.youtube.com') return null;
    if (isAdPlaying()) return null;

    const playerBar = document.querySelector('ytmusic-player-bar');
    const video =
      document.querySelector('video.html5-main-video') ||
      document.querySelector('video');

    const msMeta = mediaSession && mediaSession.metadata;

    // Extract title
    const titleEl =
      playerBar &&
      playerBar.querySelector(
        '.content-info-wrapper .title, yt-formatted-string.title'
      );
    let title = (titleEl && titleEl.textContent && titleEl.textContent.trim()) || '';
    if (!title && msMeta && msMeta.title) {
      title = msMeta.title.trim();
    }
    if (!title) {
      const cleaned = document.title.replace(/\s*-\s*YouTube Music\s*$/i, '').trim();
      if (cleaned && cleaned.toLowerCase() !== 'youtube music') {
        title = cleaned;
      }
    }
    if (!title) return null;

    // Extract artist & album from player bar byline
    let artist = '';
    let album = '';
    const bylineEl =
      playerBar &&
      playerBar.querySelector(
        '.content-info-wrapper .byline, yt-formatted-string.byline'
      );
    if (bylineEl && bylineEl.textContent) {
      const parts = bylineEl.textContent
        .split('•')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 1) artist = parts[0];
      if (parts.length >= 2 && !/^\d{4}$/.test(parts[1]) && !/\b(views|vues|plays)\b/i.test(parts[1])) {
        album = parts[1];
      }
    }
    if (!artist && msMeta && msMeta.artist) {
      artist = msMeta.artist.trim();
    }
    if (!album && msMeta && msMeta.album) {
      album = msMeta.album.trim();
    }

    // Playback state & timing
    let currentTime = null;
    let duration = null;
    let playbackRate = 1;
    let isPlaying = false;
    let isMuted = false;
    let isLive = false;

    if (video && video.readyState > 0) {
      currentTime = Number.isFinite(video.currentTime) ? video.currentTime : null;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        duration = video.duration;
      } else if (video.duration === Infinity) {
        isLive = true;
      }
      playbackRate = video.playbackRate || 1;
      isPlaying = !video.paused && !video.ended;
      isMuted = Boolean(video.muted || video.volume === 0);
    }

    // Fallback to YTM DOM controls if video element timing isn't populated
    if (currentTime === null || duration === null) {
      const timeInfo = playerBar && playerBar.querySelector('.time-info');
      if (timeInfo && timeInfo.textContent) {
        const pieces = timeInfo.textContent.split('/');
        if (pieces.length === 2) {
          const parsedCur = parseTimeString(pieces[0]);
          const parsedDur = parseTimeString(pieces[1]);
          if (currentTime === null && parsedCur !== null) currentTime = parsedCur;
          if (duration === null && parsedDur !== null && parsedDur > 0) duration = parsedDur;
        }
      }
    }

    if (!video) {
      const playPauseBtn =
        playerBar && playerBar.querySelector('#play-pause-button');
      if (playPauseBtn) {
        const label = (
          playPauseBtn.getAttribute('title') ||
          playPauseBtn.getAttribute('aria-label') ||
          ''
        ).toLowerCase();
        if (label.includes('pause') || label.includes('suspendre')) {
          isPlaying = true;
        }
      } else if (mediaSession && mediaSession.playbackState === 'playing') {
        isPlaying = true;
      }
    }

    // Ignore untouched player bar with zero progress and no active playback
    if (!isPlaying && (!currentTime || currentTime <= 0) && (!duration || duration <= 0)) {
      return null;
    }

    // Artwork
    const videoId = extractVideoId();
    let artwork = pickBestArtwork(msMeta && msMeta.artwork);
    if (!artwork) {
      const imgEl = playerBar && playerBar.querySelector('img.image');
      if (imgEl && imgEl.src) {
        artwork = upgradeYtmImageUrl(imgEl.src);
      }
    }
    if ((!artwork || artwork.length > 256) && videoId) {
      artwork = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    }

    const canonicalUrl = videoId
      ? `https://music.youtube.com/watch?v=${videoId}`
      : location.href;

    return {
      platform: 'youtube-music',
      siteName: 'YouTube Music',
      hostname: location.hostname,
      mediaKind: 'music',
      activityType: 2, // Listening
      title,
      artist: artist || 'YouTube Music',
      album,
      artwork: artwork && artwork.length <= 256 ? artwork : '',
      url: canonicalUrl,
      state: isPlaying ? 'playing' : 'paused',
      currentTime,
      duration,
      playbackRate,
      isLive,
      isMuted,
      isSubframe: window.top !== window,
      detectedAt: Date.now(),
    };
  }

  ns.youtubeMusic = {
    matches: () => location.hostname === 'music.youtube.com',
    extract,
  };
})(typeof window !== 'undefined' ? window : globalThis);
