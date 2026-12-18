/* ==========================================================================
   My Movie Shelf — js/storage.js
   The data layer. Everything the app remembers lives in localStorage:
     - one movie collection (each movie stored once, flags decide its lists)
     - the TMDB API key
     - a cached map of TMDB genre ids -> genre names
   Every localStorage read/write is wrapped in try/catch, so private mode,
   a full quota or a corrupted value can never break a page.
   ========================================================================== */
(function (global) {
  'use strict';

  var KEYS = {
    movies: 'mms.movies.v1',
    apiKey: 'mms.apiKey.v1',
    genres: 'mms.genres.v1'
  };

  var EXPORT_VERSION = 1;
  var LIST_TYPES = ['wishlist', 'watched', 'favourite'];
  var UPDATABLE_FIELDS = [
    'title', 'year', 'poster_path', 'genres', 'overview',
    'wishlist', 'watched', 'favourite', 'rating', 'note',
    'addedAt', 'watchedAt'
  ];

  /* ------------------------------------------------------------------
     Safe localStorage primitives
     ------------------------------------------------------------------ */

  function readRaw(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeRaw(key, value) {
    try {
      global.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function removeRaw(key) {
    try {
      global.localStorage.removeItem(key);
      return true;
    } catch (err) {
      return false;
    }
  }

  function readJSON(key, fallback) {
    var raw = readRaw(key);
    if (!raw) return fallback;
    try {
      var value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (err) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    return writeRaw(key, JSON.stringify(value));
  }

  /* ------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------ */

  function nowISO() {
    return new Date().toISOString();
  }

  /** Returns a normalised ISO string, or '' when the value is not a date. */
  function validDate(value) {
    if (typeof value !== 'string' || !value) return '';
    var time = Date.parse(value);
    return isNaN(time) ? '' : new Date(time).toISOString();
  }

  function toBool(value) {
    return value === true || value === 1 || value === 'true';
  }

  function uniqueGenres(genres) {
    if (!Array.isArray(genres)) return [];
    var seen = {};
    var clean = [];
    genres.forEach(function (genre) {
      if (typeof genre !== 'string') return;
      var name = genre.trim();
      if (!name) return;
      var key = name.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      clean.push(name);
    });
    return clean;
  }

  function findIndex(movies, id) {
    var target = String(id);
    for (var i = 0; i < movies.length; i++) {
      if (String(movies[i].id) === target) return i;
    }
    return -1;
  }

  function findById(movies, id) {
    var index = findIndex(movies, id);
    return index === -1 ? null : movies[index];
  }

  /* ------------------------------------------------------------------
     Movie shape
     ------------------------------------------------------------------ */

  /**
   * Coerces anything into a valid Movie, or returns null when there is no
   * usable id. Safe defaults are applied to every field.
   */
  function normalizeMovie(raw, fallbackNow) {
    if (!raw || typeof raw !== 'object') return null;

    var id = raw.id;
    if (id === undefined || id === null || id === '') return null;
    if (typeof id === 'string') {
      id = id.trim();
      if (!id) return null;
      if (/^\d+$/.test(id)) id = Number(id);
    } else if (typeof id !== 'number' || !isFinite(id)) {
      return null;
    }

    var addedAt = validDate(raw.addedAt) || fallbackNow || nowISO();

    var title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title) title = 'Untitled';

    var year = Number(raw.year);
    year = isFinite(year) && year > 0 ? Math.round(year) : '';

    var rating = Number(raw.rating);
    if (!isFinite(rating)) rating = 0;
    rating = Math.max(0, Math.min(5, Math.round(rating)));

    var watched = toBool(raw.watched);
    /* A watched movie never sits in the wishlist. */
    var wishlist = toBool(raw.wishlist) && !watched;

    var watchedAt = '';
    if (watched) watchedAt = validDate(raw.watchedAt) || addedAt;

    var note = typeof raw.note === 'string' ? raw.note.slice(0, 5000) : '';

    return {
      id: typeof id === 'number' ? id : String(id),
      title: title,
      year: year,
      poster_path: typeof raw.poster_path === 'string' ? raw.poster_path.trim() : '',
      genres: uniqueGenres(raw.genres),
      overview: typeof raw.overview === 'string' ? raw.overview : '',
      wishlist: wishlist,
      watched: watched,
      favourite: toBool(raw.favourite),
      rating: rating,
      note: note,
      addedAt: addedAt,
      watchedAt: watchedAt || null
    };
  }

  /**
   * Combines two records for the same movie. Incoming metadata wins when it
   * is present; flags are combined with OR, ratings keep the higher value and
   * notes/added dates are preserved rather than wiped.
   */
  function mergeMovies(existing, incoming) {
    var base = normalizeMovie(existing);
    var extra = normalizeMovie(incoming);
    if (!base) return extra;
    if (!extra) return base;

    if (extra.title && extra.title !== 'Untitled') base.title = extra.title;
    if (extra.year) base.year = extra.year;
    if (extra.poster_path) base.poster_path = extra.poster_path;
    if (extra.genres.length) base.genres = extra.genres;
    if (extra.overview) base.overview = extra.overview;

    base.wishlist = base.wishlist || extra.wishlist;
    base.watched = base.watched || extra.watched;
    base.favourite = base.favourite || extra.favourite;
    base.rating = Math.max(base.rating, extra.rating);
    if (!base.note && extra.note) base.note = extra.note;

    if (extra.addedAt && extra.addedAt < base.addedAt) base.addedAt = extra.addedAt;
    if (extra.watchedAt && (!base.watchedAt || extra.watchedAt > base.watchedAt)) {
      base.watchedAt = extra.watchedAt;
    }

    return normalizeMovie(base);
  }

  /** Keeps one record per id while merging duplicates. */
  function dedupe(movies) {
    var byId = {};
    var order = [];

    movies.forEach(function (movie) {
      var key = String(movie.id);
      if (byId[key]) {
        byId[key] = mergeMovies(byId[key], movie);
      } else {
        byId[key] = movie;
        order.push(key);
      }
    });

    return order.map(function (key) {
      return byId[key];
    });
  }

  /* ------------------------------------------------------------------
     Collection reads/writes
     ------------------------------------------------------------------ */

  function readMovies() {
    var raw = readJSON(KEYS.movies, []);
    /* Be forgiving about older/odd shapes. */
    if (!Array.isArray(raw) && raw && Array.isArray(raw.movies)) raw = raw.movies;
    if (!Array.isArray(raw)) return [];

    var movies = raw.map(function (movie) {
      return normalizeMovie(movie);
    }).filter(Boolean);

    return dedupe(movies);
  }

  /** Writes a clean collection. Returns the saved array, or null on failure. */
  function saveMovies(movies) {
    var clean = dedupe((Array.isArray(movies) ? movies : []).map(function (movie) {
      return normalizeMovie(movie);
    }).filter(Boolean));

    return writeJSON(KEYS.movies, clean) ? clean : null;
  }

  /** Saves a single movie into the collection, adding it when necessary. */
  function saveOne(movie) {
    var clean = normalizeMovie(movie);
    if (!clean) return null;

    var movies = readMovies();
    var index = findIndex(movies, clean.id);
    if (index === -1) movies.push(clean);
    else movies[index] = clean;

    var saved = saveMovies(movies);
    return saved ? findById(saved, clean.id) : null;
  }

  /* ------------------------------------------------------------------
     Public collection API
     ------------------------------------------------------------------ */

  function getAll() {
    return readMovies();
  }

  function getById(id) {
    return findById(readMovies(), id);
  }

  /** Adds a movie, or merges it into an existing record with the same id. */
  function add(movie) {
    var incoming = normalizeMovie(movie);
    if (!incoming) return null;

    var movies = readMovies();
    var index = findIndex(movies, incoming.id);
    if (index === -1) movies.push(incoming);
    else movies[index] = mergeMovies(movies[index], incoming);

    var saved = saveMovies(movies);
    return saved ? findById(saved, incoming.id) : null;
  }

  /** Updates metadata (and flags, if supplied) on an existing movie. */
  function update(id, changes) {
    var movies = readMovies();
    var index = findIndex(movies, id);
    if (index === -1) return null;

    var current = movies[index];
    var next = {};
    Object.keys(current).forEach(function (key) {
      next[key] = current[key];
    });

    if (changes && typeof changes === 'object') {
      Object.keys(changes).forEach(function (key) {
        if (UPDATABLE_FIELDS.indexOf(key) !== -1) next[key] = changes[key];
      });
    }

    movies[index] = normalizeMovie(next);
    var saved = saveMovies(movies);
    return saved ? findById(saved, id) : null;
  }

  function remove(id) {
    var movies = readMovies();
    var index = findIndex(movies, id);
    if (index === -1) return false;

    movies.splice(index, 1);
    return !!saveMovies(movies);
  }

  /* ------------------------------------------------------------------
     List toggles — the rules live here
     ------------------------------------------------------------------ */

  function toggleWishlist(id) {
    var movie = getById(id);
    if (!movie) return null;

    if (movie.wishlist) {
      movie.wishlist = false;
    } else {
      movie.wishlist = true;
      /* Wishlist and watched are mutually exclusive. */
      movie.watched = false;
      movie.watchedAt = null;
    }

    return saveOne(movie);
  }

  function toggleWatched(id) {
    var movie = getById(id);
    if (!movie) return null;

    movie.watched = !movie.watched;
    if (movie.watched) {
      /* Marking watched always takes it off the wishlist. */
      movie.wishlist = false;
      movie.watchedAt = nowISO();
    } else {
      movie.watchedAt = null;
    }

    return saveOne(movie);
  }

  function toggleFavourite(id) {
    var movie = getById(id);
    if (!movie) return null;

    movie.favourite = !movie.favourite;
    return saveOne(movie);
  }

  function setRating(id, rating) {
    var value = Number(rating);
    if (!isFinite(value)) return null;

    var movie = getById(id);
    if (!movie) return null;

    movie.rating = Math.max(0, Math.min(5, Math.round(value)));
    return saveOne(movie);
  }

  function setNote(id, note) {
    var movie = getById(id);
    if (!movie) return null;

    movie.note = typeof note === 'string' ? note.slice(0, 5000) : '';
    return saveOne(movie);
  }

  /**
   * Returns the movies in one list.
   * wishlist / favourite: newest additions first.
   * watched: most recently watched first.
   */
  function listByType(type) {
    if (LIST_TYPES.indexOf(type) === -1) return [];

    var movies = readMovies().filter(function (movie) {
      return movie[type] === true;
    });

    movies.sort(function (a, b) {
      var aDate = type === 'watched' ? (a.watchedAt || a.addedAt) : a.addedAt;
      var bDate = type === 'watched' ? (b.watchedAt || b.addedAt) : b.addedAt;
      return String(bDate).localeCompare(String(aDate));
    });

    return movies;
  }

  function counts() {
    var movies = readMovies();
    var result = {
      total: movies.length,
      wishlist: 0,
      watched: 0,
      favourites: 0
    };

    movies.forEach(function (movie) {
      if (movie.wishlist) result.wishlist += 1;
      if (movie.watched) result.watched += 1;
      if (movie.favourite) result.favourites += 1;
    });

    return result;
  }

  function clearAll() {
    return writeJSON(KEYS.movies, []);
  }

  /* ------------------------------------------------------------------
     API key
     ------------------------------------------------------------------ */

  function getApiKey() {
    var raw = readRaw(KEYS.apiKey);
    return typeof raw === 'string' ? raw.trim() : '';
  }

  function setApiKey(key) {
    var clean = typeof key === 'string' ? key.trim() : '';
    if (!clean) return false;
    return writeRaw(KEYS.apiKey, clean);
  }

  function removeApiKey() {
    return removeRaw(KEYS.apiKey);
  }

  function hasApiKey() {
    return getApiKey() !== '';
  }

  /* ------------------------------------------------------------------
     Genre cache
     ------------------------------------------------------------------ */

  /** Returns a plain { "28": "Action", ... } map, or null when empty. */
  function getGenreCache() {
    var raw = readJSON(KEYS.genres, null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    var map = {};
    Object.keys(raw).forEach(function (id) {
      if (typeof raw[id] === 'string' && raw[id].trim()) {
        map[id] = raw[id].trim();
      }
    });

    return Object.keys(map).length ? map : null;
  }

  function setGenreCache(genres) {
    if (!genres || typeof genres !== 'object' || Array.isArray(genres)) return false;

    var clean = {};
    Object.keys(genres).forEach(function (id) {
      if (typeof genres[id] === 'string' && genres[id].trim()) {
        clean[id] = genres[id].trim();
      }
    });

    if (!Object.keys(clean).length) return false;
    return writeJSON(KEYS.genres, clean);
  }

  function clearGenreCache() {
    return removeRaw(KEYS.genres);
  }

  /* ------------------------------------------------------------------
     Export / import
     ------------------------------------------------------------------ */

  function exportData() {
    return {
      app: 'My Movie Shelf',
      version: EXPORT_VERSION,
      exportedAt: nowISO(),
      movies: readMovies()
    };
  }

  function exportJSON() {
    return JSON.stringify(exportData(), null, 2);
  }

  /**
   * Imports a backup string or object.
   * mode = 'merge'   keeps current movies and adds/updates from the backup.
   * mode = 'replace' wipes the collection and uses only the backup.
   * Returns { ok, added, updated, total, movies } or { ok:false, code, message }.
   */
  function importJSON(input, mode) {
    if (mode !== 'merge' && mode !== 'replace') {
      return { ok: false, code: 'BAD_MODE', message: 'Choose merge or replace before importing.' };
    }

    var data = input;
    if (typeof input === 'string') {
      try {
        data = JSON.parse(input);
      } catch (err) {
        return { ok: false, code: 'BAD_JSON', message: 'That file is not valid JSON.' };
      }
    }

    var list = Array.isArray(data) ? data : (data && Array.isArray(data.movies) ? data.movies : null);
    if (!list) {
      return { ok: false, code: 'BAD_FORMAT', message: 'That does not look like a My Movie Shelf backup.' };
    }

    var incoming = dedupe(list.map(function (movie) {
      return normalizeMovie(movie);
    }).filter(Boolean));

    if (!incoming.length) {
      return { ok: false, code: 'EMPTY_IMPORT', message: 'No valid movies were found in that file.' };
    }

    var base = mode === 'replace' ? [] : readMovies();
    var added = 0;
    var updated = 0;

    incoming.forEach(function (movie) {
      var index = findIndex(base, movie.id);
      if (index === -1) {
        base.push(movie);
        added += 1;
      } else {
        base[index] = mergeMovies(base[index], movie);
        updated += 1;
      }
    });

    var saved = saveMovies(base);
    if (!saved) {
      return {
        ok: false,
        code: 'SAVE_FAILED',
        message: 'The backup could not be saved. This browser may be blocking or out of localStorage.'
      };
    }

    return {
      ok: true,
      mode: mode,
      added: added,
      updated: updated,
      total: saved.length,
      movies: saved
    };
  }

  /* ------------------------------------------------------------------
     Expose the module
     ------------------------------------------------------------------ */

  global.MovieStorage = {
    KEYS: KEYS,
    LIST_TYPES: LIST_TYPES,

    /* collection */
    getAll: getAll,
    getById: getById,
    add: add,
    update: update,
    remove: remove,

    /* flags and fields */
    toggleWishlist: toggleWishlist,
    toggleWatched: toggleWatched,
    toggleFavourite: toggleFavourite,
    setRating: setRating,
    setNote: setNote,
    listByType: listByType,
    counts: counts,
    clearAll: clearAll,

    /* API key */
    getApiKey: getApiKey,
    setApiKey: setApiKey,
    removeApiKey: removeApiKey,
    hasApiKey: hasApiKey,

    /* genre cache */
    getGenreCache: getGenreCache,
    setGenreCache: setGenreCache,
    clearGenreCache: clearGenreCache,

    /* backup */
    exportData: exportData,
    exportJSON: exportJSON,
    importJSON: importJSON,

    /* exposed for tests/other modules */
    normalizeMovie: normalizeMovie
  };
})(window);
