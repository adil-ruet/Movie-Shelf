/* ==========================================================================
   My Movie Shelf — js/api.js
   A thin, friendly wrapper around the TMDB v3 API.
   Public functions never throw: they return { ok:true, ... } or
   { ok:false, code, message } so pages can show in-page messages.
   ========================================================================== */
(function (global) {
  'use strict';

  var API_BASE = 'https://api.themoviedb.org/3';
  var IMAGE_BASE = 'https://image.tmdb.org/t/p/w342';
  var LANGUAGE = 'en-US';

  // Optional fallback key. Leave empty — real keys belong in Settings, never in source.
  const DEFAULT_API_KEY = "";

  /* In-memory copy of the genre map (also cached in localStorage). */
  var genreMap = null;
  /* Shared in-flight genre load so parallel lookups do not duplicate it. */
  var genresPending = null;

  /* ------------------------------------------------------------------
     Errors
     ------------------------------------------------------------------ */

  function TmdbError(code, message, status) {
    this.name = 'TmdbError';
    this.code = code;
    this.message = message;
    this.status = status || 0;
  }
  TmdbError.prototype = Object.create(Error.prototype);
  TmdbError.prototype.constructor = TmdbError;

  function fail(err) {
    return {
      ok: false,
      code: (err && err.code) || 'UNKNOWN',
      message: (err && err.message) || 'Something went wrong while talking to TMDB.',
      status: (err && err.status) || 0
    };
  }

  /* ------------------------------------------------------------------
     Key + genre cache access (storage.js is optional here so api.js can
     be used on its own without throwing)
     ------------------------------------------------------------------ */

  function store() {
    return global.MovieStorage || null;
  }

  function getSavedKey() {
    var storage = store();
    return storage ? storage.getApiKey() : '';
  }

  function getKey() {
    return getSavedKey() || String(DEFAULT_API_KEY || '').trim();
  }

  function cachedGenres() {
    if (!genreMap) {
      var storage = store();
      var saved = storage ? storage.getGenreCache() : null;
      if (saved) genreMap = saved;
    }
    return genreMap || {};
  }

  function rememberGenres(map) {
    genreMap = map;
    var storage = store();
    if (storage) storage.setGenreCache(map);
  }

  /* ------------------------------------------------------------------
     Request helper
     ------------------------------------------------------------------ */

  function buildUrl(path, params, key) {
    var query = new URLSearchParams();
    query.set('api_key', key);
    query.set('language', LANGUAGE);

    Object.keys(params || {}).forEach(function (name) {
      var value = params[name];
      if (value !== undefined && value !== null && value !== '') {
        query.set(name, value);
      }
    });

    return API_BASE + path + '?' + query.toString();
  }

  /**
   * Calls TMDB and returns parsed JSON.
   * Throws a TmdbError with one of these codes:
   *   NO_KEY, INVALID_KEY (401), NOT_FOUND (404), RATE_LIMIT (429),
   *   HTTP_ERROR, OFFLINE, BAD_RESPONSE
   */
  async function request(path, params, keyOverride) {
    var key = typeof keyOverride === 'string' && keyOverride.trim()
      ? keyOverride.trim()
      : getKey();

    if (!key) {
      throw new TmdbError(
        'NO_KEY',
        'No TMDB API key saved. Add your key in Settings to start browsing.'
      );
    }

    var response;
    try {
      response = await fetch(buildUrl(path, params, key), {
        headers: { Accept: 'application/json' }
      });
    } catch (err) {
      throw new TmdbError(
        'OFFLINE',
        'Could not reach TMDB. Check your internet connection and try again.'
      );
    }

    if (response.status === 401) {
      throw new TmdbError(
        'INVALID_KEY',
        'TMDB rejected that API key (401). Check the key in Settings and test it again.',
        401
      );
    }

    if (response.status === 404) {
      throw new TmdbError(
        'NOT_FOUND',
        'TMDB could not find that request (404).',
        404
      );
    }

    if (response.status === 429) {
      throw new TmdbError(
        'RATE_LIMIT',
        'TMDB is limiting requests right now. Wait a moment, then try again.',
        429
      );
    }

    if (!response.ok) {
      throw new TmdbError(
        'HTTP_ERROR',
        'TMDB request failed (HTTP ' + response.status + '). Try again shortly.',
        response.status
      );
    }

    try {
      return await response.json();
    } catch (err) {
      throw new TmdbError('BAD_RESPONSE', 'TMDB sent a response we could not read.');
    }
  }

  /* ------------------------------------------------------------------
     Key test + genres
     ------------------------------------------------------------------ */

  /** Calls /configuration with the saved or supplied key. */
  async function testKey(key) {
    try {
      await request('/configuration', {}, key);
      return { ok: true, message: 'TMDB accepted this key. Your shelf is ready.' };
    } catch (err) {
      return fail(err);
    }
  }

  /**
   * Loads genre names from TMDB and caches them.
   * force = true skips the cache. On failure the cached map (if any) is
   * still returned alongside the error.
   */
  async function loadGenres(force) {
    if (!force) {
      var cached = cachedGenres();
      if (Object.keys(cached).length) {
        return { ok: true, genres: cached, cached: true };
      }
    }

    try {
      var data = await request('/genre/movie/list');
      var map = {};

      (data.genres || []).forEach(function (genre) {
        if (genre && genre.id !== undefined && genre.id !== null && genre.name) {
          map[String(genre.id)] = String(genre.name);
        }
      });

      if (!Object.keys(map).length) {
        throw new TmdbError('BAD_RESPONSE', 'TMDB returned an empty genre list.');
      }

      rememberGenres(map);
      return { ok: true, genres: map, cached: false };
    } catch (err) {
      var result = fail(err);
      result.genres = cachedGenres();
      return result;
    }
  }

  /** Best-effort cache warm-up; search still works if this fails. */
  async function ensureGenres() {
    if (Object.keys(cachedGenres()).length) return;

    if (!genresPending) {
      genresPending = loadGenres().then(function (result) {
        genresPending = null;
        return result;
      }, function () {
        genresPending = null;
      });
    }

    await genresPending;
  }

  function getGenreName(id) {
    return cachedGenres()[String(id)] || '';
  }

  /* ------------------------------------------------------------------
     TMDB result -> our Movie shape
     ------------------------------------------------------------------ */

  function yearFromDate(value) {
    if (typeof value !== 'string' || value.length < 4) return '';
    var year = parseInt(value.slice(0, 4), 10);
    return isFinite(year) && year > 0 ? year : '';
  }

  /**
   * Converts a TMDB movie result into a Movie. `result.genres` may be names
   * or genre objects; `result.genre_ids` is resolved through the cached map.
   * When no genres can be resolved the array stays empty and the shelf will
   * place the movie under "Other".
   */
  function toMovie(result) {
    if (!result || result.id === undefined || result.id === null) return null;

    var map = cachedGenres();
    var names = [];

    if (Array.isArray(result.genres) && result.genres.length) {
      names = result.genres.map(function (genre) {
        if (typeof genre === 'string') return genre;
        return genre && genre.name ? String(genre.name) : '';
      });
    } else if (Array.isArray(result.genre_ids)) {
      names = result.genre_ids.map(function (id) {
        return map[String(id)] || '';
      });
    }

    var seen = {};
    var genres = [];
    names.forEach(function (name) {
      var clean = String(name || '').trim();
      if (!clean) return;
      var key = clean.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      genres.push(clean);
    });

    var year = yearFromDate(result.release_date);
    if (!year && result.year) {
      var numericYear = Number(result.year);
      if (isFinite(numericYear) && numericYear > 0) year = Math.round(numericYear);
    }

    return {
      id: result.id,
      title: result.title || result.original_title || 'Untitled',
      year: year,
      poster_path: result.poster_path || '',
      genres: genres,
      overview: result.overview || '',
      wishlist: false,
      watched: false,
      favourite: false,
      rating: 0,
      note: '',
      addedAt: new Date().toISOString(),
      watchedAt: null
    };
  }

  /* ------------------------------------------------------------------
     Public lookups
     ------------------------------------------------------------------ */

  async function searchMovies(query, page) {
    var text = typeof query === 'string' ? query.trim() : '';
    if (!text) {
      return {
        ok: true,
        query: '',
        movies: [],
        page: 1,
        totalPages: 0,
        totalResults: 0,
        empty: true,
        message: ''
      };
    }

    await ensureGenres();

    try {
      var data = await request('/search/movie', {
        query: text,
        include_adult: 'false',
        page: page || 1
      });

      var movies = (data.results || []).map(function (result) {
        return toMovie(result);
      }).filter(Boolean);

      var empty = movies.length === 0;
      return {
        ok: true,
        query: text,
        movies: movies,
        page: data.page || 1,
        totalPages: data.total_pages || 0,
        totalResults: data.total_results || 0,
        empty: empty,
        message: empty ? 'No movies found for "' + text + '". Try a different title.' : ''
      };
    } catch (err) {
      return fail(err);
    }
  }

  async function getPopular(page) {
    await ensureGenres();

    try {
      var data = await request('/movie/popular', { page: page || 1 });

      var movies = (data.results || []).map(function (result) {
        return toMovie(result);
      }).filter(Boolean);

      return {
        ok: true,
        movies: movies,
        page: data.page || 1,
        totalPages: data.total_pages || 0,
        totalResults: data.total_results || 0
      };
    } catch (err) {
      return fail(err);
    }
  }

  /**
   * Loads one movie with credits, videos, recommendations and watch
   * providers appended in the same request.
   * Returns { ok:true, movie } or { ok:false, code, message }.
   */
  async function getMovieDetails(id) {
    var movieId = Number(id);

    if (!isFinite(movieId) || movieId <= 0) {
      return {
        ok: false,
        code: 'BAD_ID',
        message: 'That movie id is not valid.',
        status: 0
      };
    }

    try {
      var data = await request('/movie/' + encodeURIComponent(Math.round(movieId)), {
        append_to_response: 'credits,videos,recommendations,watch/providers'
      });

      return { ok: true, movie: data };
    } catch (err) {
      return fail(err);
    }
  }

  /**
   * Loads TMDB recommendations for one movie.
   * Returns { ok:true, results, movies, page, totalPages, totalResults }
   * or { ok:false, code, message }.
   */
  async function getRecommendations(id) {
    var movieId = Number(id);

    if (!isFinite(movieId) || movieId <= 0) {
      return {
        ok: false,
        code: 'BAD_ID',
        message: 'That movie id is not valid.',
        status: 0
      };
    }

    await ensureGenres();

    try {
      var data = await request('/movie/' + encodeURIComponent(Math.round(movieId)) + '/recommendations');
      var results = Array.isArray(data.results) ? data.results : [];

      return {
        ok: true,
        id: Math.round(movieId),
        results: results,
        movies: results.map(function (result) {
          return toMovie(result);
        }).filter(Boolean),
        page: data.page || 1,
        totalPages: data.total_pages || 0,
        totalResults: data.total_results || 0
      };
    } catch (err) {
      return fail(err);
    }
  }

  /** Turns a list or comma-separated string of genre ids into clean numbers. */
  function normalizeGenreIds(genreIds) {
    var raw = Array.isArray(genreIds)
      ? genreIds
      : (genreIds === undefined || genreIds === null ? [] : String(genreIds).split(/[,\s|]+/));
    var seen = {};
    var ids = [];

    raw.forEach(function (value) {
      var text = String(value === undefined || value === null ? '' : value).trim();
      if (!/^\d+$/.test(text)) return;

      var id = Number(text);
      if (!isFinite(id) || id <= 0) return;

      var key = String(id);
      if (seen[key]) return;
      seen[key] = true;
      ids.push(id);
    });

    return ids;
  }

  /**
   * Discovers movies that match the given genre ids, highest rated first.
   * Returns { ok:true, genreIds, results, movies, page, totalPages,
   * totalResults } or { ok:false, code, message }.
   */
  async function discoverByGenres(genreIds) {
    var ids = normalizeGenreIds(genreIds);

    if (!ids.length) {
      return {
        ok: false,
        code: 'BAD_GENRES',
        message: 'Choose at least one genre to discover movies.',
        status: 0
      };
    }

    await ensureGenres();

    try {
      var data = await request('/discover/movie', {
        with_genres: ids.join(','),
        sort_by: 'vote_average.desc',
        'vote_count.gte': 500
      });
      var results = Array.isArray(data.results) ? data.results : [];

      return {
        ok: true,
        genreIds: ids,
        results: results,
        movies: results.map(function (result) {
          return toMovie(result);
        }).filter(Boolean),
        page: data.page || 1,
        totalPages: data.total_pages || 0,
        totalResults: data.total_results || 0
      };
    } catch (err) {
      return fail(err);
    }
  }

  /** Full TMDB poster URL, or '' when there is no poster. */
  function posterUrl(path) {
    if (!path || typeof path !== 'string') return '';
    if (path.indexOf('http://') === 0 || path.indexOf('https://') === 0) return path;
    return IMAGE_BASE + (path.charAt(0) === '/' ? path : '/' + path);
  }

  /* ------------------------------------------------------------------
     Expose the module
     ------------------------------------------------------------------ */

  global.MovieAPI = {
    DEFAULT_API_KEY: DEFAULT_API_KEY,
    API_BASE: API_BASE,
    IMAGE_BASE: IMAGE_BASE,

    testKey: testKey,
    loadGenres: loadGenres,
    getGenreName: getGenreName,
    searchMovies: searchMovies,
    getPopular: getPopular,
    getMovieDetails: getMovieDetails,
    getRecommendations: getRecommendations,
    discoverByGenres: discoverByGenres,
    toMovie: toMovie,
    posterUrl: posterUrl
  };
})(window);
