/* ==========================================================================
   My Movie Shelf — js/suggest.js
   "Suggested for you": films picked from the user's taste.
     - Favourite or highly rated films (up to 10) are used as seeds; their
       TMDB recommendations are scored by how many seeds recommend a film
       plus a small vote_average weight.
     - With fewer than 3 seeds, the user's top 2 genres drive /discover/movie.
     - Results are cached in sessionStorage for 30 minutes.
   The module also mounts the home page "Suggested for you" shelf when the
   page provides the matching elements (and stays dormant elsewhere).
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage || null;
  var api = window.MovieAPI || null;
  var ui = window.MovieUI || null;

  var SOURCE_LIMIT = 10;
  var MIN_SOURCES = 3;
  var SUGGESTION_LIMIT = 12;
  var FALLBACK_GENRES = 2;
  var VOTE_WEIGHT = 0.05;
  var CACHE_PREFIX = 'mms.suggest.v1:';
  var CACHE_TTL_MS = 30 * 60 * 1000;

  /* ------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------ */

  function cloneMovie(movie) {
    if (!movie) return null;
    var copy = {};
    Object.keys(movie).forEach(function (key) {
      var value = movie[key];
      copy[key] = Array.isArray(value) ? value.slice() : value;
    });
    return copy;
  }

  function compareIds(a, b) {
    var numA = Number(a);
    var numB = Number(b);
    if (isFinite(numA) && isFinite(numB) && numA !== numB) return numA - numB;
    return String(a).localeCompare(String(b));
  }

  function suggestionResults(response) {
    if (!response) return [];
    if (Array.isArray(response)) return response;
    if (Array.isArray(response.results)) return response.results;
    if (Array.isArray(response.movies)) return response.movies;
    return [];
  }

  function withoutSaved(list, savedIds) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (item) {
      return item && item.id !== undefined && item.id !== null && !savedIds[String(item.id)];
    });
  }

  function decorateSuggestion(movie, raw, extra) {
    var result = cloneMovie(movie);
    var vote = Number(raw && raw.vote_average);
    var votes = Number(raw && raw.vote_count);

    result.vote_average = isFinite(vote) ? vote : 0;
    result.vote_count = isFinite(votes) ? votes : 0;

    if (extra) {
      Object.keys(extra).forEach(function (key) {
        result[key] = extra[key];
      });
    }

    return result;
  }

  /* ------------------------------------------------------------------
     sessionStorage cache (30 minutes), always inside try/catch
     ------------------------------------------------------------------ */

  function sessionStore() {
    try {
      return window.sessionStorage;
    } catch (err) {
      return null;
    }
  }

  function readCache(key) {
    var store = sessionStore();
    if (!store) return null;

    var raw;
    try {
      raw = store.getItem(key);
    } catch (err) {
      return null;
    }
    if (!raw) return null;

    var entry;
    try {
      entry = JSON.parse(raw);
    } catch (err) {
      removeCache(key);
      return null;
    }

    var savedAt = entry && Number(entry.savedAt);
    var age = Date.now() - savedAt;

    if (!entry || !Array.isArray(entry.suggestions) || !isFinite(savedAt) || age < 0 || age >= CACHE_TTL_MS) {
      removeCache(key);
      return null;
    }

    return entry.suggestions;
  }

  function writeCache(key, suggestions) {
    var store = sessionStore();
    if (!store) return false;

    try {
      store.setItem(key, JSON.stringify({
        savedAt: Date.now(),
        suggestions: suggestions
      }));
      return true;
    } catch (err) {
      return false;
    }
  }

  function removeCache(key) {
    var store = sessionStore();
    if (!store) return;
    try {
      store.removeItem(key);
    } catch (err) {
      /* Ignore blocked storage. */
    }
  }

  function clearCache() {
    var store = sessionStore();
    if (!store) return;

    try {
      var keys = [];
      for (var i = 0; i < store.length; i += 1) {
        var key = store.key(i);
        if (key && key.indexOf(CACHE_PREFIX) === 0) keys.push(key);
      }
      keys.forEach(function (key) {
        store.removeItem(key);
      });
    } catch (err) {
      /* Ignore blocked storage. */
    }
  }

  /* ------------------------------------------------------------------
     Taste helpers
     ------------------------------------------------------------------ */

  /** The favourite / 4+ rated films that seed recommendations. */
  function pickSources(movies) {
    return movies.filter(function (movie) {
      return movie && (!!movie.favourite || Number(movie.rating) >= 4);
    }).slice(0, SOURCE_LIMIT);
  }

  /** The user's most common genres across the whole collection. */
  function topGenres(movies, limit) {
    var counts = {};
    var display = {};

    movies.forEach(function (movie) {
      if (!movie || !Array.isArray(movie.genres)) return;
      var seen = {};

      movie.genres.forEach(function (rawName) {
        var name = String(rawName || '').trim();
        if (!name || name.toLowerCase() === 'other') return;

        var key = name.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;

        if (!counts[key]) {
          counts[key] = 0;
          display[key] = name;
        }
        counts[key] += 1;
      });
    });

    return Object.keys(counts).sort(function (a, b) {
      if (counts[b] !== counts[a]) return counts[b] - counts[a];
      return display[a].localeCompare(display[b]);
    }).slice(0, limit).map(function (key) {
      return display[key];
    });
  }

  function invertGenres(map) {
    var lookup = {};
    if (!map || typeof map !== 'object') return lookup;

    Object.keys(map).forEach(function (id) {
      var name = map[id];
      if (typeof name !== 'string' || !name.trim()) return;
      lookup[name.trim().toLowerCase()] = String(id);
    });

    return lookup;
  }

  /** Maps genre names from the collection to TMDB genre ids. */
  async function resolveGenreIds(names) {
    var map = (storage && storage.getGenreCache ? storage.getGenreCache() : null) || {};
    var lookup = invertGenres(map);
    var missing = names.some(function (name) {
      return !lookup[String(name).trim().toLowerCase()];
    });

    if (missing && api && api.loadGenres) {
      var loaded = null;
      var hasCached = Object.keys(map).length > 0;

      try {
        loaded = await api.loadGenres(hasCached);
      } catch (err) {
        loaded = null;
      }

      if (loaded && loaded.genres) {
        lookup = invertGenres(loaded.genres);
      }

      var anyResolved = names.some(function (name) {
        return !!lookup[String(name).trim().toLowerCase()];
      });

      if ((!loaded || !loaded.ok) && !anyResolved) {
        return {
          ok: false,
          code: (loaded && loaded.code) || 'UNKNOWN',
          message: (loaded && loaded.message) || 'Could not look up your favourite genres.'
        };
      }
    }

    var ids = [];
    var matchedNames = [];

    names.forEach(function (name) {
      var id = lookup[String(name).trim().toLowerCase()];
      if (!id || ids.indexOf(id) !== -1) return;
      ids.push(id);
      matchedNames.push(name);
    });

    return { ok: true, ids: ids, names: matchedNames };
  }

  function sortScored(list) {
    list.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.vote_average !== a.vote_average) return b.vote_average - a.vote_average;
      if (b.vote_count !== a.vote_count) return b.vote_count - a.vote_count;
      return compareIds(a.id, b.id);
    });
  }

  function sortByRating(list) {
    list.sort(function (a, b) {
      if (b.vote_average !== a.vote_average) return b.vote_average - a.vote_average;
      if (b.vote_count !== a.vote_count) return b.vote_count - a.vote_count;
      return compareIds(a.id, b.id);
    });
  }

  /* ------------------------------------------------------------------
     Recommendation path (3 or more seeds)
     ------------------------------------------------------------------ */

  async function safeRecommendations(id) {
    if (!api || !api.getRecommendations) {
      return { ok: false, code: 'UNAVAILABLE', message: 'Recommendations are not available on this page.' };
    }

    try {
      return await api.getRecommendations(id);
    } catch (err) {
      return { ok: false, code: 'UNKNOWN', message: 'Could not load recommendations.' };
    }
  }

  async function fromRecommendations(sources, savedIds) {
    var sourceIds = sources.map(function (movie) {
      return String(movie.id);
    });
    var cacheKey = CACHE_PREFIX + 'rec:' + sourceIds.join(',');

    var cached = readCache(cacheKey);
    if (cached) {
      return {
        ok: true,
        suggestions: withoutSaved(cached, savedIds).slice(0, SUGGESTION_LIMIT),
        source: 'recommendations',
        cached: true
      };
    }

    var responses = await Promise.all(sources.map(function (source) {
      return safeRecommendations(source.id);
    }));

    var firstError = null;
    var anySuccess = false;
    var candidates = {};

    responses.forEach(function (response, index) {
      if (!response || !response.ok) {
        if (!firstError && response) firstError = response;
        return;
      }

      anySuccess = true;
      var source = sources[index];
      var sourceTitle = source.title || 'a film you liked';
      var seen = {};

      suggestionResults(response).forEach(function (raw) {
        if (!raw || raw.id === undefined || raw.id === null) return;

        var key = String(raw.id);
        if (seen[key] || savedIds[key]) return;
        seen[key] = true;

        if (!candidates[key]) {
          candidates[key] = {
            raw: raw,
            count: 0,
            sourceId: source.id,
            sourceTitle: sourceTitle
          };
        }

        candidates[key].count += 1;
      });
    });

    if (!anySuccess) {
      var failure = firstError || {};
      return {
        ok: false,
        code: failure.code || 'UNKNOWN',
        message: failure.message || 'Something went wrong while loading suggestions.',
        suggestions: []
      };
    }

    var ranked = Object.keys(candidates).map(function (key) {
      var entry = candidates[key];
      var movie = api && api.toMovie ? api.toMovie(entry.raw) : null;
      if (!movie) return null;

      var vote = Number(entry.raw.vote_average);
      if (!isFinite(vote)) vote = 0;

      return decorateSuggestion(movie, entry.raw, {
        reason: 'Because you liked ' + entry.sourceTitle,
        score: entry.count + (vote * VOTE_WEIGHT),
        recommendCount: entry.count,
        sourceId: entry.sourceId,
        sourceTitle: entry.sourceTitle
      });
    }).filter(Boolean);

    sortScored(ranked);
    var top = ranked.slice(0, SUGGESTION_LIMIT);
    writeCache(cacheKey, top);

    return {
      ok: true,
      suggestions: top,
      source: 'recommendations',
      cached: false
    };
  }

  /* ------------------------------------------------------------------
     Genre fallback (fewer than 3 seeds)
     ------------------------------------------------------------------ */

  async function fromGenres(movies, savedIds) {
    var genreNames = topGenres(movies, FALLBACK_GENRES);
    if (!genreNames.length) {
      return { ok: true, suggestions: [], source: 'genres', reason: 'no-genres' };
    }

    var resolved = await resolveGenreIds(genreNames);
    if (!resolved.ok) {
      return {
        ok: false,
        code: resolved.code || 'UNKNOWN',
        message: resolved.message || 'Could not look up your favourite genres.',
        suggestions: []
      };
    }
    if (!resolved.ids.length) {
      return { ok: true, suggestions: [], source: 'genres', reason: 'no-genre-ids' };
    }

    var cacheKey = CACHE_PREFIX + 'genre:' + resolved.ids.join(',');
    var cached = readCache(cacheKey);
    if (cached) {
      return {
        ok: true,
        suggestions: withoutSaved(cached, savedIds).slice(0, SUGGESTION_LIMIT),
        source: 'genres',
        cached: true
      };
    }

    if (!api || !api.discoverByGenres) {
      return {
        ok: false,
        code: 'UNAVAILABLE',
        message: 'Genre discovery is not available on this page.',
        suggestions: []
      };
    }

    var response = null;
    try {
      response = await api.discoverByGenres(resolved.ids);
    } catch (err) {
      response = null;
    }

    if (!response || !response.ok) {
      var failure = response || {};
      return {
        ok: false,
        code: failure.code || 'UNKNOWN',
        message: failure.message || 'Could not discover movies right now.',
        suggestions: []
      };
    }

    var reason = 'Because you like ' + resolved.names.join(' & ');
    var seen = {};
    var ranked = [];

    suggestionResults(response).forEach(function (raw) {
      if (!raw || raw.id === undefined || raw.id === null) return;

      var key = String(raw.id);
      if (seen[key] || savedIds[key]) return;
      seen[key] = true;

      var movie = api.toMovie ? api.toMovie(raw) : null;
      if (!movie) return;

      /* Discover matched these genres, so keep names even without a cache. */
      if ((!movie.genres || !movie.genres.length) && resolved.names.length) {
        movie.genres = resolved.names.slice();
      }

      var vote = Number(raw.vote_average);
      if (!isFinite(vote)) vote = 0;
      var votes = Number(raw.vote_count);
      if (!isFinite(votes)) votes = 0;

      ranked.push(decorateSuggestion(movie, raw, {
        reason: reason,
        score: vote,
        vote_average: vote,
        vote_count: votes
      }));
    });

    sortByRating(ranked);
    var top = ranked.slice(0, SUGGESTION_LIMIT);
    writeCache(cacheKey, top);

    return {
      ok: true,
      suggestions: top,
      source: 'genres',
      cached: false
    };
  }

  /* ------------------------------------------------------------------
     Public: getSuggestions(collection)
     Resolves to an array of up to 12 suggestions, each with a reason.
     Error/status metadata (ok, code, message, source, cached) is attached
     to that array as non-enumerable properties, so callers get a plain
     list while the page can still tell a failure from an empty result.
     ------------------------------------------------------------------ */

  async function buildSuggestions(collection) {
    if (!api) {
      return {
        ok: false,
        code: 'UNAVAILABLE',
        message: 'Suggestions are not available on this page.',
        suggestions: []
      };
    }

    if (storage && storage.hasApiKey && !storage.hasApiKey()) {
      return {
        ok: false,
        code: 'NO_KEY',
        message: 'No TMDB API key saved. Add your key in Settings to see suggestions.',
        suggestions: []
      };
    }

    var movies = Array.isArray(collection) ? collection : (storage ? storage.getAll() : []);
    var savedIds = {};

    movies.forEach(function (movie) {
      if (movie && movie.id !== undefined && movie.id !== null) savedIds[String(movie.id)] = true;
    });

    var sources = pickSources(movies);

    if (sources.length >= MIN_SOURCES) {
      return fromRecommendations(sources, savedIds);
    }

    return fromGenres(movies, savedIds);
  }

  function attachMeta(list, result) {
    var items = Array.isArray(list) ? list : [];
    var meta = result || {};
    var keys = ['ok', 'code', 'message', 'source', 'cached', 'reason'];

    keys.forEach(function (key) {
      if (meta[key] === undefined) return;
      try {
        Object.defineProperty(items, key, {
          value: meta[key],
          enumerable: false,
          configurable: true
        });
      } catch (err) {
        items[key] = meta[key];
      }
    });

    try {
      Object.defineProperty(items, 'suggestions', {
        value: items,
        enumerable: false,
        configurable: true
      });
    } catch (err) {
      /* The array itself is still a usable result list. */
    }

    return items;
  }

  async function getSuggestions(collection) {
    var result = await buildSuggestions(collection);
    return attachMeta(result.suggestions, result);
  }

  /* ==================================================================
     Home page shelf controller
     ================================================================== */

  var els = {};
  var rendered = {};
  var requestToken = 0;
  var suppressChange = false;

  function byId(id) {
    return document.getElementById(id);
  }

  function toast(message, type) {
    if (ui && ui.toast) ui.toast(message, type);
  }

  function refreshCounts() {
    if (ui && ui.refreshCounts) ui.refreshCounts();
  }

  function dispatchChange() {
    if (typeof window.CustomEvent !== 'function') return;
    window.dispatchEvent(new window.CustomEvent('mms:collectionchange'));
  }

  function clearShelfList() {
    els.list.textContent = '';
    rendered = {};
    els.scroll.hidden = true;
  }

  function hideShelf() {
    els.section.hidden = true;
    els.section.removeAttribute('aria-busy');
    clearShelfList();
    els.status.hidden = true;
    els.status.textContent = '';
    if (els.count) els.count.textContent = '';
  }

  function renderLoading() {
    els.section.hidden = false;
    els.section.setAttribute('aria-busy', 'true');
    clearShelfList();
    if (els.count) els.count.textContent = '';

    els.status.textContent = '';
    els.status.hidden = false;
    els.status.appendChild(document.createTextNode('Looking for films you might like\u2026'));
  }

  function showStatus(text, action) {
    els.section.hidden = false;
    els.section.removeAttribute('aria-busy');
    clearShelfList();
    if (els.count) els.count.textContent = '';

    els.status.textContent = '';
    els.status.hidden = false;
    els.status.appendChild(document.createTextNode(text));

    if (!action) return;

    var control;
    if (action.href) {
      control = document.createElement('a');
      control.href = action.href;
    } else {
      control = document.createElement('button');
      control.type = 'button';
      if (action.onClick) control.addEventListener('click', action.onClick);
    }

    control.className = 'btn btn--small suggestion-status__action';
    control.textContent = action.label;

    els.status.appendChild(document.createTextNode(' '));
    els.status.appendChild(control);
  }

  function handleShelfError(result) {
    var code = result && result.code;

    if (code === 'NO_KEY') {
      /* The shared key banner already explains how to add a key. */
      hideShelf();
      return;
    }

    if (code === 'INVALID_KEY') {
      showStatus(
        'TMDB rejected the saved API key, so suggestions are on hold. Check the key in Settings.',
        { label: 'Open Settings', href: 'settings.html' }
      );
      return;
    }

    if (code === 'OFFLINE') {
      showStatus(
        'Suggestions need an internet connection to reach TMDB. Reconnect, then try again.',
        { label: 'Try again', onClick: loadShelf }
      );
      return;
    }

    if (code === 'RATE_LIMIT') {
      showStatus(
        'TMDB is busy right now. Wait a moment, then try suggestions again.',
        { label: 'Try again', onClick: loadShelf }
      );
      return;
    }

    showStatus(
      (result && result.message) || 'Suggestions are unavailable right now. Try again in a moment.',
      { label: 'Try again', onClick: loadShelf }
    );
  }

  function fillPoster(container, path, title) {
    container.textContent = '';

    var url = api && api.posterUrl ? api.posterUrl(path) : '';
    if (!url) {
      container.appendChild(posterFallback(title));
      return;
    }

    var image = document.createElement('img');
    image.alt = 'Poster for ' + (title || 'this movie');
    image.loading = 'lazy';
    image.decoding = 'async';
    image.width = 300;
    image.height = 450;
    image.addEventListener('error', function () {
      if (image.parentNode !== container) return;
      image.parentNode.removeChild(image);
      container.appendChild(posterFallback(title));
    }, { once: true });

    image.src = url;
    container.appendChild(image);
  }

  function posterFallback(title) {
    var fallback = document.createElement('div');
    fallback.className = 'poster-fallback';
    fallback.setAttribute('aria-hidden', 'true');

    var initial = document.createElement('span');
    initial.className = 'poster-fallback__initial';
    initial.textContent = String(title || '?').trim().charAt(0).toUpperCase() || '?';

    var label = document.createElement('span');
    label.className = 'poster-fallback__label';
    label.textContent = 'No poster';

    fallback.appendChild(initial);
    fallback.appendChild(label);
    return fallback;
  }

  function createCard(movie) {
    var item = document.createElement('li');
    item.className = 'recommendation-card suggestion-card';

    var href = 'movie.html?id=' + encodeURIComponent(movie.id);

    var posterLink = document.createElement('a');
    posterLink.className = 'recommendation-card__poster';
    posterLink.href = href;
    posterLink.setAttribute('aria-label', 'Open details for ' + (movie.title || 'this movie'));
    fillPoster(posterLink, movie.poster_path, movie.title);

    var body = document.createElement('div');
    body.className = 'recommendation-card__body';

    var title = document.createElement('a');
    title.className = 'recommendation-card__title';
    title.href = href;
    title.textContent = movie.title || 'Untitled';

    var meta = document.createElement('p');
    meta.className = 'recommendation-card__meta';
    var bits = [];
    if (movie.year) bits.push(String(movie.year));
    if (Number(movie.vote_average) > 0) bits.push('TMDB ' + Number(movie.vote_average).toFixed(1));
    meta.textContent = bits.join(' \u00b7 ') || 'Details on file';

    var reason = document.createElement('p');
    reason.className = 'suggestion-reason';
    reason.textContent = movie.reason || 'Picked for your shelf';

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn--small index-card__action recommendation-card__action suggestion-card__action';
    button.dataset.suggestAction = String(movie.id);
    button.setAttribute('aria-pressed', 'false');
    button.textContent = 'Add to wishlist';

    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(reason);
    body.appendChild(button);

    item.appendChild(posterLink);
    item.appendChild(body);
    return item;
  }

  function setButtonState(button, active) {
    button.textContent = active ? 'On wishlist' : 'Add to wishlist';
    button.classList.toggle('is-on', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.title = active ? 'Remove from wishlist' : 'Add to wishlist';
  }

  function syncButtons() {
    if (!els.list || !storage) return;

    var buttons = els.list.querySelectorAll('[data-suggest-action]');
    for (var i = 0; i < buttons.length; i += 1) {
      var saved = storage.getById(buttons[i].dataset.suggestAction);
      setButtonState(buttons[i], !!(saved && saved.wishlist));
    }
  }

  function renderShelf(suggestions) {
    clearShelfList();

    var fragment = document.createDocumentFragment();

    suggestions.forEach(function (movie) {
      if (!movie || movie.id === undefined || movie.id === null) return;
      rendered[String(movie.id)] = movie;
      fragment.appendChild(createCard(movie));
    });

    if (!fragment.childNodes.length) {
      showStatus('No suggestions yet. Rate or favourite a few films, and the shelf will start making picks.');
      return;
    }

    els.list.appendChild(fragment);
    syncButtons();

    els.section.hidden = false;
    els.section.removeAttribute('aria-busy');
    els.status.hidden = true;
    els.status.textContent = '';
    els.scroll.hidden = false;

    if (els.count) {
      els.count.textContent = suggestions.length + (suggestions.length === 1 ? ' pick' : ' picks');
    }
  }

  async function loadShelf() {
    if (!els.section || !storage || !api) return;

    var token = ++requestToken;

    if (!storage.hasApiKey()) {
      hideShelf();
      return;
    }

    var collection = storage.getAll();
    if (!collection.length) {
      hideShelf();
      return;
    }

    renderLoading();

    var result;
    try {
      result = await getSuggestions(collection);
    } catch (err) {
      result = {
        ok: false,
        code: 'UNKNOWN',
        message: 'Something went wrong while loading suggestions.',
        suggestions: []
      };
    }

    if (token !== requestToken) return;

    if (result && result.ok) {
      if (result.suggestions && result.suggestions.length) renderShelf(result.suggestions);
      else showStatus('No suggestions yet. Rate or favourite a few films, and the shelf will start making picks.');
      return;
    }

    handleShelfError(result || {});
  }

  function onShelfClick(event) {
    var button = event.target && event.target.closest
      ? event.target.closest('[data-suggest-action]')
      : null;
    if (!button || !els.list.contains(button)) return;

    addSuggestion(button.dataset.suggestAction);
  }

  function addSuggestion(id) {
    if (!storage) return;

    var movie = rendered[String(id)];
    if (!movie) return;

    var before = storage.getById(id);
    var saved = null;

    try {
      if (!before) {
        var seed = cloneMovie(movie);
        seed.wishlist = true;
        seed.watched = false;
        seed.watchedAt = null;
        seed.addedAt = new Date().toISOString();
        saved = storage.add(seed);
      } else {
        saved = storage.toggleWishlist(id);
      }
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that change. This browser may be blocking localStorage.', 'error');
      return;
    }

    syncButtons();
    refreshCounts();

    /* Let the home page refresh stats/shelves, but keep this shelf's cards
       in place so the button can show its "On wishlist" state. */
    suppressChange = true;
    try {
      dispatchChange();
    } finally {
      suppressChange = false;
    }

    var title = '"' + (movie.title || 'This movie') + '"';
    var message;

    if (saved.wishlist) {
      message = before && before.watched
        ? title + ' moved from Watched to your wishlist.'
        : title + ' added to your wishlist.';
    } else {
      message = title + ' removed from your wishlist.';
    }

    toast(message, saved.wishlist ? 'success' : '');
  }

  function onCollectionChange() {
    if (suppressChange) return;
    loadShelf();
  }

  function initShelf() {
    els.section = byId('suggestions-section');
    els.list = byId('suggestions-list');
    els.scroll = byId('suggestions-scroll');
    els.status = byId('suggestions-status');
    els.count = byId('suggestions-count');

    if (!els.section || !els.list || !els.scroll || !els.status) return;

    els.list.addEventListener('click', onShelfClick);
    window.addEventListener('mms:collectionchange', onCollectionChange);
    loadShelf();
  }

  /* ------------------------------------------------------------------
     Expose + start
     ------------------------------------------------------------------ */

  window.MovieSuggest = {
    getSuggestions: getSuggestions,
    clearCache: clearCache,
    CACHE_TTL_MS: CACHE_TTL_MS
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShelf);
  } else {
    initShelf();
  }
})();
