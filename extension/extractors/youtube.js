(function (root) {
  'use strict';

  const ns = (root.__ZenRpExtractors = root.__ZenRpExtractors || {});

  function isYouTubeHost() {
    const h = location.hostname;
    return h === 'www.youtube.com' || h === 'youtube.com' || h === 'm.youtube.com';
  }

  function extractVideoId() {
    try {
      const path = location.pathname;
      if (path === '/watch') {
        return new URLSearchParams(location.search).get('v');
      }
      const shortsMatch = path.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
      if (shortsMatch) return shortsMatch[1];

      const liveMatch = path.match(/^\/live\/([a-zA-Z0-9_-]{6,})/);
      if (liveMatch) return liveMatch[1];

      const embedMatch = path.match(/^\/embed\/([a-zA-Z0-9_-]{6,})/);
      if (embedMatch) return embedMatch[1];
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

  function isLiveStream(video) {
    if (video && video.duration === Infinity) return true;
    const player = document.querySelector('#movie_player, .html5-video-player');
    if (player && player.classList.contains('ytp-live')) return true;
    const liveBadge = document.querySelector('.ytp-live-badge');
    if (liveBadge) {
      const style = window.getComputedStyle(liveBadge);
      if (style.display !== 'none' && style.visibility !== 'hidden' && !liveBadge.hidden) {
        const text = (liveBadge.textContent || '').trim();
        if (text.length > 0) return true;
      }
    }
    return false;
  }

  function cleanDocTitle() {
    return document.title
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*-\s*YouTube\s*$/i, '')
      .trim();
  }

  function extractShorts(mediaSession, videoId) {
    const activeReel =
      document.querySelector('ytd-reel-video-renderer[is-active]') ||
      document.querySelector('ytd-shorts');
    const video =
      (activeReel && activeReel.querySelector('video')) ||
      document.querySelector('#shorts-player video') ||
      document.querySelector('video');
    if (!video || video.readyState === 0) return null;

    const msMeta = mediaSession && mediaSession.metadata;

    const titleEl =
      activeReel &&
      activeReel.querySelector(
        '.ytShortsVideoTitleViewModelShortsVideoTitle, h2.title yt-formatted-string, h2.title, .title'
      );
    let title = (titleEl && titleEl.textContent && titleEl.textContent.trim()) || '';
    if (!title && msMeta && msMeta.title) title = msMeta.title.trim();
    if (!title) title = cleanDocTitle() || 'YouTube Short';

    const channelEl =
      activeReel &&
      activeReel.querySelector(
        'ytd-channel-name a, .ytReelChannelBarViewModelChannelName a, a[href^="/@"]'
      );
    let channel = (channelEl && channelEl.textContent && channelEl.textContent.trim()) || '';
    if (!channel && msMeta && msMeta.artist) channel = msMeta.artist.trim();

    const isPlaying = !video.paused && !video.ended;

    return {
      platform: 'youtube',
      siteName: 'YouTube Shorts',
      hostname: location.hostname,
      mediaKind: 'video',
      activityType: 3, // Watching
      title,
      artist: channel || 'YouTube Shorts',
      album: '',
      artwork: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
      url: videoId ? `https://www.youtube.com/shorts/${videoId}` : location.href,
      state: isPlaying ? 'playing' : 'paused',
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
      duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      playbackRate: video.playbackRate || 1,
      isLive: false,
      isMuted: Boolean(video.muted || video.volume === 0),
      isSubframe: window.top !== window,
      detectedAt: Date.now(),
    };
  }

  function extract(mediaSession) {
    if (!isYouTubeHost()) return null;
    if (isAdPlaying()) return null;

    const path = location.pathname;
    const videoId = extractVideoId();

    // Only activate on watch / shorts / live / embed pages (avoid silent homepage hover previews)
    if (path.startsWith('/shorts/')) {
      return extractShorts(mediaSession, videoId);
    }

    const isWatchPage =
      path === '/watch' || path.startsWith('/live/') || path.startsWith('/embed/');
    if (!isWatchPage) {
      // Check if miniplayer is actively playing while browsing
      const miniVideo = document.querySelector('ytd-miniplayer video');
      if (!miniVideo || miniVideo.paused || miniVideo.ended) {
        return null;
      }
    }

    const video =
      document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('ytd-watch-flexy video.html5-main-video') ||
      document.querySelector('video.html5-main-video') ||
      document.querySelector('video');

    if (!video || video.readyState === 0) return null;

    const msMeta = mediaSession && mediaSession.metadata;

    // Extract video title
    const titleSelectors = [
      'ytd-watch-metadata h1 yt-formatted-string',
      '#title h1 yt-formatted-string',
      'h1.ytd-video-primary-info-renderer yt-formatted-string',
      '.ytp-title-link',
      'h2.slim-video-information-title',
    ];
    let title = '';
    for (const sel of titleSelectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        title = el.textContent.trim();
        break;
      }
    }
    if (!title && msMeta && msMeta.title) title = msMeta.title.trim();
    if (!title) title = cleanDocTitle();
    if (!title || title.toLowerCase() === 'youtube') return null;

    // Extract channel name
    const channelSelectors = [
      'ytd-watch-metadata ytd-channel-name #text a',
      '#owner #channel-name a',
      'ytd-video-owner-renderer ytd-channel-name a',
      'link[itemprop="name"]',
      '.slim-owner-channel-name',
    ];
    let channel = '';
    for (const sel of channelSelectors) {
      const el = document.querySelector(sel);
      const val = el && (el.getAttribute('content') || el.textContent);
      if (val && val.trim()) {
        channel = val.trim();
        break;
      }
    }
    if (!channel && msMeta && msMeta.artist) {
      channel = msMeta.artist.trim();
    }

    const live = isLiveStream(video);
    const isPlaying = !video.paused && !video.ended;
    const duration =
      !live && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : null;
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : null;

    const artwork = videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : '';
    const canonicalUrl = videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : location.href;

    return {
      platform: 'youtube',
      siteName: 'YouTube',
      hostname: location.hostname,
      mediaKind: 'video',
      activityType: 3, // Watching
      title,
      artist: channel || 'YouTube',
      album: '',
      artwork,
      url: canonicalUrl,
      state: isPlaying ? 'playing' : 'paused',
      currentTime,
      duration,
      playbackRate: video.playbackRate || 1,
      isLive: live,
      isMuted: Boolean(video.muted || video.volume === 0),
      isSubframe: window.top !== window,
      detectedAt: Date.now(),
    };
  }

  ns.youtube = {
    matches: isYouTubeHost,
    extract,
  };
})(typeof window !== 'undefined' ? window : globalThis);
