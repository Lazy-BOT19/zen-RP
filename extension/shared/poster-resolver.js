(function (root) {
  'use strict';

  const STREAMING_SITE_WORDS =
    /\b(hdtoday|fmovies|soap2day|gomovies|123movies|putlocker|flixhq|sflix|himovies|myflixer|lookmovie|bflix|hurawatch|watchseries|moviesjoy|dopebox|aniwatch|hianime|zoro|gogoanime|9anime|aniwave|anime-sama|voiranime|french-stream|wiflix|cpasmieux|coflix|streaming|stream|online|free|gratuit|vostfr|vf|hd|1080p|720p)\b/i;

  const ANIME_SITE_HINT =
    /(anime|aniwatch|hianime|gogoanime|9anime|aniwave|voiranime|crunchyroll|adn|wakanim|zoro|nyaa|nekosama)/i;

  /**
   * Parse and clean a messy streaming page title into a clean movie/show title,
   * optional year, season, episode, and hints.
   */
  function parseStreamingTitle(rawTitle, hostname = '') {
    if (!rawTitle || typeof rawTitle !== 'string') {
      return {
        cleanTitle: '',
        year: null,
        season: null,
        episode: null,
        episodeLabel: '',
        isSeries: false,
        isAnimeHint: false,
        wasCleaned: false,
      };
    }

    let text = rawTitle.replace(/\s+/g, ' ').trim();
    const original = text;

    // 1. Strip notification counters like "(2) "
    text = text.replace(/^\(\d+\)\s*/, '');

    // 2. Detect anime hint early before stripping VOSTFR/anime markers
    const isAnimeHint =
      ANIME_SITE_HINT.test(hostname) || /\b(vostfr|anime|eng\s*sub|subbed)\b/i.test(text);

    // 3. Strip leading streaming verbs ("Watch ", "Regarder ", "Stream ", "Voir ")
    text = text.replace(
      /^(?:watch|regarder|voir|stream(?:ing)?|play)\s+(?:free\s+)?/i,
      ''
    );

    // 4. Split off trailing site-name segments like " - HDToday", " | FMovies", " on HDToday.tv"
    const hostRoot = (hostname || '')
      .toLowerCase()
      .replace(/^www\./, '')
      .split('.')[0];

    text = text.replace(/\s+on\s+[a-z0-9.-]+\.[a-z]{2,}.*$/i, '');
    if (hostRoot && hostRoot.length >= 3) {
      const escHost = hostRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(
        new RegExp(`\\s*(?:[-|•—–:]|\\bon\\b)\\s*[^-|•—–]*${escHost}.*$`, 'i'),
        ''
      );
    }

    // Remove trailing separator segments that look like streaming site branding
    const sepParts = text.split(/\s+(?:[-|•—–])\s+/);
    while (sepParts.length > 1) {
      const tail = sepParts[sepParts.length - 1];
      if (STREAMING_SITE_WORDS.test(tail) || /\.[a-z]{2,5}\b/i.test(tail)) {
        sepParts.pop();
      } else {
        break;
      }
    }
    text = sepParts.join(' - ');

    // 5. Extract Season / Episode markers
    let season = null;
    let episode = null;
    let isSeries = false;

    const seMatch =
      text.match(/\bS(?:eason|aison)?\s*0?(\d{1,2})\s*[.\-:\s]*E(?:pisode|p\.?)?\s*0?(\d{1,4})\b/i) ||
      text.match(/\b(\d{1,2})x0?(\d{1,3})\b/i);

    if (seMatch) {
      season = Number(seMatch[1]);
      episode = Number(seMatch[2]);
      isSeries = true;
      text = text.slice(0, seMatch.index) + ' ' + text.slice(seMatch.index + seMatch[0].length);
    } else {
      const sOnly = text.match(/\b(?:Season|Saison)\s+0?(\d{1,2})\b/i);
      if (sOnly) {
        season = Number(sOnly[1]);
        isSeries = true;
        text = text.replace(sOnly[0], ' ');
      }
      const eOnly = text.match(/\b(?:Episode|Épisode|Ep\.?)\s*0?(\d{1,4})\b/i);
      if (eOnly) {
        episode = Number(eOnly[1]);
        isSeries = true;
        text = text.replace(eOnly[0], ' ');
      }
    }

    // 6. Extract release year e.g. "(2010)" or trailing " 2024"
    let year = null;
    const parenYear = text.match(/\((19\d{2}|20[0-3]\d)\)/);
    if (parenYear) {
      year = Number(parenYear[1]);
      text = text.replace(parenYear[0], ' ');
    } else {
      const trailingYear = text.match(/\s+(19\d{2}|20[0-3]\d)(?:\s|$)/);
      if (trailingYear && trailingYear.index > 2) {
        year = Number(trailingYear[1]);
        text = text.slice(0, trailingYear.index) + ' ' + text.slice(trailingYear.index + trailingYear[0].length);
      }
    }

    // 7. Strip streaming/quality clutter words
    text = text.replace(
      /\b(?:full\s+movie|film\s+complet|online\s+free|free\s+online|watch\s+online|online|free|gratuit|streaming|stream|vostfr|french|vf|subbed|dubbed|eng\s*sub|multi|hd|fhd|uhd|4k|1080p|720p|480p|bluray|web-?dl|camrip|hdrip|movie|tv\s+show|series)\b/gi,
      ' '
    );

    // 8. Clean leftover brackets, dashes, and whitespace
    text = text
      .replace(/\[\s*\]|\(\s*\)/g, ' ')
      .replace(/\s*[-|•—–:]+\s*$/g, '')
      .replace(/^\s*[-|•—–:]+\s*/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    let episodeLabel = '';
    if (season !== null && episode !== null) {
      episodeLabel = `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
    } else if (episode !== null) {
      episodeLabel = `Ép. ${episode}`;
    } else if (season !== null) {
      episodeLabel = `Saison ${season}`;
    }

    return {
      cleanTitle: text,
      year,
      season,
      episode,
      episodeLabel,
      isSeries,
      isAnimeHint,
      wasCleaned: text.toLowerCase() !== original.toLowerCase(),
    };
  }

  function optimizeImdbPosterUrl(url) {
    if (!url || typeof url !== 'string') return '';
    // Resize massive Amazon/IMDb raw images to crisp 512px width for fast Discord loading
    const resized = url.replace(/\._V1_\.jpg$/i, '._V1_UX512_.jpg');
    return resized.length <= 256 ? resized : url.length <= 256 ? url : '';
  }

  function scoreImdbCandidate(item, parsed) {
    if (!item || !item.i || !item.i.imageUrl) return -1;
    // Only match actual video titles (tt...), never actors/people (nm...)
    if (!item.id || !String(item.id).startsWith('tt')) return -1;

    let score = 100;
    const qid = String(item.qid || item.q || '').toLowerCase();
    const isItemSeries = qid.includes('series') || qid.includes('tv') && !qid.includes('movie');

    if (parsed.isSeries) {
      score += isItemSeries ? 40 : -15;
    } else {
      score += qid === 'movie' || qid === 'feature' ? 30 : 0;
    }

    if (parsed.year && item.y) {
      const diff = Math.abs(Number(item.y) - parsed.year);
      if (diff === 0) score += 60;
      else if (diff === 1) score += 25;
      else score -= 20;
    }

    const titleNorm = String(item.l || '').toLowerCase().trim();
    const queryNorm = parsed.cleanTitle.toLowerCase().trim();
    if (titleNorm === queryNorm) score += 80;
    else if (titleNorm.startsWith(queryNorm) || queryNorm.startsWith(titleNorm)) score += 35;

    return score;
  }

  async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs = 4500) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller ? controller.signal : undefined,
      });
      if (!res || !res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function queryImdb(parsed, fetchImpl) {
    const query = parsed.year
      ? `${parsed.cleanTitle} ${parsed.year}`
      : parsed.cleanTitle;
    const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`;
    let data = await fetchJsonWithTimeout(url, fetchImpl);

    // Retry without year if year-qualified search yielded nothing
    if ((!data || !Array.isArray(data.d) || data.d.length === 0) && parsed.year) {
      const fallbackUrl = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(
        parsed.cleanTitle
      )}.json`;
      data = await fetchJsonWithTimeout(fallbackUrl, fetchImpl);
    }

    if (!data || !Array.isArray(data.d)) return null;

    let best = null;
    let bestScore = -1;
    for (const item of data.d) {
      const s = scoreImdbCandidate(item, parsed);
      if (s > bestScore) {
        bestScore = s;
        best = item;
      }
    }

    if (!best) return null;
    const artwork = optimizeImdbPosterUrl(best.i.imageUrl);
    if (!artwork) return null;

    return {
      artwork,
      matchedTitle: best.l || parsed.cleanTitle,
      year: best.y || parsed.year || null,
      source: 'imdb',
    };
  }

  async function queryTvMaze(parsed, fetchImpl) {
    const url = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(
      parsed.cleanTitle
    )}`;
    const data = await fetchJsonWithTimeout(url, fetchImpl);
    if (!data || !data.image) return null;
    const rawImg = data.image.medium || data.image.original || '';
    const artwork = rawImg.replace(/^http:\/\//i, 'https://');
    if (!artwork || artwork.length > 256) return null;

    return {
      artwork,
      matchedTitle: data.name || parsed.cleanTitle,
      year: data.premiered ? Number(String(data.premiered).slice(0, 4)) || null : null,
      source: 'tvmaze',
    };
  }

  async function queryJikan(parsed, fetchImpl) {
    const url = `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(
      parsed.cleanTitle
    )}&limit=1`;
    const data = await fetchJsonWithTimeout(url, fetchImpl);
    const first = data && Array.isArray(data.data) ? data.data[0] : null;
    if (!first || !first.images || !first.images.jpg) return null;
    const artwork =
      first.images.jpg.large_image_url || first.images.jpg.image_url || '';
    if (!artwork || artwork.length > 256) return null;

    return {
      artwork,
      matchedTitle: first.title_english || first.title || parsed.cleanTitle,
      year: first.year || null,
      source: 'jikan',
    };
  }

  /**
   * Create a cached poster resolver using free, zero-API-key endpoints:
   * IMDb Suggestion -> TVmaze -> Jikan (MyAnimeList).
   */
  function createPosterResolver(options = {}) {
    const fetchImpl = options.fetch || (typeof fetch === 'function' ? fetch.bind(root) : null);
    const cacheTtlMs = options.cacheTtlMs || 60 * 60 * 1000; // 1h positive cache
    const missTtlMs = options.missTtlMs || 10 * 60 * 1000; // 10m negative cache
    const maxCacheSize = options.maxCacheSize || 200;

    const cache = new Map();
    const inflight = new Map();

    async function resolve(rawTitle, hostname = '') {
      const parsed = parseStreamingTitle(rawTitle, hostname);
      if (!parsed.cleanTitle || parsed.cleanTitle.length < 2) {
        return { parsed, result: null };
      }

      const cacheKey = `${parsed.cleanTitle.toLowerCase()}|${parsed.year || ''}|${
        parsed.isSeries ? 's' : 'm'
      }|${parsed.isAnimeHint ? 'a' : 'n'}`;

      const now = Date.now();
      const cached = cache.get(cacheKey);
      if (cached && now < cached.expiresAt) {
        return { parsed, result: cached.result };
      }

      if (!fetchImpl) {
        return { parsed, result: null };
      }

      if (inflight.has(cacheKey)) {
        const result = await inflight.get(cacheKey);
        return { parsed, result };
      }

      const promise = (async () => {
        let result = null;
        try {
          if (parsed.isAnimeHint) {
            result = (await queryJikan(parsed, fetchImpl)) || (await queryImdb(parsed, fetchImpl));
          } else {
            result = await queryImdb(parsed, fetchImpl);
            if (!result && parsed.isSeries) {
              result = await queryTvMaze(parsed, fetchImpl);
            }
            if (!result) {
              result = await queryJikan(parsed, fetchImpl);
            }
          }
        } catch {
          result = null;
        }

        if (cache.size >= maxCacheSize) {
          const oldestKey = cache.keys().next().value;
          cache.delete(oldestKey);
        }
        cache.set(cacheKey, {
          result,
          expiresAt: Date.now() + (result ? cacheTtlMs : missTtlMs),
        });
        return result;
      })();

      inflight.set(cacheKey, promise);
      try {
        const result = await promise;
        return { parsed, result };
      } finally {
        inflight.delete(cacheKey);
      }
    }

    return {
      resolve,
      clearCache: () => cache.clear(),
    };
  }

  const exported = {
    parseStreamingTitle,
    optimizeImdbPosterUrl,
    createPosterResolver,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.ZenRpPosterResolver = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
