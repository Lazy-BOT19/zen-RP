'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Builder = require('../extension/shared/presence-builder');

test('YouTube Music playing builds Listening (type 2) with remaining-time timestamps in Unix seconds', () => {
  const nowMs = 1770000000000; // 1770000000s
  const activity = Builder.buildActivityPayload(
    {
      platform: 'youtube-music',
      siteName: 'YouTube Music',
      hostname: 'music.youtube.com',
      mediaKind: 'music',
      activityType: 2,
      title: 'Instant Crush',
      artist: 'Daft Punk',
      album: 'Random Access Memories',
      artwork: 'https://lh3.googleusercontent.com/example=w544-h544',
      url: 'https://music.youtube.com/watch?v=a5uQMwRMHcs',
      state: 'playing',
      currentTime: 90,
      duration: 337,
      playbackRate: 1,
      isLive: false,
      detectedAt: nowMs,
    },
    { nowMs }
  );

  assert.equal(activity.type, 2);
  assert.equal(activity.details, 'Instant Crush');
  assert.equal(activity.state, 'Daft Punk · ▶ En lecture');
  assert.equal(activity.timestamps.start, 1770000000 - 90);
  assert.equal(activity.timestamps.end, 1770000000 + (337 - 90));
  assert.equal(activity.assets.large_image, 'https://lh3.googleusercontent.com/example=w544-h544');
  assert.equal(activity.assets.large_text, 'Random Access Memories · YouTube Music');
  assert.doesNotMatch(activity.assets.large_text, /En lecture/);
  assert.equal(activity.buttons[0].label, 'Écouter sur YouTube Music');
});

test('YouTube video paused omits timestamps and displays paused state + frozen remaining time', () => {
  const nowMs = 1770000000000;
  const activity = Builder.buildActivityPayload(
    {
      platform: 'youtube',
      siteName: 'YouTube',
      hostname: 'www.youtube.com',
      mediaKind: 'video',
      activityType: 3,
      title: 'How Discord Rich Presence Works',
      artist: 'Tech Channel',
      album: '',
      artwork: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      state: 'paused',
      currentTime: 120,
      duration: 600,
      playbackRate: 1,
      isLive: false,
      detectedAt: nowMs,
    },
    { nowMs }
  );

  assert.equal(activity.type, 3);
  assert.equal(activity.timestamps, undefined);
  assert.equal(activity.state, 'Tech Channel · ⏸ En pause (-08:00)');
  assert.equal(activity.assets.large_text, 'YouTube');
  assert.doesNotMatch(activity.assets.large_text, /En pause/);
  assert.equal(activity.buttons[0].label, 'Regarder sur YouTube');
});

test('Livestream sets start timestamp only (no end) and shows live badge', () => {
  const nowMs = 1770000000000;
  const activity = Builder.buildActivityPayload(
    {
      platform: 'universal',
      siteName: 'Twitch',
      hostname: 'www.twitch.tv',
      mediaKind: 'video',
      activityType: 3,
      title: 'Speedrun Any%',
      artist: 'Streamer · Celeste',
      artwork: '',
      url: 'https://www.twitch.tv/streamer',
      state: 'playing',
      currentTime: 600,
      duration: null,
      playbackRate: 1,
      isLive: true,
      detectedAt: nowMs,
    },
    { nowMs }
  );

  assert.equal(activity.type, 3);
  assert.equal(activity.timestamps.start, 1770000000 - 600);
  assert.equal(activity.timestamps.end, undefined);
  assert.match(activity.state, /En direct/);
  // Fallback favicon image when artwork is empty
  assert.match(activity.assets.large_image, /favicons\?domain=www\.twitch\.tv/);
});

test('Discord string constraints clamp 1-char and >128-char titles safely', () => {
  const shortTitle = Builder.clampDiscordText('X');
  assert.equal(shortTitle.length, 2);

  const longTitle = Builder.clampDiscordText('A'.repeat(200));
  assert.equal(longTitle.length, 128);
  assert.ok(longTitle.endsWith('…'));
});

test('Playback rate adjusts remaining time end timestamp accurately', () => {
  const nowMs = 1770000000000;
  const activity = Builder.buildActivityPayload(
    {
      platform: 'youtube',
      siteName: 'YouTube',
      hostname: 'www.youtube.com',
      mediaKind: 'video',
      activityType: 3,
      title: '2x Speed Lecture',
      artist: 'Prof',
      url: 'https://www.youtube.com/watch?v=abc12345',
      state: 'playing',
      currentTime: 100,
      duration: 300,
      playbackRate: 2,
      isLive: false,
      detectedAt: nowMs,
    },
    { nowMs }
  );

  // Remaining media is 200s at 2x speed -> 100 real seconds remaining
  assert.equal(activity.timestamps.end, 1770000000 + 100);
});

test('selectBestMedia prioritizes unmuted playing tab over paused, respects incognito & ignored domains', () => {
  const nowMs = 1770000000000;
  const entries = [
    {
      tabId: 1,
      incognito: false,
      updatedAt: nowMs,
      pausedAt: nowMs - 1000,
      media: {
        platform: 'youtube',
        hostname: 'www.youtube.com',
        title: 'Paused Video',
        state: 'paused',
        isMuted: false,
      },
    },
    {
      tabId: 2,
      incognito: true, // should be ignored by default
      updatedAt: nowMs,
      media: {
        platform: 'youtube',
        hostname: 'www.youtube.com',
        title: 'Incognito Video',
        state: 'playing',
        isMuted: false,
      },
    },
    {
      tabId: 3,
      incognito: false,
      updatedAt: nowMs,
      media: {
        platform: 'universal',
        hostname: 'blocked.example.com',
        title: 'Blocked Site Media',
        state: 'playing',
        isMuted: false,
      },
    },
    {
      tabId: 4,
      incognito: false,
      updatedAt: nowMs,
      media: {
        platform: 'youtube-music',
        hostname: 'music.youtube.com',
        title: 'Playing Track',
        state: 'playing',
        isMuted: false,
      },
    },
  ];

  const chosen = Builder.selectBestMedia(entries, {
    activeTabId: 1,
    nowMs,
    settings: { ignoredDomains: ['example.com'] },
  });

  assert.equal(chosen.tabId, 4);
  assert.equal(chosen.media.title, 'Playing Track');
});
