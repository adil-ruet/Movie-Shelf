/* ==========================================================================
   My Movie Shelf — js/search.js
   Catalog page: loads "Popular now" before the first search, renders TMDB
   results as index cards, and keeps the wishlist / watched / favourite
   toggles in sync with the saved collection.
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage;
  var api = window.MovieAPI;
  var ui = window.MovieUI;

  var ACTIONS = {
    wishlist: {
      off: 'Add to wishlist',
      on: 'On wishlist',
      addTitle: 'Add to wishlist',
      removeTitle: 'Remove from wishlist'
    },
    watched: {
      off: 'Mark watched',
      on: 'Watched',
      addTitle: 'Mark as watched',
      removeTitle: 'Mark as unwatched'
    },
    favourite: {
      off: 'Favourite',
      on: 'Favourited',
      addTitle: 'Add to favourites',
      removeTitle: 'Remove from favourites'
    }
  };

  var els = {};
  var rendered = {};
  var mode = 'popular'; /* 'popular' or 'search' */
  var requestToken = 0;

  function byId(id) {
    return document.getElementById(id);
  }

  /* ------------------------------------------------------------------
     Shared helpers
     ------------------------------------------------------------------ */

  function toast(message, type) {
    if (ui && ui.toast) ui.toast(message, type);
  }

  function refreshCounts() {
    if (ui && ui.refreshCounts) ui.refreshCounts();
  }

  function setHeading(title, kicker) {
    if (els.heading) els.heading.textContent = title;
    if (els.kicker) els.kicker.textContent = kicker;
  }

  function setCount(text) {
    if (els.count) els.count.textContent = text;
  }

  function showNotice(text, type, action) {
    if (!els.message) return;

    els.message.textContent = '';
    els.message.className = 'notice' + (type ? ' notice--' + type : '');
    els.message.appendChild(document.createTextNode(text));

    if (action) {
      els.message.appendChild(document.createTextNode(' '));
      var link = document.createElement('a');
      link.href = action.href;
      link.textContent = action.label;
      els.message.appendChild(link);
    }

    els.message.hidden = false;
  }

  function hideNotice() {
    if (!els.message) return;
    els.message.textContent = '';
    els.message.className = 'notice';
    els.message.hidden = true;
  }

  function setLoading(loading) {
    if (els.loading) els.loading.hidden = !loading;
    if (els.resultsSection) {
      els.resultsSection.setAttribute('aria-busy', loading ? 'true' : 'false');
    }
    if (loading) {
      if (els.grid) els.grid.hidden = true;
      if (els.empty) els.empty.hidden = true;
      setCount('');
    }
  }

  function clearResults() {
    if (!els.grid) return;
    els.grid.textContent = '';
    rendered = {};
  }

  function showEmpty(title, text, action) {
    clearResults();

    if (els.loading) els.loading.hidden = true;
    if (els.grid) els.grid.hidden = true;
    if (els.empty) els.empty.hidden = false;
    if (els.emptyTitle) els.emptyTitle.textContent = title;
    if (els.emptyText) els.emptyText.textContent = text;

    if (els.emptyAction) {
      if (action) {
        els.emptyAction.hidden = false;
        if (els.emptyLink) {
          els.emptyLink.href = action.href;
          els.emptyLink.textContent = action.label;
        }
      } else {
        els.emptyAction.hidden = true;
      }
    }

    if (els.resultsSection) els.resultsSection.setAttribute('aria-busy', 'false');
  }

  function setButtonBusy(busy) {
    if (!els.button) return;

    if (busy) {
      if (!els.button.dataset.label) els.button.dataset.label = els.button.textContent;
      els.button.textContent = 'Searching\u2026';
      els.button.disabled = true;
      els.button.setAttribute('aria-busy', 'true');
    } else {
      if (els.button.dataset.label) {
        els.button.textContent = els.button.dataset.label;
        delete els.button.dataset.label;
      }
      els.button.disabled = false;
      els.button.removeAttribute('aria-busy');
    }
  }

  /* ------------------------------------------------------------------
     Saved-state helpers
     ------------------------------------------------------------------ */

  function buildSavedIndex() {
    var index = {};
    if (!storage) return index;

    storage.getAll().forEach(function (movie) {
      index[String(movie.id)] = movie;
    });

    return index;
  }

  function setActionState(button, action, active) {
    var config = ACTIONS[action];
    if (!button || !config) return;

    button.textContent = active ? config.on : config.off;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.title = active ? config.removeTitle : config.addTitle;
    button.classList.toggle('is-on', active);
  }

  function updateCardButtons(card, saved) {
    Object.keys(ACTIONS).forEach(function (action) {
      var button = card.querySelector('[data-action="' + action + '"]');
      setActionState(button, action, !!(saved && saved[action]));
    });
  }

  function syncCard(movieId) {
    if (!els.grid || !storage) return;

    var saved = storage.getById(movieId);
    var cards = els.grid.querySelectorAll('.index-card');
    var target = String(movieId);

    for (var i = 0; i < cards.length; i += 1) {
      if (cards[i].dataset.movieId === target) updateCardButtons(cards[i], saved);
    }
  }

  function syncAllCards() {
    if (!els.grid) return;

    var index = buildSavedIndex();
    var cards = els.grid.querySelectorAll('.index-card');

    for (var i = 0; i < cards.length; i += 1) {
      updateCardButtons(cards[i], index[cards[i].dataset.movieId] || null);
    }
  }

  /* ------------------------------------------------------------------
     Card building
     ------------------------------------------------------------------ */

  function createPosterFallback(movie) {
    var fallback = document.createElement('div');
    fallback.className = 'poster-fallback';
    fallback.setAttribute('aria-hidden', 'true');

    var initial = document.createElement('span');
    initial.className = 'poster-fallback__initial';
    initial.textContent = String(movie.title || '?').trim().charAt(0).toUpperCase() || '?';

    var label = document.createElement('span');
    label.className = 'poster-fallback__label';
    label.textContent = 'No poster';

    fallback.appendChild(initial);
    fallback.appendChild(label);
    return fallback;
  }

  function createPoster(movie, saved) {
    var wrap = document.createElement('div');
    wrap.className = 'index-card__poster';

    var path = movie.poster_path || (saved && saved.poster_path) || '';
    var url = api && api.posterUrl ? api.posterUrl(path) : '';

    if (!url) {
      wrap.appendChild(createPosterFallback(movie));
      return wrap;
    }

    var img = document.createElement('img');
    img.alt = 'Poster for ' + movie.title;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = 180;
    img.height = 270;

    img.addEventListener('error', function () {
      if (img.parentNode) img.parentNode.removeChild(img);
      wrap.appendChild(createPosterFallback(movie));
    }, { once: true });

    img.src = url;
    wrap.appendChild(img);
    return wrap;
  }

  function createActionButton(action, saved) {
    var config = ACTIONS[action];
    var button = document.createElement('button');

    button.type = 'button';
    button.className = 'btn btn--small index-card__action';
    button.dataset.action = action;
    button.setAttribute('aria-pressed', 'false');
    if (config) button.title = config.addTitle;

    setActionState(button, action, !!(saved && saved[action]));
    return button;
  }

  function createCard(movie, saved) {
    var card = document.createElement('article');
    card.className = 'index-card';
    card.dataset.movieId = String(movie.id);

    card.appendChild(createPoster(movie, saved));

    var body = document.createElement('div');
    body.className = 'index-card__body';

    var ref = document.createElement('p');
    ref.className = 'index-card__ref';
    ref.textContent = 'Catalog no. ' + movie.id;

    var title = document.createElement('h3');
    title.className = 'index-card__title';
    title.textContent = movie.title || 'Untitled';

    var meta = document.createElement('p');
    meta.className = 'index-card__meta';

    var year = document.createElement('span');
    year.className = 'index-card__year';
    year.textContent = movie.year ? String(movie.year) : 'Year unknown';

    var genres = document.createElement('span');
    genres.className = 'index-card__genres';
    var names = (movie.genres && movie.genres.length)
      ? movie.genres
      : ((saved && saved.genres) || []);
    genres.textContent = names.length ? names.join(' \u00b7 ') : 'Other';

    meta.appendChild(year);
    meta.appendChild(genres);

    var actions = document.createElement('div');
    actions.className = 'index-card__actions';
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', 'Shelf actions for ' + (movie.title || 'this movie'));

    Object.keys(ACTIONS).forEach(function (action) {
      actions.appendChild(createActionButton(action, saved));
    });

    body.appendChild(ref);
    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(actions);
    card.appendChild(body);

    return card;
  }

  function renderMovies(movies) {
    if (!els.grid) return;

    clearResults();
    if (els.empty) els.empty.hidden = true;
    els.grid.hidden = false;

    var savedIndex = buildSavedIndex();
    var fragment = document.createDocumentFragment();

    movies.forEach(function (movie) {
      if (!movie) return;
      rendered[String(movie.id)] = movie;
      fragment.appendChild(createCard(movie, savedIndex[String(movie.id)]));
    });

    els.grid.appendChild(fragment);
  }

  /* ------------------------------------------------------------------
     Shelf actions
     ------------------------------------------------------------------ */

  function actionMessage(movie, action, saved, before) {
    var title = '"' + (movie.title || 'This movie') + '"';

    if (action === 'wishlist') {
      if (saved.wishlist) {
        return before && before.watched
          ? title + ' moved from Watched to your wishlist.'
          : title + ' added to your wishlist.';
      }
      return title + ' removed from your wishlist.';
    }

    if (action === 'watched') {
      if (saved.watched) {
        return before && before.wishlist
          ? title + ' marked watched and taken off your wishlist.'
          : title + ' marked watched.';
      }
      return title + ' marked unwatched.';
    }

    return saved.favourite
      ? title + ' added to favourites.'
      : title + ' removed from favourites.';
  }

  function handleAction(movie, action) {
    if (!ACTIONS[action] || !storage) return;

    var before = storage.getById(movie.id);
    var saved = null;

    try {
      if (!before) {
        var seed = {};
        Object.keys(movie).forEach(function (key) {
          seed[key] = movie[key];
        });

        if (action === 'wishlist') {
          seed.wishlist = true;
          seed.watched = false;
          seed.watchedAt = null;
        } else if (action === 'watched') {
          seed.watched = true;
          seed.wishlist = false;
        } else {
          seed.favourite = true;
        }

        saved = storage.add(seed);
      } else {
        storage.add(movie); /* refresh metadata, keep existing flags */
        if (action === 'wishlist') saved = storage.toggleWishlist(movie.id);
        else if (action === 'watched') saved = storage.toggleWatched(movie.id);
        else saved = storage.toggleFavourite(movie.id);
      }
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that change. This browser may be blocking localStorage.', 'error');
      return;
    }

    syncCard(movie.id);
    refreshCounts();

    var type = (saved[action] ? 'success' : '');
    toast(actionMessage(movie, action, saved, before), type);
  }

  function handleGridClick(event) {
    var target = event.target;
    var button = target && target.closest ? target.closest('button[data-action]') : null;
    if (!button || !els.grid || !els.grid.contains(button)) return;

    var card = button.closest('.index-card');
    if (!card) return;

    var movie = rendered[card.dataset.movieId];
    if (movie) handleAction(movie, button.dataset.action);
  }

  /* ------------------------------------------------------------------
     API calls
     ------------------------------------------------------------------ */

  function handleApiError(result) {
    var code = result && result.code;
    var message = result && result.message;
    var action = null;
    var title;
    var text;

    if (code === 'NO_KEY') {
      message = 'No TMDB API key saved. Add your key in Settings to use the catalog.';
      action = { href: 'settings.html', label: 'Open Settings' };
      title = 'The catalog is locked';
      text = 'A TMDB API key opens the drawer.';
    } else if (code === 'INVALID_KEY') {
      message = 'TMDB rejected the saved API key (401). Check or replace it in Settings.';
      action = { href: 'settings.html', label: 'Open Settings' };
      title = 'The key was refused';
      text = 'Check the key in Settings, then try again.';
    } else if (code === 'OFFLINE') {
      message = 'Could not reach TMDB. Check your internet connection and try again.';
      title = 'The catalog is offline';
      text = 'Reconnect to the internet and try again.';
    } else if (code === 'RATE_LIMIT') {
      message = 'TMDB is limiting requests right now. Wait a moment, then try again.';
      title = 'The catalog is busy';
      text = 'Wait a moment, then search again.';
    } else {
      message = message || 'Something went wrong while talking to TMDB. Try again shortly.';
      title = 'The drawer jammed';
      text = 'Try again in a moment.';
    }

    showNotice(message, 'error', action);
    setCount('');
    showEmpty(title, text, null);
  }

  function setNoKeyState() {
    requestToken += 1;
    mode = 'popular';

    setHeading('Popular now', 'From the catalog');
    hideNotice();
    setLoading(false);
    setButtonBusy(false);
    clearResults();
    setCount('');
    showEmpty(
      'The catalog is locked',
      'Add your TMDB API key in Settings to see popular movies and search the shelves.',
      { href: 'settings.html', label: 'Open Settings' }
    );
  }

  async function loadPopular() {
    if (!storage || !api) return;
    if (!storage.hasApiKey()) {
      setNoKeyState();
      return;
    }

    mode = 'popular';
    setHeading('Popular now', 'From the catalog');
    hideNotice();
    clearResults();
    setButtonBusy(false);
    setLoading(true);

    var token = ++requestToken;
    var result;

    try {
      result = await api.getPopular();
    } catch (err) {
      result = { ok: false, code: 'UNKNOWN', message: 'Could not load popular movies.' };
    }

    if (token !== requestToken) return;
    setLoading(false);

    if (!result.ok) {
      handleApiError(result);
      return;
    }

    if (!result.movies || !result.movies.length) {
      showEmpty('The drawer is empty', 'No popular movies came back. Try a search instead.', null);
      return;
    }

    renderMovies(result.movies);
    setCount(result.movies.length + (result.movies.length === 1
      ? ' film from the catalog'
      : ' films from the catalog'));
  }

  async function runSearch(query) {
    if (!storage || !api) return;

    mode = 'search';
    setHeading('Results for "' + query + '"', 'Card catalog');
    hideNotice();
    clearResults();
    setLoading(true);
    setButtonBusy(true);

    var token = ++requestToken;
    var result;

    try {
      result = await api.searchMovies(query);
    } catch (err) {
      result = { ok: false, code: 'UNKNOWN', message: 'The search could not be completed.' };
    }

    if (token === requestToken) setButtonBusy(false);
    if (token !== requestToken) return;

    setLoading(false);

    if (!result.ok) {
      handleApiError(result);
      return;
    }

    if (result.empty) {
      setCount('0 matches');
      showEmpty(
        'No cards in the drawer',
        result.message || 'No movies matched that title. Try a shorter title or check the spelling.',
        null
      );
      return;
    }

    renderMovies(result.movies);

    var countText = result.movies.length + (result.movies.length === 1 ? ' match' : ' matches');
    if (result.totalResults > result.movies.length) {
      countText += ' \u00b7 ' + Number(result.totalResults).toLocaleString() + ' total';
    }
    setCount(countText);
  }

  function onSubmit(event) {
    event.preventDefault();

    var query = els.input.value.replace(/\s+/g, ' ').trim();

    if (!query) {
      showNotice('Type a movie title before searching.', 'error');
      els.input.focus();
      return;
    }

    if (!storage || !storage.hasApiKey()) {
      showNotice(
        'No TMDB API key saved. Add your key in Settings to search the catalog.',
        'error',
        { href: 'settings.html', label: 'Open Settings' }
      );
      els.input.focus();
      return;
    }

    if (els.input.value !== query) els.input.value = query;
    runSearch(query);
  }

  /* ------------------------------------------------------------------
     Cross-tab changes
     ------------------------------------------------------------------ */

  function onStorage(event) {
    if (!storage) return;

    if (!event.key || event.key === storage.KEYS.movies) syncAllCards();

    if (!event.key || event.key === storage.KEYS.apiKey) {
      if (!storage.hasApiKey()) {
        setNoKeyState();
        return;
      }
      if (mode === 'popular' && (!els.grid || !els.grid.children.length)) {
        loadPopular();
      }
    }
  }

  /** Returning from Settings via the back button can restore a stale page. */
  function onPageShow(event) {
    if (!event.persisted || !storage) return;

    if (!storage.hasApiKey()) {
      setNoKeyState();
      return;
    }

    if (mode === 'popular' && (!els.grid || !els.grid.children.length)) loadPopular();
    else syncAllCards();
  }

  /* ------------------------------------------------------------------
     Start
     ------------------------------------------------------------------ */

  function init() {
    if (!storage || !api) return;

    els.form = byId('search-form');
    els.input = byId('search-input');
    els.button = byId('search-button');
    els.message = byId('search-message');
    els.resultsSection = byId('results-section');
    els.heading = byId('results-heading');
    els.kicker = byId('results-kicker');
    els.count = byId('results-count');
    els.grid = byId('results-grid');
    els.empty = byId('empty-state');
    els.emptyTitle = byId('empty-title');
    els.emptyText = byId('empty-text');
    els.emptyAction = byId('empty-action');
    els.emptyLink = byId('empty-link');
    els.loading = byId('catalog-loading');

    if (!els.form || !els.grid) return;

    els.form.addEventListener('submit', onSubmit);
    els.grid.addEventListener('click', handleGridClick);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onPageShow);

    if (!storage.hasApiKey()) setNoKeyState();
    else loadPopular();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
