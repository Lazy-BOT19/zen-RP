'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PosterResolver = require('../extension/shared/poster-resolver');

test('parseStreamingTitle cleans HDToday movie titles with year', () => {
  const parsed = PosterResolver.parseStreamingTitle(
    'Watch Inception (2010) Full Movie Online Free - HDToday',
    'hdtoday.tv'
  );
  assert.equal(parsed.cleanTitle, 'Inception');
  assert.equal(parsed.year, 2010);
  assert.equal(parsed.isSeries, false);
  assert.equal(parsed.episodeLabel, '');
});

test('parseStreamingTitle extracts Season/Episode from series streaming title', () => {
  const parsed = PosterResolver.parseStreamingTitle(
    'Watch Breaking Bad Season 1 Episode 3 Online Free | HDToday.cc',
    'hdtoday.cc'
  );
  assert.equal(parsed.cleanTitle, 'Breaking Bad');
  assert.equal(parsed.season, 1);
  assert.equal(parsed.episode, 3);
  assert.equal(parsed.episodeLabel, 'S01E03');
  assert.equal(parsed.isSeries, true);
});

test('parseStreamingTitle handles French anime VOSTFR titles', () => {
  const parsed = PosterResolver.parseStreamingTitle(
    'Regarder One Piece Episode 1100 VOSTFR Streaming HD - VoirAnime',
    'voiranime.com'
  );
  assert.equal(parsed.cleanTitle, 'One Piece');
  assert.equal(parsed.episode, 1100);
  assert.equal(parsed.episodeLabel, 'Ép. 1100');
  assert.equal(parsed.isSeries, true);
  assert.equal(parsed.isAnimeHint, true);
});

test('createPosterResolver resolves IMDb poster, optimizes size, and caches results', async () => {
  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    assert.match(url, /v3\.sg\.media-imdb\.com\/suggestion\/x\//);
    return {
      ok: true,
      json: async () => ({
        d: [
          {
            id: 'nm0000138',
            l: 'Leonardo DiCaprio',
            i: { imageUrl: 'https://m.media-amazon.com/images/M/actor._V1_.jpg' },
          },
          {
            id: 'tt1375666',
            l: 'Inception',
            qid: 'movie',
            y: 2010,
            i: {
              imageUrl: 'https://m.media-amazon.com/images/M/MV5Bposter._V1_.jpg',
            },
          },
        ],
      }),
    };
  };

  const resolver = PosterResolver.createPosterResolver({ fetch: mockFetch });
  const first = await resolver.resolve(
    'Watch Inception (2010) Full Movie Online Free - HDToday',
    'hdtoday.tv'
  );
  assert.equal(first.result.source, 'imdb');
  assert.equal(first.result.matchedTitle, 'Inception');
  assert.equal(
    first.result.artwork,
    'https://m.media-amazon.com/images/M/MV5Bposter._V1_UX512_.jpg'
  );

  // Second call hits cache -> no additional fetch
  const second = await resolver.resolve(
    'Watch Inception (2010) Full Movie Online Free - HDToday',
    'hdtoday.tv'
  );
  assert.equal(second.result.artwork, first.result.artwork);
  assert.equal(calls, 1);
});

test('createPosterResolver falls back to TVmaze for series when IMDb returns empty', async () => {
  const mockFetch = async (url) => {
    if (url.includes('media-imdb.com')) {
      return { ok: true, json: async () => ({ d: [] }) };
    }
    if (url.includes('api.tvmaze.com')) {
      return {
        ok: true,
        json: async () => ({
          name: 'Severance',
          premiered: '2022-02-18',
          image: {
            medium: 'https://static.tvmaze.com/uploads/images/medium_portrait/1/123.jpg',
          },
        }),
      };
    }
    return { ok: false };
  };

  const resolver = PosterResolver.createPosterResolver({ fetch: mockFetch });
  const res = await resolver.resolve('Watch Severance S02E01 Online Free - HDToday', 'hdtoday.tv');
  assert.equal(res.parsed.episodeLabel, 'S02E01');
  assert.equal(res.result.source, 'tvmaze');
  assert.equal(
    res.result.artwork,
    'https://static.tvmaze.com/uploads/images/medium_portrait/1/123.jpg'
  );
});

test('createPosterResolver prioritizes Jikan for anime sites', async () => {
  const mockFetch = async (url) => {
    assert.match(url, /api\.jikan\.moe\/v4\/anime/);
    return {
      ok: true,
      json: async () => ({
        data: [
          {
            title: 'One Piece',
            year: 1999,
            images: {
              jpg: {
                large_image_url: 'https://cdn.myanimelist.net/images/anime/6/73245l.jpg',
              },
            },
          },
        ],
      }),
    };
  };

  const resolver = PosterResolver.createPosterResolver({ fetch: mockFetch });
  const res = await resolver.resolve('One Piece Episode 1100 VOSTFR - VoirAnime', 'voiranime.com');
  assert.equal(res.result.source, 'jikan');
  assert.equal(res.result.artwork, 'https://cdn.myanimelist.net/images/anime/6/73245l.jpg');
});
