/* ==========================================================================
   My Movie Shelf — js/lists.js
   Shared logic for wishlist.html, watched.html and favourites.html.
   The page sets data-list="wishlist|watched|favourite" on <body>; this script
   builds the genre filter, the sort control and one shelf per genre.
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage;
  var ui = window.MovieUI;

  var CONFIG = {
    wishlist: {
      emptyTitle: 'Your wishlist is empty',
      emptyText: 'Add films from the catalog and they will wait for you on this shelf.'
    },
    watched: {
      emptyTitle: 'Nothing watched yet',
      emptyText: 'Mark a film watched from the catalog or a detail card and it will be stamped here.'
    },
    favourite: {
      emptyTitle: 'No favourites yet',
      emptyText: 'Tap the heart on any film to keep the ones you love together.'
    }
  };

  var type = '';
  var state = {
    genre: 'all',
    sort: 'newest'
  };

  var els = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function init() {
    if (!storage || !ui) return;

    type = document.body.getAttribute('data-list') || '';

    if (storage.LIST_TYPES.indexOf(type) === -1 || !CONFIG[type]) return;

    els.filter = byId('genre-filter');
    els.sort = byId('sort-order');
    els.shelves = byId('list-shelves');
    els.count = byId('list-count');

    if (!els.filter || !els.sort || !els.shelves) return;

    if (els.sort.value) state.sort = els.sort.value;

    els.filter.addEventListener('change', function () {
      state.genre = els.filter.value || 'all';
      render();
    });

    els.sort.addEventListener('change', function () {
      state.sort = els.sort.value || 'newest';
      render();
    });

    window.addEventListener('mms:collectionchange', render);

    render();
  }

  function render() {
    var movies = storage.listByType(type);

    renderFilter(movies);

    els.sort.disabled = movies.length === 0;
    els.filter.disabled = movies.length === 0;

    if (!movies.length) {
      renderEmpty();
      return;
    }

    renderShelves(movies);
  }

  function genreNames(movies) {
    var seen = {};
    var names = [];

    movies.forEach(function (movie) {
      var genres = movie.genres && movie.genres.length ? movie.genres : ['Other'];

      genres.forEach(function (genre) {
        var name = String(genre || 'Other').trim() || 'Other';
        var key = name.toLowerCase();

        if (seen[key]) return;
        seen[key] = true;
        names.push(name);
      });
    });

    return names.sort(function (a, b) {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return a.localeCompare(b);
    });
  }

  function renderFilter(movies) {
    var names = genreNames(movies);

    if (state.genre !== 'all' && names.indexOf(state.genre) === -1) {
      state.genre = 'all';
    }

    els.filter.textContent = '';

    var all = document.createElement('option');
    all.value = 'all';
    all.textContent = 'All genres';
    els.filter.appendChild(all);

    names.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      els.filter.appendChild(option);
    });

    els.filter.value = state.genre;
  }

  function groupByGenre(movies) {
    var groups = {};

    movies.forEach(function (movie) {
      var genres = movie.genres && movie.genres.length ? movie.genres : ['Other'];

      genres.forEach(function (genre) {
        var name = String(genre || 'Other').trim() || 'Other';
        if (!groups[name]) groups[name] = [];
        groups[name].push(movie);
      });
    });

    return groups;
  }

  function dateFor(movie) {
    if (type === 'watched') return movie.watchedAt || movie.addedAt;
    return movie.addedAt;
  }

  function compare(a, b) {
    var first;
    var second;

    if (state.sort === 'title') {
      return String(a.title).localeCompare(String(b.title));
    }

    if (state.sort === 'year') {
      first = Number(a.year) || 0;
      second = Number(b.year) || 0;
      return (second - first) || String(a.title).localeCompare(String(b.title));
    }

    if (state.sort === 'rating') {
      first = Number(a.rating) || 0;
      second = Number(b.rating) || 0;
      return (second - first) || String(a.title).localeCompare(String(b.title));
    }

    return String(dateFor(b)).localeCompare(String(dateFor(a))) ||
      String(a.title).localeCompare(String(b.title));
  }

  function renderShelves(movies) {
    var groups = groupByGenre(movies);
    var names = genreNames(movies);

    if (state.genre !== 'all') {
      names = names.filter(function (name) {
        return name === state.genre;
      });
    }

    els.shelves.textContent = '';

    names.forEach(function (name) {
      var list = groups[name].slice().sort(compare);

      els.shelves.appendChild(ui.createShelf(name, list, {
        headingTag: 'h3',
        label: name + ' shelf'
      }));
    });

    renderCount(movies, groups, names);
  }

  function renderCount(movies, groups, names) {
    if (!els.count) return;

    if (state.genre !== 'all') {
      var filtered = groups[state.genre] ? groups[state.genre].length : 0;
      els.count.textContent = filtered + (filtered === 1 ? ' film' : ' films') + ' in ' + state.genre;
      return;
    }

    var shelves = names.length;
    els.count.textContent = movies.length + (movies.length === 1 ? ' film' : ' films') +
      ' \u00b7 ' + shelves + (shelves === 1 ? ' genre shelf' : ' genre shelves');
  }

  function renderEmpty() {
    els.shelves.textContent = '';
    els.shelves.appendChild(ui.createEmptyState(
      CONFIG[type].emptyTitle,
      CONFIG[type].emptyText,
      'Browse the catalog',
      'search.html'
    ));

    if (els.count) els.count.textContent = 'No films yet';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
