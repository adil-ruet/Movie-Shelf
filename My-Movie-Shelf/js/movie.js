/* ==========================================================================
   My Movie Shelf — js/movie.js
   The full catalogue card page (movie.html?id=<tmdb id>). Loads one movie
   with credits, videos, recommendations and watch providers in a single
   TMDB request, renders its details, and keeps the shelf actions, stars
   and note in sync with localStorage.
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage;
  var api = window.MovieAPI;
  var ui = window.MovieUI;

  var CAST_PHOTO_BASE = 'https://image.tmdb.org/t/p/w185';

  var LABELS = {
    wishlist: { off: 'Add to wishlist', on: 'On wishlist' },
    watched: { off: 'Mark watched', on: 'Watched' },
    favourite: { off: 'Favourite', on: 'Favourited' }
  };

  var els = {};
  var movieId = null;
  var details = null;
  var currentMovie = null;
  var savedMovie = null;
  var recs = {};
  var genreMap = {};
  var noteTimer = null;
  var loadToken = 0;

  function byId(id) {
    return document.getElementById(id);
  }

  /* ------------------------------------------------------------------
     Start + data loading
     ------------------------------------------------------------------ */

  function init() {
    if (!storage || !api) return;

    cacheElements();
    bindEvents();

    var raw = new URLSearchParams(window.location.search).get('id');

    if (!raw || !/^\d+$/.test(raw) || Number(raw) <= 0) {
      showError({
        code: 'BAD_ID',
        message: 'No film was selected. Open one from the catalog or a shelf to see its full card.'
      });
      return;
    }

    movieId = Number(raw);
    load(movieId);
  }

  function cacheElements() {
    els.loading = byId('movie-loading');
    els.error = byId('movie-error');
    els.content = byId('movie-content');

    els.title = byId('movie-title');
    els.tagline = byId('movie-tagline');
    els.poster = byId('movie-poster');
    els.meta = byId('movie-meta');
    els.overview = byId('movie-overview');
    els.score = byId('movie-score');
    els.votes = byId('movie-votes');
    els.director = byId('movie-director');
    els.links = byId('movie-links');
    els.trailer = byId('movie-trailer');
    els.imdb = byId('movie-imdb');
    els.providers = byId('movie-providers');
    els.providerRegion = byId('movie-region');
    els.providerList = byId('provider-list');

    els.actions = document.querySelectorAll('[data-movie-action]');
    els.stars = document.querySelectorAll('#movie-stars .star');
    els.ratingText = byId('movie-rating-text');
    els.note = byId('movie-note');
    els.noteStatus = byId('movie-note-status');

    els.castSection = byId('cast-section');
    els.castList = byId('cast-list');
    els.recommendationsSection = byId('recommendations-section');
    els.recommendations = byId('recommendations');
  }

  function bindEvents() {
    els.actions.forEach(function (button) {
      button.addEventListener('click', onShelfAction);
    });

    els.stars.forEach(function (button) {
      button.addEventListener('click', onStarClick);
    });

    els.note.addEventListener('input', onNoteInput);

    if (els.recommendations) {
      els.recommendations.addEventListener('click', function (event) {
        var button = event.target && event.target.closest
          ? event.target.closest('[data-rec-action]')
          : null;
        if (!button || !els.recommendations.contains(button)) return;
        onRecommendationAction(button);
      });
    }

    window.addEventListener('pagehide', flushNoteSave);
  }

  async function load(id) {
    var token = ++loadToken;

    showLoading();

    var result;
    try {
      result = await api.getMovieDetails(id);
    } catch (err) {
      result = {
        ok: false,
        code: 'UNKNOWN',
        message: 'Something went wrong while opening this catalogue card.'
      };
    }

    if (token !== loadToken) return;

    if (!result || !result.ok) {
      showError(result || {});
      return;
    }

    if (!result.movie || result.movie.id === undefined || result.movie.id === null) {
      showError({
        code: 'BAD_RESPONSE',
        message: 'TMDB sent an empty catalogue card. Try again shortly.'
      });
      return;
    }

    details = result.movie;
    currentMovie = api.toMovie(details);
    savedMovie = storage.getById(movieId);

    genreMap = {};
    var cachedGenres = storage.getGenreCache() || {};
    Object.keys(cachedGenres).forEach(function (id) {
      genreMap[id] = cachedGenres[id];
    });
    (details.genres || []).forEach(function (genre) {
      if (genre && genre.id !== undefined && genre.name) {
        genreMap[String(genre.id)] = String(genre.name);
      }
    });

    render(details);
    showContent();
  }

  function showLoading() {
    els.loading.hidden = false;
    els.error.hidden = true;
    els.content.hidden = true;
  }

  function showContent() {
    els.loading.hidden = true;
    els.error.hidden = true;
    els.content.hidden = false;
  }

  /* ------------------------------------------------------------------
     Error state: no key, 404, offline, bad link
     ------------------------------------------------------------------ */

  function showError(result) {
    var code = (result && result.code) || 'UNKNOWN';
    var title = 'The card drawer jammed';
    var text = (result && result.message) || 'Something went wrong while talking to TMDB. Try again shortly.';
    var action = null;
    var retry = false;

    if (code === 'NO_KEY') {
      title = 'The catalogue is locked';
      text = 'Add your TMDB API key in Settings to open this film\u2019s catalogue card.';
      action = { href: 'settings.html', label: 'Open Settings' };
    } else if (code === 'INVALID_KEY') {
      title = 'The key was refused';
      text = 'TMDB rejected the saved API key (401). Check or replace it in Settings, then try again.';
      action = { href: 'settings.html', label: 'Open Settings' };
    } else if (code === 'NOT_FOUND') {
      title = 'That film is not on file';
      text = 'TMDB could not find that movie (404). It may have been removed from the catalogue.';
      action = { href: 'search.html', label: 'Browse the catalog' };
    } else if (code === 'OFFLINE') {
      title = 'The catalogue is out of reach';
      text = 'Could not reach TMDB. Check your internet connection, then try again.';
      retry = true;
    } else if (code === 'RATE_LIMIT') {
      title = 'The catalogue is busy';
      text = 'TMDB is limiting requests right now. Wait a moment, then try again.';
      retry = true;
    } else if (code === 'BAD_ID') {
      title = 'No film selected';
      text = 'Open a film from the catalog or a shelf to see its full catalogue card.';
      action = { href: 'search.html', label: 'Browse the catalog' };
    } else if (code === 'BAD_RESPONSE') {
      retry = true;
    }

    els.error.textContent = '';

    var panel = document.createElement('div');
    panel.className = 'empty-state';

    var heading = document.createElement('h3');
    heading.textContent = title;
    panel.appendChild(heading);

    var copy = document.createElement('p');
    copy.textContent = text;
    panel.appendChild(copy);

    if (action) {
      var actionWrap = document.createElement('p');
      actionWrap.className = 'empty-state__action';

      var link = document.createElement('a');
      link.className = 'btn btn--primary';
      link.href = action.href;
      link.textContent = action.label;
      actionWrap.appendChild(link);
      panel.appendChild(actionWrap);
    }

    if (retry) {
      var retryWrap = document.createElement('p');
      retryWrap.className = 'empty-state__action';

      var retryButton = document.createElement('button');
      retryButton.type = 'button';
      retryButton.className = 'btn btn--primary';
      retryButton.textContent = 'Try again';
      retryButton.addEventListener('click', function () {
        if (movieId !== null) load(movieId);
      });

      retryWrap.appendChild(retryButton);
      panel.appendChild(retryWrap);
    }

    els.error.appendChild(panel);
    els.loading.hidden = true;
    els.content.hidden = true;
    els.error.hidden = false;
    document.title = 'Movie details \u00b7 My Movie Shelf';
  }

  /* ------------------------------------------------------------------
     Rendering the catalogue card
     ------------------------------------------------------------------ */

  function render(data) {
    var title = data.title || data.original_title || 'Untitled';

    document.title = title + ' \u00b7 My Movie Shelf';
    els.title.textContent = title;
    els.tagline.textContent = data.tagline || '';
    els.tagline.hidden = !data.tagline;

    fillPoster(els.poster, data.poster_path, title, false);
    renderMeta(data);
    els.overview.textContent = data.overview || 'No overview on file.';

    renderFacts(data);
    renderLinks(data);
    renderProviders(data);
    renderCast(data);
    renderRecommendations(data);

    savedMovie = storage.getById(movieId);
    renderShelfState(true);
  }

  function renderMeta(data) {
    var parts = [];
    var year = typeof data.release_date === 'string' && data.release_date.length >= 4
      ? data.release_date.slice(0, 4)
      : '';
    var runtime = formatRuntime(data.runtime);
    var genres = (data.genres || []).map(function (genre) {
      return genre && genre.name ? String(genre.name) : '';
    }).filter(Boolean);

    if (year) parts.push(year);
    if (runtime) parts.push(runtime);
    if (genres.length) parts.push(genres.join(' \u00b7 '));

    els.meta.textContent = parts.length ? parts.join('  \u00b7  ') : 'Details on file';
  }

  function formatRuntime(minutes) {
    var total = Number(minutes);
    if (!isFinite(total) || total <= 0) return '';

    total = Math.round(total);
    var hours = Math.floor(total / 60);
    var mins = total % 60;

    if (!hours) return mins + ' min';
    return hours + 'h' + (mins ? ' ' + mins + 'm' : '');
  }

  function renderFacts(data) {
    var score = Number(data.vote_average);
    var votes = Number(data.vote_count);

    els.score.textContent = isFinite(score) && score > 0
      ? score.toFixed(1) + ' / 10'
      : '\u2014';

    els.votes.textContent = isFinite(votes) && votes > 0
      ? votes.toLocaleString() + (votes === 1 ? ' vote' : ' votes')
      : 'No votes yet';

    els.director.textContent = findDirector(data) || 'Unknown';
  }

  function findDirector(data) {
    var crew = data.credits && Array.isArray(data.credits.crew) ? data.credits.crew : [];
    var names = [];

    crew.forEach(function (member) {
      if (member && member.job === 'Director' && member.name) {
        var name = String(member.name);
        if (names.indexOf(name) === -1) names.push(name);
      }
    });

    return names.join(', ');
  }

  function renderLinks(data) {
    var trailer = pickTrailer(data);
    var imdbId = typeof data.imdb_id === 'string' ? data.imdb_id.trim() : '';

    if (trailer) {
      els.trailer.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(trailer.key);
      els.trailer.hidden = false;
    } else {
      els.trailer.hidden = true;
      els.trailer.removeAttribute('href');
    }

    if (imdbId) {
      els.imdb.href = 'https://www.imdb.com/title/' + encodeURIComponent(imdbId) + '/';
      els.imdb.hidden = false;
    } else {
      els.imdb.hidden = true;
      els.imdb.removeAttribute('href');
    }

    els.links.hidden = !trailer && !imdbId;
  }

  function pickTrailer(data) {
    var videos = data.videos && Array.isArray(data.videos.results) ? data.videos.results : [];
    var youtube = videos.filter(function (video) {
      return video && video.site === 'YouTube' && video.key;
    });

    if (!youtube.length) return null;

    var officialTrailer = youtube.filter(function (video) {
      return video.type === 'Trailer' && video.official === true;
    })[0];
    if (officialTrailer) return officialTrailer;

    var trailer = youtube.filter(function (video) {
      return video.type === 'Trailer';
    })[0];
    if (trailer) return trailer;

    var teaser = youtube.filter(function (video) {
      return video.type === 'Teaser';
    })[0];
    return teaser || youtube[0];
  }

  /* ------------------------------------------------------------------
     Streaming providers for the browser's region
     ------------------------------------------------------------------ */

  function detectRegion() {
    var languages = [];

    if (navigator.languages && navigator.languages.length) {
      for (var i = 0; i < navigator.languages.length; i += 1) languages.push(navigator.languages[i]);
    }
    if (navigator.language) languages.push(navigator.language);

    for (var j = 0; j < languages.length; j += 1) {
      var match = /[-_]([A-Za-z]{2})$/.exec(String(languages[j]));
      if (match) return match[1].toUpperCase();
    }

    return 'US';
  }

  function renderProviders(data) {
    var payload = data['watch/providers'] || data.watchProviders || {};
    var results = payload.results || {};
    var region = detectRegion();
    var regionData = results[region];
    var groups = [
      { key: 'flatrate', label: 'Stream' },
      { key: 'free', label: 'Free' },
      { key: 'ads', label: 'Free with ads' },
      { key: 'rent', label: 'Rent' },
      { key: 'buy', label: 'Buy' }
    ];

    els.providerList.textContent = '';
    els.providers.hidden = true;

    if (!regionData) return;

    var seen = {};
    var fragment = document.createDocumentFragment();

    groups.forEach(function (group) {
      var providers = Array.isArray(regionData[group.key]) ? regionData[group.key] : [];

      providers.forEach(function (provider) {
        if (!provider || !provider.provider_name) return;
        var providerId = provider.provider_id !== undefined ? String(provider.provider_id) : provider.provider_name;
        var key = group.key + ':' + providerId;
        if (seen[key]) return;
        seen[key] = true;

        var item = document.createElement('li');
        item.className = 'provider-pill';

        var type = document.createElement('span');
        type.className = 'provider-pill__type';
        type.textContent = group.label;

        var name = document.createElement('span');
        name.className = 'provider-pill__name';
        name.textContent = String(provider.provider_name);

        item.appendChild(type);
        item.appendChild(name);
        fragment.appendChild(item);
      });
    });

    if (!fragment.childNodes.length) return;

    els.providerRegion.textContent = region;
    els.providerList.appendChild(fragment);
    els.providers.hidden = false;
  }

  /* ------------------------------------------------------------------
     Top 8 cast with photos
     ------------------------------------------------------------------ */

  function castPhotoUrl(path) {
    if (!path || typeof path !== 'string') return '';
    if (path.indexOf('http://') === 0 || path.indexOf('https://') === 0) return path;
    return CAST_PHOTO_BASE + (path.charAt(0) === '/' ? path : '/' + path);
  }

  function renderCast(data) {
    var cast = data.credits && Array.isArray(data.credits.cast)
      ? data.credits.cast.slice(0, 8)
      : [];

    els.castList.textContent = '';
    els.castSection.hidden = !cast.length;

    if (!cast.length) return;

    var fragment = document.createDocumentFragment();

    cast.forEach(function (member) {
      if (!member) return;

      var name = member.name ? String(member.name) : 'Unknown actor';
      var item = document.createElement('li');
      item.className = 'cast-card';

      var photo = document.createElement('div');
      photo.className = 'cast-card__photo';
      fillCastPhoto(photo, member.profile_path, name);

      var actor = document.createElement('p');
      actor.className = 'cast-card__name';
      actor.textContent = name;

      var role = document.createElement('p');
      role.className = 'cast-card__role';
      role.textContent = member.character ? String(member.character) : 'Cast';

      item.appendChild(photo);
      item.appendChild(actor);
      item.appendChild(role);
      fragment.appendChild(item);
    });

    els.castList.appendChild(fragment);
  }

  function fillCastPhoto(container, path, name) {
    container.textContent = '';

    var url = castPhotoUrl(path);
    if (!url) {
      container.appendChild(castFallback(name));
      return;
    }

    var image = document.createElement('img');
    image.alt = 'Photo of ' + name;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.width = 90;
    image.height = 135;
    image.addEventListener('error', function () {
      if (image.parentNode !== container) return;
      image.parentNode.removeChild(image);
      container.appendChild(castFallback(name));
    }, { once: true });

    image.src = url;
    container.appendChild(image);
  }

  function castFallback(name) {
    var fallback = document.createElement('div');
    fallback.className = 'cast-card__fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = String(name || '?').trim().charAt(0).toUpperCase() || '?';
    return fallback;
  }

  /* ------------------------------------------------------------------
     Posters (main poster and recommendation cards)
     ------------------------------------------------------------------ */

  function fillPoster(container, path, title, lazy) {
    container.textContent = '';

    var url = api.posterUrl(path);
    if (!url) {
      container.appendChild(posterFallback(title));
      return;
    }

    var image = document.createElement('img');
    image.alt = 'Poster for ' + (title || 'this movie');
    image.loading = lazy ? 'lazy' : 'eager';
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

  /* ------------------------------------------------------------------
     "More like this" — recommendations from the same API call
     ------------------------------------------------------------------ */

  function renderRecommendations(data) {
    var results = data.recommendations && Array.isArray(data.recommendations.results)
      ? data.recommendations.results
      : [];

    recs = {};
    els.recommendations.textContent = '';

    var fragment = document.createDocumentFragment();

    results.forEach(function (raw) {
      if (!raw || raw.id === undefined || raw.id === null) return;

      var copy = {};
      Object.keys(raw).forEach(function (key) {
        copy[key] = raw[key];
      });

      var names = (raw.genre_ids || []).map(function (id) {
        return genreMap[String(id)] || '';
      }).filter(Boolean);

      if (names.length) copy.genres = names;

      var movie = api.toMovie(copy);
      if (!movie) return;

      var entry = {
        raw: copy,
        movie: movie,
        score: Number(raw.vote_average) || 0
      };

      recs[String(movie.id)] = entry;
      fragment.appendChild(createRecommendationCard(entry));
    });

    if (!fragment.childNodes.length) {
      els.recommendationsSection.hidden = true;
      return;
    }

    els.recommendations.appendChild(fragment);
    els.recommendationsSection.hidden = false;
    syncRecommendationButtons();
  }

  function createRecommendationCard(entry) {
    var movie = entry.movie;
    var item = document.createElement('li');
    item.className = 'recommendation-card';

    var href = 'movie.html?id=' + encodeURIComponent(movie.id);

    var posterLink = document.createElement('a');
    posterLink.className = 'recommendation-card__poster';
    posterLink.href = href;
    posterLink.setAttribute('aria-label', 'Open details for ' + (movie.title || 'this movie'));
    fillPoster(posterLink, movie.poster_path, movie.title, true);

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
    if (entry.score > 0) bits.push('TMDB ' + entry.score.toFixed(1));
    meta.textContent = bits.join(' \u00b7 ') || 'Details on file';

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn--small index-card__action recommendation-card__action';
    button.dataset.recAction = String(movie.id);
    button.setAttribute('aria-pressed', 'false');
    button.textContent = 'Add to wishlist';

    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(button);

    item.appendChild(posterLink);
    item.appendChild(body);
    return item;
  }

  function setRecButtonState(button, active) {
    button.textContent = active ? 'On wishlist' : 'Add to wishlist';
    button.classList.toggle('is-on', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.title = active ? 'Remove from wishlist' : 'Add to wishlist';
  }

  function syncRecommendationButtons() {
    if (!els.recommendations) return;

    var buttons = els.recommendations.querySelectorAll('[data-rec-action]');
    for (var i = 0; i < buttons.length; i += 1) {
      var saved = storage.getById(buttons[i].dataset.recAction);
      setRecButtonState(buttons[i], !!(saved && saved.wishlist));
    }
  }

  function onRecommendationAction(button) {
    var id = button.dataset.recAction;
    var entry = recs[String(id)];
    if (!entry) return;

    var before = storage.getById(id);
    var saved = null;

    try {
      if (!before) {
        var seed = api.toMovie(entry.raw);
        if (!seed) return;
        seed.wishlist = true;
        seed.watched = false;
        seed.watchedAt = null;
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

    syncRecommendationButtons();
    notifyChange();

    var title = '"' + (entry.movie.title || 'This movie') + '"';
    var message = saved.wishlist
      ? (before && before.watched
        ? title + ' moved from Watched to your wishlist.'
        : title + ' added to your wishlist.')
      : title + ' removed from your wishlist.';

    toast(message, saved.wishlist ? 'success' : '');
  }

  /* ------------------------------------------------------------------
     Shelf state: Wishlist / Watched / Favourite, stars and note
     ------------------------------------------------------------------ */

  function renderShelfState(initial) {
    var flags = savedMovie || currentMovie || {
      wishlist: false,
      watched: false,
      favourite: false,
      rating: 0,
      note: ''
    };

    els.actions.forEach(function (button) {
      var action = button.dataset.movieAction;
      var active = !!flags[action];
      if (!LABELS[action]) return;

      button.textContent = active ? LABELS[action].on : LABELS[action].off;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.classList.toggle('is-on', active);
    });

    updateStars(flags.rating || 0);

    if (initial) {
      els.note.value = savedMovie ? (savedMovie.note || '') : '';
      els.noteStatus.textContent = 'Notes save automatically.';
      els.noteStatus.classList.remove('is-error');
    }
  }

  function updateStars(rating) {
    var value = Number(rating) || 0;

    els.stars.forEach(function (button) {
      var starValue = Number(button.dataset.rating);
      button.classList.toggle('is-on', starValue <= value);
      button.setAttribute('aria-pressed', starValue === value ? 'true' : 'false');
    });

    els.ratingText.textContent = value ? value + ' of 5' : 'No rating';
  }

  function cloneMovie(movie) {
    if (!movie) return null;
    var copy = {};
    Object.keys(movie).forEach(function (key) {
      var value = movie[key];
      copy[key] = Array.isArray(value) ? value.slice() : value;
    });
    return copy;
  }

  function ensureSaved() {
    var saved = storage.getById(movieId);
    if (saved) return saved;
    if (!currentMovie) return null;
    return storage.add(cloneMovie(currentMovie));
  }

  function onShelfAction(event) {
    var button = event.currentTarget;
    var action = button.dataset.movieAction;
    if (!LABELS[action] || !currentMovie) return;

    var before = storage.getById(movieId);
    var saved = null;

    try {
      if (!before) {
        var seed = cloneMovie(currentMovie);

        if (action === 'wishlist') {
          seed.wishlist = true;
          seed.watched = false;
          seed.watchedAt = null;
        } else if (action === 'watched') {
          seed.watched = true;
          seed.wishlist = false;
          seed.watchedAt = new Date().toISOString();
        } else {
          seed.favourite = true;
        }

        saved = storage.add(seed);
      } else {
        /* Refresh metadata but keep the existing flags. */
        storage.add(cloneMovie(currentMovie));

        if (action === 'wishlist') saved = storage.toggleWishlist(movieId);
        else if (action === 'watched') saved = storage.toggleWatched(movieId);
        else saved = storage.toggleFavourite(movieId);
      }
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that change. This browser may be blocking localStorage.', 'error');
      return;
    }

    savedMovie = saved;
    renderShelfState(false);
    syncRecommendationButtons();
    notifyChange();

    toast(actionMessage(before, action, saved), saved[action] ? 'success' : '');
  }

  function actionMessage(before, action, saved) {
    var title = '"' + ((details && (details.title || details.original_title)) || 'This movie') + '"';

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

  function onStarClick(event) {
    if (movieId === null || !currentMovie) return;

    var value = Number(event.currentTarget.dataset.rating);
    var saved = null;

    try {
      saved = ensureSaved();
      if (!saved) throw new Error('not saved');

      var next = saved.rating === value ? 0 : value;
      saved = storage.setRating(movieId, next);
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that rating. This browser may be blocking localStorage.', 'error');
      return;
    }

    savedMovie = saved;
    updateStars(saved.rating);
    syncRecommendationButtons();
    notifyChange();
  }

  function onNoteInput() {
    if (movieId === null) return;

    els.noteStatus.textContent = 'Saving\u2026';
    els.noteStatus.classList.remove('is-error');

    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(function () {
      noteTimer = null;
      commitNote(movieId, els.note.value);
    }, 450);
  }

  function flushNoteSave() {
    if (!noteTimer) return;
    clearTimeout(noteTimer);
    noteTimer = null;
    commitNote(movieId, els.note.value);
  }

  function commitNote(id, value) {
    if (id === null) return;

    var saved = null;

    try {
      saved = ensureSaved();
      if (!saved) throw new Error('not saved');
      saved = storage.setNote(id, value);
    } catch (err) {
      saved = null;
    }

    if (movieId !== id) return;

    if (!saved) {
      els.noteStatus.textContent = 'Could not save this note. The browser may be blocking localStorage.';
      els.noteStatus.classList.add('is-error');
      return;
    }

    savedMovie = saved;
    els.noteStatus.textContent = 'Saved.';
    els.noteStatus.classList.remove('is-error');
  }

  /* ------------------------------------------------------------------
     Shared helpers
     ------------------------------------------------------------------ */

  function notifyChange() {
    if (ui && ui.refreshCounts) ui.refreshCounts();

    if (typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('mms:collectionchange'));
    }
  }

  function toast(message, type) {
    if (ui && ui.toast) ui.toast(message, type);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
