/* ==========================================================================
   My Movie Shelf — js/home.js
   The front page: collection stats, a random wishlist pick that opens the
   shared detail card, a recently-added shelf, and one shelf per genre.
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage;
  var ui = window.MovieUI;
  var RECENT_LIMIT = 12;

  var els = {};
  var lastPickId = null;

  function byId(id) {
    return document.getElementById(id);
  }

  function init() {
    if (!storage || !ui) return;

    els.recentSection = byId('recent-section');
    els.recentShelf = byId('recent-shelf');
    els.recentCount = byId('recent-count');
    els.genreSection = byId('genre-section');
    els.genreShelves = byId('genre-shelves');
    els.homeEmpty = byId('home-empty');
    els.pickButton = byId('pick-random');
    els.pickStatus = byId('pick-status');

    if (els.pickButton) els.pickButton.addEventListener('click', pickRandom);
    window.addEventListener('mms:collectionchange', render);

    render();
  }

  function render() {
    var movies = storage.getAll();
    var counts = storage.counts();

    renderStats(movies, counts);
    renderPick();
    renderRecent(movies);
    renderGenres(movies);
    renderEmpty(movies);
  }

  function setStat(name, value, titleText, ariaText) {
    var node = document.querySelector('[data-stat="' + name + '"]');
    if (!node) return;

    node.textContent = value;

    if (titleText) node.title = titleText;
    else node.removeAttribute('title');

    if (name === 'average') {
      if (ariaText) node.setAttribute('aria-label', ariaText);
      else node.removeAttribute('aria-label');
    }
  }

  function renderStats(movies, counts) {
    setStat('total', String(counts.total));
    setStat('wishlist', String(counts.wishlist));
    setStat('watched', String(counts.watched));
    setStat('favourites', String(counts.favourites));

    var rated = movies.filter(function (movie) {
      return Number(movie.rating) > 0;
    });

    if (!rated.length) {
      setStat('average', '\u2014', 'No ratings yet', 'No films rated yet');
      return;
    }

    var total = rated.reduce(function (sum, movie) {
      return sum + Number(movie.rating);
    }, 0);
    var average = total / rated.length;
    var ratingCount = rated.length + (rated.length === 1 ? ' rated film' : ' rated films');

    setStat(
      'average',
      average.toFixed(1),
      'Average of ' + ratingCount,
      'Average rating ' + average.toFixed(1) + ' out of 5, from ' + ratingCount
    );
  }

  function renderPick() {
    if (!els.pickButton) return;

    var wishlist = storage.listByType('wishlist');
    els.pickButton.disabled = wishlist.length === 0;

    if (!wishlist.length) {
      els.pickStatus.textContent = 'Your wishlist is empty. Add a film from the Catalog to use this.';
      return;
    }

    els.pickStatus.textContent = wishlist.length === 1
      ? '1 film is waiting on your wishlist.'
      : wishlist.length + ' films are waiting on your wishlist.';
  }

  function pickRandom() {
    var wishlist = storage.listByType('wishlist');

    if (!wishlist.length) {
      renderPick();
      return;
    }

    var candidates = wishlist;

    if (wishlist.length > 1 && lastPickId !== null) {
      var filtered = wishlist.filter(function (movie) {
        return String(movie.id) !== lastPickId;
      });
      if (filtered.length) candidates = filtered;
    }

    var choice = candidates[Math.floor(Math.random() * candidates.length)];
    lastPickId = String(choice.id);

    els.pickStatus.textContent = 'Opened \u201c' + choice.title + '\u201d.';
    ui.openDetail(choice.id, els.pickButton);
  }

  function renderRecent(movies) {
    if (!els.recentSection || !els.recentShelf) return;

    if (!movies.length) {
      els.recentSection.hidden = true;
      els.recentShelf.textContent = '';
      return;
    }

    var sorted = movies.slice().sort(function (a, b) {
      return String(b.addedAt).localeCompare(String(a.addedAt));
    });
    var recent = sorted.slice(0, RECENT_LIMIT);

    els.recentSection.hidden = false;
    els.recentShelf.textContent = '';

    if (els.recentCount) {
      els.recentCount.textContent = sorted.length > recent.length
        ? recent.length + ' newest \u00b7 ' + sorted.length + ' total'
        : sorted.length + (sorted.length === 1 ? ' film' : ' films');
    }

    els.recentShelf.appendChild(ui.createShelf(null, recent, {
      label: 'Recently added shelf'
    }));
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

  function sortGenres(names) {
    return names.sort(function (a, b) {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return a.localeCompare(b);
    });
  }

  function renderGenres(movies) {
    if (!els.genreSection || !els.genreShelves) return;

    els.genreShelves.textContent = '';

    if (!movies.length) {
      els.genreSection.hidden = true;
      return;
    }

    els.genreSection.hidden = false;

    var groups = groupByGenre(movies);
    var names = sortGenres(Object.keys(groups));

    names.forEach(function (name) {
      var list = groups[name].slice().sort(function (a, b) {
        return String(a.title).localeCompare(String(b.title));
      });

      els.genreShelves.appendChild(ui.createShelf(name, list, {
        headingTag: 'h3',
        label: name + ' shelf'
      }));
    });
  }

  function renderEmpty(movies) {
    if (!els.homeEmpty) return;

    if (movies.length) {
      els.homeEmpty.hidden = true;
      els.homeEmpty.textContent = '';
      return;
    }

    els.homeEmpty.hidden = false;
    els.homeEmpty.textContent = '';

    if (ui.createEmptyState) {
      els.homeEmpty.appendChild(ui.createEmptyState(
        'The shelf is waiting',
        'No films yet. Browse the catalog, add a few to your wishlist, and your shelves will fill themselves.',
        'Browse the catalog',
        'search.html'
      ));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
