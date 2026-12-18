/* ==========================================================================
   My Movie Shelf — js/ui.js
   Shared page chrome: the library-tab navigation (with mobile menu and live
   count badges), the missing-key banner, toasts, the 3D genre shelves (CSS
   3D books standing on a wooden board), and the accessible book detail card.
   Pages opt in by including this script; everything degrades gracefully if
   storage.js is absent or the browser has no 3D transforms.
   ========================================================================== */
(function (global) {
  'use strict';

  var storage = global.MovieStorage || null;
  var toastTimer = null;
  var keyBanner = null;

  /** True when the browser can build real 3D transforms for the books. */
  var HAS_3D = (function () {
    try {
      return !!(global.CSS && typeof global.CSS.supports === 'function' &&
        global.CSS.supports('transform-style', 'preserve-3d') &&
        global.CSS.supports('perspective', '1px'));
    } catch (err) {
      return false;
    }
  })();

  function prefersReducedMotion() {
    return !!(global.matchMedia &&
      global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function canHoverPointer() {
    return !!(global.matchMedia &&
      global.matchMedia('(hover: hover) and (pointer: fine)').matches);
  }

  function init() {
    document.documentElement.classList.toggle('no-3d', !HAS_3D);
    initNav();
    initShelfClicks();
    initStorageSync();
    refreshCounts();
    updateKeyBanner();
  }

  /* ------------------------------------------------------------------
     Count badges
     ------------------------------------------------------------------ */

  function refreshCounts() {
    if (!storage) return;

    var totals = storage.counts();
    var values = {
      total: totals.total,
      wishlist: totals.wishlist,
      watched: totals.watched,
      favourites: totals.favourites
    };

    Object.keys(values).forEach(function (name) {
      var nodes = document.querySelectorAll('[data-count="' + name + '"]');
      for (var i = 0; i < nodes.length; i += 1) {
        nodes[i].textContent = String(values[name]);
      }
    });
  }

  /* ------------------------------------------------------------------
     Navigation: current tab + phone menu
     ------------------------------------------------------------------ */

  function initNav() {
    var headerInner = document.querySelector('.site-header__inner');
    var tabs = document.getElementById('main-tabs') || document.querySelector('.tabs');
    var siteHeader = document.querySelector('.site-header');

    if (!headerInner || !tabs) return;

    if (!tabs.id) tabs.id = 'main-tabs';
    if (siteHeader) siteHeader.classList.add('is-js');

    markCurrentTab(tabs);

    if (headerInner.querySelector('.nav-toggle')) return;

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'nav-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', tabs.id);
    toggle.innerHTML =
      '<span class="nav-toggle__bars" aria-hidden="true">' +
        '<span></span><span></span><span></span>' +
      '</span>' +
      '<span class="nav-toggle__text">Menu</span>';

    headerInner.insertBefore(toggle, tabs);

    var toggleText = toggle.querySelector('.nav-toggle__text');

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (toggleText) toggleText.textContent = open ? 'Close' : 'Menu';
      tabs.classList.toggle('is-open', open);
    }

    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });

    tabs.addEventListener('click', function (event) {
      if (event.target && event.target.closest && event.target.closest('a')) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !tabs.classList.contains('is-open')) return;
      var wasInside = tabs.contains(document.activeElement);
      setOpen(false);
      if (wasInside) toggle.focus();
    });

    document.addEventListener('click', function (event) {
      if (!tabs.classList.contains('is-open')) return;
      if (siteHeader && siteHeader.contains(event.target)) return;
      setOpen(false);
    });
  }

  /** Highlights the tab matching the current file when a page forgets to. */
  function markCurrentTab(tabs) {
    var file = global.location.pathname.split('/').pop() || 'index.html';
    var links = tabs.querySelectorAll('a[href]');

    for (var i = 0; i < links.length; i += 1) {
      var href = links[i].getAttribute('href');
      if (href === file) {
        links[i].classList.add('is-active');
        links[i].setAttribute('aria-current', 'page');
      }
    }
  }

  /* ------------------------------------------------------------------
     Missing API key banner (never shown on the settings page)
     ------------------------------------------------------------------ */

  function updateKeyBanner() {
    if (!storage) return;
    if (document.body.classList.contains('page--settings')) return;

    var main = document.getElementById('main');
    if (!main) return;

    if (storage.hasApiKey()) {
      removeBanner();
      return;
    }

    if (keyBanner && main.contains(keyBanner)) return;

    keyBanner = document.createElement('aside');
    keyBanner.className = 'key-banner';
    keyBanner.setAttribute('role', 'note');

    var message = document.createElement('p');
    var strong = document.createElement('strong');
    strong.textContent = 'No TMDB API key yet.';

    var link = document.createElement('a');
    link.href = 'settings.html';
    link.textContent = 'Add your key in Settings';

    message.appendChild(strong);
    message.appendChild(document.createTextNode(' '));
    message.appendChild(link);
    message.appendChild(document.createTextNode(' to search the catalog and load popular movies.'));

    keyBanner.appendChild(message);
    main.insertBefore(keyBanner, main.firstChild);
  }

  function removeBanner() {
    if (keyBanner && keyBanner.parentNode) keyBanner.parentNode.removeChild(keyBanner);
    keyBanner = null;
  }

  /* ------------------------------------------------------------------
     Toasts
     ------------------------------------------------------------------ */

  function toast(message, type) {
    var region = document.getElementById('toast-region');
    if (!region) return;

    var variant = typeof type === 'string' && /^[a-z]+$/.test(type) ? ' toast--' + type : '';
    region.textContent = message;
    region.className = 'toast is-visible' + variant;

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      region.classList.remove('is-visible');
    }, 3400);
  }

  /* ------------------------------------------------------------------
     Shelves, 3D books, shelf boards and empty states
     ------------------------------------------------------------------ */

  var SPINE_TONES = 6;
  var DETAIL_LABELS = {
    wishlist: { off: 'Add to wishlist', on: 'On wishlist' },
    watched: { off: 'Mark watched', on: 'Watched' },
    favourite: { off: 'Favourite', on: 'Favourited' }
  };

  var detailOverlay = null;
  var detailEls = {};
  var detailMovieId = null;
  var detailLastFocus = null;
  var detailTrigger = null;
  var detailCloseTimer = null;
  var detailNoteTimer = null;
  var detailConfirmTimer = null;
  var detailConfirmingRemove = false;
  var detailIsOpen = false;
  var rigTimer = null;
  var detailReturnTimer = null;

  /** Free-rotation state of the 3D book on the detail card. */
  var bookState = {
    turn: 0,
    tiltX: 0,
    coverOpen: false,
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startTurn: 0,
    startTiltX: 0
  };

  var COVER_OPEN_ANGLE = 160;

  function hashString(value) {
    var text = String(value);
    var hash = 0;

    for (var i = 0; i < text.length; i += 1) {
      hash = ((hash << 5) - hash) + text.charCodeAt(i);
      hash |= 0;
    }

    return Math.abs(hash);
  }

  /** Long titles get a smaller spine font so fewer characters are clipped. */
  function spineFontSize(title) {
    var length = title.length;

    if (length > 48) return '0.58rem';
    if (length > 34) return '0.64rem';
    if (length > 24) return '0.71rem';
    if (length > 16) return '0.79rem';
    return '0.88rem';
  }

  /** Deterministic book dimensions and colour tone from the movie id. */
  function bookMetrics(movie) {
    var hash = hashString(movie.id);

    return {
      hash: hash,
      tone: hash % SPINE_TONES,
      w: 42 + (hash % 17),          /* spine thickness: 42–58px */
      h: 156 + ((hash >> 3) % 44),  /* height: 156–199px */
      d: 86 + ((hash >> 6) % 26)    /* cover depth: 86–111px */
    };
  }

  function bookAriaLabel(movie, shelfLabel) {
    var title = movie.title || 'Untitled';
    var parts = [title];

    if (movie.year) parts.push(String(movie.year));
    parts.push('on shelf ' + (shelfLabel || 'the shelf'));

    if (movie.watched) {
      parts.push(movie.rating ? 'watched, rated ' + movie.rating + ' of 5' : 'watched');
    }
    if (movie.favourite) parts.push('favourite');
    parts.push('open details');

    return parts.join(', ');
  }

  /* ------------------------------------------------------------------
     Book builders
     ------------------------------------------------------------------ */

  function makeSpan(className, text) {
    var node = document.createElement('span');
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function posterUrlFor(movie) {
    return global.MovieAPI && typeof global.MovieAPI.posterUrl === 'function'
      ? global.MovieAPI.posterUrl(movie.poster_path)
      : '';
  }

  function createDisc(movie) {
    var disc = makeSpan('book__dvd');
    var title = movie.title || 'Untitled';
    disc.setAttribute('aria-hidden', 'true');

    var label = makeSpan('book__dvd-label');
    label.appendChild(makeSpan('book__dvd-initial', String(title).trim().charAt(0).toUpperCase() || '?'));
    label.appendChild(makeSpan('book__dvd-title', title));
    disc.appendChild(label);

    var url = posterUrlFor(movie);
    if (url) {
      var image = document.createElement('img');
      image.className = 'book__dvd-poster';
      image.alt = '';
      image.decoding = 'async';
      image.loading = 'lazy';
      image.addEventListener('error', function () {
        /* Offline or missing poster: the printed label underneath shows. */
        if (image.parentNode) image.parentNode.removeChild(image);
      }, { once: true });
      image.src = url;
      disc.appendChild(image);
    }

    disc.appendChild(makeSpan('book__dvd-sheen'));
    disc.appendChild(makeSpan('book__dvd-hole'));
    return disc;
  }

  /**
   * Builds one 3D book: a transparent shell (a <button> on the shelf, a plain
   * <div> on the detail stage) holding a preserve-3d body with the spine,
   * hinged front cover, back cover and page-edge faces. `scale` multiplies the
   * deterministic dimensions; all text is inserted with textContent.
   */
  function createBook(movie, options) {
    var opts = options || {};
    var isDetail = !!opts.detail;
    var scale = Number(opts.scale) > 0 ? Number(opts.scale) : 1;
    var metrics = bookMetrics(movie);
    var title = movie.title || 'Untitled';
    var year = movie.year ? String(movie.year) : '';
    var genres = movie.genres && movie.genres.length
      ? movie.genres.join(' \u00b7 ')
      : 'Other';
    var overview = movie.overview || 'No overview on file yet.';

    var el = document.createElement(isDetail ? 'div' : 'button');
    el.className = 'book spine spine--tone-' + metrics.tone + (isDetail ? ' book--detail' : '');
    el.style.setProperty('--book-w', (metrics.w * scale) + 'px');
    el.style.setProperty('--book-h', (metrics.h * scale) + 'px');
    el.style.setProperty('--book-d', (metrics.d * scale) + 'px');
    el.style.setProperty('--bk', String(scale));
    el.style.setProperty('--spine-fs', spineFontSize(title));

    if (isDetail) {
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.type = 'button';
      el.dataset.openMovie = String(movie.id);
      el.setAttribute('aria-label', bookAriaLabel(movie, opts.shelfLabel));
      el.title = title + (movie.year ? ' (' + movie.year + ')' : '');
    }

    /* Contact shadow lives outside the 3D body so it reads as a soft smudge. */
    el.appendChild(makeSpan('book__shadow'));

    var body = makeSpan('book__body');
    body.setAttribute('aria-hidden', 'true');

    /* ---- Spine (faces the room on the shelf) ---- */
    var spine = makeSpan('book__spine');
    if (movie.watched) spine.appendChild(makeSpan('spine__ribbon'));
    if (movie.favourite) spine.appendChild(makeSpan('spine__heart', '\u2665'));
    spine.appendChild(makeSpan('spine__title', title));
    if (movie.watched) {
      spine.appendChild(makeSpan('spine__rating', '\u2605 ' + (movie.rating ? movie.rating : '\u2013')));
    }
    body.appendChild(spine);

    /* ---- Page edges and the first page behind the front cover ---- */
    body.appendChild(makeSpan('book__edge book__edge--top'));
    body.appendChild(makeSpan('book__edge book__edge--bottom'));
    body.appendChild(makeSpan('book__edge book__edge--fore'));

    /* The first page carries the movie on a DVD, poster on the label. */
    var firstPage = makeSpan('book__page-first');
    firstPage.appendChild(createDisc(movie));
    body.appendChild(firstPage);

    /* ---- Back cover: overview and genres ---- */
    var back = makeSpan('book__back');
    back.appendChild(makeSpan('book__back-kicker', 'My Movie Shelf \u00b7 back cover'));
    back.appendChild(makeSpan('book__back-title', title));
    back.appendChild(makeSpan('book__back-overview', overview));
    back.appendChild(makeSpan('book__back-genres', genres));
    body.appendChild(back);

    /* ---- Hinged front cover: poster or paper cover, plus its inside ---- */
    var leaf = makeSpan('book__leaf');

    var front = makeSpan('book__cover-face book__cover-front');
    var paper = makeSpan('book__paper');
    paper.appendChild(makeSpan('book__paper-frame'));
    paper.appendChild(makeSpan('book__paper-kicker', 'My Movie Shelf'));
    paper.appendChild(makeSpan('book__paper-title', title));
    paper.appendChild(makeSpan('book__paper-rule'));
    paper.appendChild(makeSpan('book__paper-meta', year || genres));
    front.appendChild(paper);

    var posterUrl = posterUrlFor(movie);
    if (posterUrl) {
      var image = document.createElement('img');
      image.className = 'book__poster';
      image.alt = '';
      image.decoding = 'async';
      image.loading = isDetail ? 'eager' : 'lazy';
      image.addEventListener('error', function () {
        /* Broken/offline poster: the paper cover underneath stays visible. */
        if (image.parentNode) image.parentNode.removeChild(image);
      }, { once: true });
      image.src = posterUrl;
      front.appendChild(image);
    }
    leaf.appendChild(front);

    var inner = makeSpan('book__cover-face book__cover-inner');
    var plate = makeSpan('book__bookplate');
    plate.appendChild(makeSpan('book__bookplate-kicker', 'Ex Libris'));
    plate.appendChild(makeSpan('book__bookplate-title', title));
    plate.appendChild(makeSpan('book__bookplate-mark', 'My Movie Shelf'));
    inner.appendChild(plate);
    leaf.appendChild(inner);

    body.appendChild(leaf);
    el.appendChild(body);

    return el;
  }

  /** Mouse parallax: the shelf tilts up to 3 degrees toward the pointer. */
  function attachShelfParallax(scroller, board) {
    var frame = null;
    var pointer = null;
    var active = false;

    function enabled() {
      return HAS_3D && canHoverPointer() && !prefersReducedMotion();
    }

    function applyTilt() {
      frame = null;
      if (!pointer || !board.parentNode) return;

      var scrollRect = scroller.getBoundingClientRect();
      var boardRect = board.getBoundingClientRect();
      if (!scrollRect.width || !scrollRect.height) return;

      var px = (pointer.clientX - scrollRect.left) / scrollRect.width - 0.5;
      var py = (pointer.clientY - scrollRect.top) / scrollRect.height - 0.5;
      px = Math.max(-0.5, Math.min(0.5, px));
      py = Math.max(-0.5, Math.min(0.5, py));

      var originX = Math.max(0, Math.min(boardRect.width, pointer.clientX - boardRect.left));
      board.style.transformOrigin = originX.toFixed(1) + 'px 50%';
      board.style.setProperty('--shelf-ry', (px * 6).toFixed(2) + 'deg');
      board.style.setProperty('--shelf-rx', (-py * 3).toFixed(2) + 'deg');
    }

    function reset() {
      if (!active) return;
      active = false;
      pointer = null;
      if (frame !== null) {
        global.cancelAnimationFrame(frame);
        frame = null;
      }
      board.classList.remove('is-tilting');
      board.style.removeProperty('--shelf-ry');
      board.style.removeProperty('--shelf-rx');
      board.style.transformOrigin = '';
    }

    scroller.addEventListener('pointermove', function (event) {
      if (event.pointerType === 'touch' || !enabled()) return;
      pointer = { clientX: event.clientX, clientY: event.clientY };
      if (!active) {
        active = true;
        board.classList.add('is-tilting');
      }
      if (frame === null) frame = global.requestAnimationFrame(applyTilt);
    });

    scroller.addEventListener('pointerleave', reset);
    scroller.addEventListener('pointercancel', reset);
    scroller.addEventListener('scroll', reset, { passive: true });
  }

  /**
   * Builds one shelf section. Pass a title (and headingTag) for a complete
   * shelf, or null to drop the board into an existing heading block.
   */
  function createShelf(title, movies, options) {
    var config = options || {};
    var section = document.createElement('section');
    var list = Array.isArray(movies) ? movies : [];

    section.className = 'shelf-section';

    if (title) {
      var heading = document.createElement('div');
      heading.className = 'shelf-heading';

      var name = document.createElement(config.headingTag === 'h2' ? 'h2' : 'h3');
      name.className = 'shelf-title';
      name.textContent = title;

      var count = document.createElement('span');
      count.className = 'shelf-count';
      count.textContent = list.length + (list.length === 1 ? ' film' : ' films');

      heading.appendChild(name);
      heading.appendChild(count);
      section.appendChild(heading);
    }

    var shelfName = config.shelfLabel || title ||
      String(config.label || '').replace(/\s+shelf$/i, '') || 'the shelf';

    var scroller = document.createElement('div');
    scroller.className = 'shelf-scroll';
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'group');
    scroller.setAttribute('aria-label', (config.label || title || 'Movie shelf') + ': scroll horizontally to see every spine');

    var board = document.createElement('div');
    board.className = 'shelf-board';

    list.forEach(function (movie) {
      board.appendChild(createBook(movie, { shelfLabel: shelfName }));
    });

    scroller.appendChild(board);
    section.appendChild(scroller);
    attachShelfParallax(scroller, board);
    return section;
  }

  function createEmptyState(title, text, actionLabel, actionHref) {
    var wrap = document.createElement('div');
    wrap.className = 'empty-state';

    var heading = document.createElement('h3');
    heading.textContent = title;

    var copy = document.createElement('p');
    copy.textContent = text;

    wrap.appendChild(heading);
    wrap.appendChild(copy);

    if (actionLabel && actionHref) {
      var action = document.createElement('p');
      action.className = 'empty-state__action';

      var link = document.createElement('a');
      link.className = 'btn btn--primary';
      link.href = actionHref;
      link.textContent = actionLabel;

      action.appendChild(link);
      wrap.appendChild(action);
    }

    return wrap;
  }

  /* ------------------------------------------------------------------
     Detail card
     ------------------------------------------------------------------ */

  function ensureDetail() {
    if (detailOverlay) return;

    detailOverlay = document.createElement('div');
    detailOverlay.className = 'detail-overlay';
    detailOverlay.id = 'detail-overlay';
    detailOverlay.hidden = true;
    detailOverlay.innerHTML =
      '<div class="detail-card" role="dialog" aria-modal="true" aria-labelledby="detail-title">' +
        '<button class="detail-close" type="button" aria-label="Close details">' +
          '<span aria-hidden="true">\u00d7</span>' +
        '</button>' +
        '<div class="detail-book-stage">' +
          '<div class="detail-book-scene" id="detail-book-scene">' +
            '<div class="detail-rig" id="detail-rig"></div>' +
          '</div>' +
          '<div class="detail-book-controls" role="group" aria-label="Book controls">' +
            '<button class="btn btn--small" type="button" data-book-action="open" aria-expanded="false" aria-controls="detail-panel">Open</button>' +
            '<button class="btn btn--small" type="button" data-book-action="flip">Flip</button>' +
            '<button class="btn btn--small" type="button" data-book-action="reset">Reset</button>' +
          '</div>' +
          '<p class="detail-book-hint" id="detail-book-hint">Drag the book or use the arrow keys to turn it. Open the cover to read its card.</p>' +
        '</div>' +
        '<div class="detail-panel" id="detail-panel" aria-hidden="true" inert>' +
          '<div class="detail-scroll">' +
            '<div class="detail-poster-wrap">' +
              '<div class="detail-poster" id="detail-poster"></div>' +
              '<span class="detail-stamp" id="detail-stamp" aria-hidden="true">Watched</span>' +
            '</div>' +
            '<div class="detail-body">' +
              '<p class="eyebrow" id="detail-ref">From your shelf</p>' +
              '<div class="detail-title-row">' +
                '<h2 class="detail-title" id="detail-title" tabindex="-1"></h2>' +
                '<span class="detail-heart" id="detail-heart" aria-label="Favourite" hidden>\u2665</span>' +
              '</div>' +
              '<p class="detail-meta">' +
                '<span id="detail-year"></span>' +
                '<span class="detail-genres" id="detail-genres"></span>' +
              '</p>' +
              '<p class="detail-overview" id="detail-overview"></p>' +
              '<div class="detail-actions" role="group" aria-label="Shelf actions">' +
                '<button class="btn btn--small" type="button" data-detail-action="wishlist" aria-pressed="false">Add to wishlist</button>' +
                '<button class="btn btn--small" type="button" data-detail-action="watched" aria-pressed="false">Mark watched</button>' +
                '<button class="btn btn--small" type="button" data-detail-action="favourite" aria-pressed="false">Favourite</button>' +
              '</div>' +
              '<div class="detail-rating">' +
                '<div class="detail-rating__head">' +
                  '<span class="label">Your rating</span>' +
                  '<span class="detail-rating__text" id="detail-rating-text">No rating</span>' +
                '</div>' +
                '<div class="stars" role="group" aria-label="Rate this movie">' +
                  '<button class="star" type="button" data-rating="1" aria-label="Rate 1 star">\u2605</button>' +
                  '<button class="star" type="button" data-rating="2" aria-label="Rate 2 stars">\u2605</button>' +
                  '<button class="star" type="button" data-rating="3" aria-label="Rate 3 stars">\u2605</button>' +
                  '<button class="star" type="button" data-rating="4" aria-label="Rate 4 stars">\u2605</button>' +
                  '<button class="star" type="button" data-rating="5" aria-label="Rate 5 stars">\u2605</button>' +
                '</div>' +
              '</div>' +
              '<div class="detail-note">' +
                '<label class="label" for="detail-note">Your note</label>' +
                '<textarea class="input detail-note__input" id="detail-note" rows="3" maxlength="5000" placeholder="A line about this film\u2026"></textarea>' +
                '<p class="help detail-note__status" id="detail-note-status" aria-live="polite">Notes save automatically.</p>' +
              '</div>' +
              '<div class="detail-footer">' +
                '<a class="btn btn--ghost" id="detail-full" href="movie.html">Full details</a>' +
                '<button class="btn btn--danger" type="button" id="detail-remove">Remove from shelf</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(detailOverlay);

    detailEls.card = detailOverlay.querySelector('.detail-card');
    detailEls.scene = detailOverlay.querySelector('#detail-book-scene');
    detailEls.rig = detailOverlay.querySelector('#detail-rig');
    detailEls.controls = detailOverlay.querySelectorAll('[data-book-action]');
    detailEls.openBook = detailOverlay.querySelector('[data-book-action="open"]');
    detailEls.hint = detailOverlay.querySelector('#detail-book-hint');
    detailEls.panel = detailOverlay.querySelector('#detail-panel');
    detailEls.scroll = detailOverlay.querySelector('.detail-scroll');
    detailEls.close = detailOverlay.querySelector('.detail-close');
    detailEls.poster = detailOverlay.querySelector('#detail-poster');
    detailEls.stamp = detailOverlay.querySelector('#detail-stamp');
    detailEls.title = detailOverlay.querySelector('#detail-title');
    detailEls.heart = detailOverlay.querySelector('#detail-heart');
    detailEls.year = detailOverlay.querySelector('#detail-year');
    detailEls.genres = detailOverlay.querySelector('#detail-genres');
    detailEls.overview = detailOverlay.querySelector('#detail-overview');
    detailEls.actions = detailOverlay.querySelectorAll('[data-detail-action]');
    detailEls.stars = detailOverlay.querySelectorAll('.star');
    detailEls.ratingText = detailOverlay.querySelector('#detail-rating-text');
    detailEls.note = detailOverlay.querySelector('#detail-note');
    detailEls.noteStatus = detailOverlay.querySelector('#detail-note-status');
    detailEls.full = detailOverlay.querySelector('#detail-full');
    detailEls.remove = detailOverlay.querySelector('#detail-remove');

    detailEls.close.addEventListener('click', closeDetail);

    detailOverlay.addEventListener('click', function (event) {
      if (event.target === detailOverlay || event.target === detailEls.card) closeDetail();
    });

    detailEls.scene.addEventListener('pointerdown', onBookPointerDown);
    detailEls.scene.addEventListener('pointermove', onBookPointerMove);
    detailEls.scene.addEventListener('pointerup', onBookPointerUp);
    detailEls.scene.addEventListener('pointercancel', onBookPointerUp);

    detailEls.controls.forEach(function (button) {
      button.addEventListener('click', onBookControl);
    });

    detailEls.actions.forEach(function (button) {
      button.addEventListener('click', onDetailAction);
    });

    detailEls.stars.forEach(function (button) {
      button.addEventListener('click', onStarClick);
    });

    detailEls.note.addEventListener('input', queueNoteSave);
    detailEls.remove.addEventListener('click', onRemoveClick);

    document.addEventListener('keydown', onDetailKeydown);
  }

  function setDetailPoster(movie) {
    detailEls.poster.textContent = '';

    var url = global.MovieAPI && global.MovieAPI.posterUrl
      ? global.MovieAPI.posterUrl(movie.poster_path)
      : '';

    if (url) {
      var image = document.createElement('img');
      image.alt = 'Poster for ' + (movie.title || 'this movie');
      image.decoding = 'async';
      image.addEventListener('error', function () {
        /* Ignore a late error from a poster replaced by a newer movie. */
        if (image.parentNode !== detailEls.poster) return;
        image.parentNode.removeChild(image);
        detailEls.poster.appendChild(createDetailFallback(movie));
      }, { once: true });
      image.src = url;
      detailEls.poster.appendChild(image);
      return;
    }

    detailEls.poster.appendChild(createDetailFallback(movie));
  }

  function createDetailFallback(movie) {
    var fallback = document.createElement('div');
    fallback.className = 'detail-poster__fallback';
    fallback.setAttribute('aria-hidden', 'true');

    var initial = document.createElement('span');
    initial.className = 'detail-poster__initial';
    initial.textContent = String(movie.title || '?').trim().charAt(0).toUpperCase() || '?';

    var label = document.createElement('span');
    label.className = 'detail-poster__label';
    label.textContent = 'No poster';

    fallback.appendChild(initial);
    fallback.appendChild(label);
    return fallback;
  }

  function updateDetailActions(movie) {
    var actions = {
      wishlist: !!movie.wishlist,
      watched: !!movie.watched,
      favourite: !!movie.favourite
    };

    detailEls.actions.forEach(function (button) {
      var action = button.dataset.detailAction;
      var active = actions[action];
      button.textContent = active ? DETAIL_LABELS[action].on : DETAIL_LABELS[action].off;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.classList.toggle('is-on', active);
    });

    detailEls.stamp.hidden = !movie.watched;
    detailEls.heart.hidden = !movie.favourite;
  }

  function updateDetailStars(rating) {
    var value = Number(rating) || 0;

    detailEls.stars.forEach(function (button) {
      var starValue = Number(button.dataset.rating);
      button.classList.toggle('is-on', starValue <= value);
      button.setAttribute('aria-pressed', starValue === value ? 'true' : 'false');
    });

    detailEls.ratingText.textContent = value ? value + ' of 5' : 'No rating';
  }

  /* ---- 3D detail book: state, layout, drag and keyboard controls ---- */

  function setPanelReading(open) {
    if (!detailEls.card || !detailEls.panel) return;

    detailEls.card.classList.toggle('is-reading', !!open);

    if (open) {
      detailEls.panel.removeAttribute('inert');
      detailEls.panel.setAttribute('aria-hidden', 'false');
    } else {
      detailEls.panel.setAttribute('inert', '');
      detailEls.panel.setAttribute('aria-hidden', 'true');
    }

    if (detailEls.openBook) {
      detailEls.openBook.setAttribute('aria-expanded', open ? 'true' : 'false');
      detailEls.openBook.textContent = open ? 'Shut cover' : 'Open';
      detailEls.openBook.classList.toggle('is-on', !!open);
    }
  }

  function applyBookTransform() {
    if (!detailEls.rig) return;

    detailEls.rig.style.setProperty('--book-turn', bookState.turn.toFixed(2) + 'deg');
    detailEls.rig.style.setProperty('--book-tilt-x', bookState.tiltX.toFixed(2) + 'deg');
    detailEls.rig.style.setProperty('--cover-open', (bookState.coverOpen ? COVER_OPEN_ANGLE : 0) + 'deg');

    if (detailEls.hint) {
      var turned = ((bookState.turn % 360) + 360) % 360;
      var side = 'Front cover';
      if (turned > 45 && turned <= 135) side = 'Spine';
      else if (turned > 135 && turned <= 225) side = 'Back cover';
      else if (turned > 225) side = 'Turning';
      detailEls.hint.textContent = side +
        ' \u00b7 drag or use the arrow keys to turn the book' +
        (bookState.coverOpen ? ' \u00b7 cover open' : '.');
    }
  }

  function resetBookState() {
    bookState.turn = 0;
    bookState.tiltX = 0;
    bookState.coverOpen = false;
    bookState.dragging = false;
    bookState.pointerId = null;

    if (detailEls.scene) detailEls.scene.classList.remove('is-dragging');
    if (detailEls.rig) {
      detailEls.rig.classList.remove('is-dragging', 'is-stepping', 'is-animating');
      detailEls.rig.style.removeProperty('--rig-x');
      detailEls.rig.style.removeProperty('--rig-y');
      detailEls.rig.style.removeProperty('--rig-scale');
    }
    if (rigTimer) {
      clearTimeout(rigTimer);
      rigTimer = null;
    }

    setPanelReading(false);
    applyBookTransform();
  }

  function detailBookScale() {
    var width = global.innerWidth ||
      (document.documentElement && document.documentElement.clientWidth) || 1024;
    if (width <= 520) return 1.42;
    if (width <= 980) return 1.65;
    return 1.85;
  }

  function buildDetailBook(movie) {
    if (!detailEls.rig) return;

    detailEls.rig.textContent = '';
    var book = createBook(movie, { detail: true, scale: detailBookScale() });
    ['--book-w', '--book-h', '--book-d', '--bk'].forEach(function (name) {
      detailEls.rig.style.setProperty(name, book.style.getPropertyValue(name));
    });
    detailEls.rig.appendChild(book);
  }

  /** Where the enlarged book rests when fully out on the detail stage. */
  function bookTargetCenter() {
    var cardRect = detailEls.card.getBoundingClientRect();
    var sceneRect = detailEls.scene.getBoundingClientRect();
    return {
      x: cardRect.left + cardRect.width / 2,
      y: sceneRect.top + sceneRect.height / 2
    };
  }

  /**
   * The inverse transform that places the detail book back in its shelf slot
   * (spine out, shelf size), or a gentle grow-in when there is no slot.
   */
  function computeSlideStart(trigger) {
    var target = bookTargetCenter();
    var targetHeight = detailEls.rig.offsetHeight || 1;
    var start = { x: 0, y: 26, scale: 0.55 };

    if (trigger && typeof trigger.getBoundingClientRect === 'function') {
      var rect = trigger.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        start.x = rect.left + rect.width / 2 - target.x;
        start.y = rect.top + rect.height / 2 - target.y;
        start.scale = Math.max(0.2, Math.min(1, rect.height / targetHeight));
      }
    }
    return start;
  }

  function pulseRigAnimation(stepping) {
    if (!detailEls.rig) return;

    detailEls.rig.classList.add('is-animating');
    detailEls.rig.classList.toggle('is-stepping', !!stepping);
    if (rigTimer) clearTimeout(rigTimer);
    rigTimer = global.setTimeout(function () {
      rigTimer = null;
      if (bookState.dragging || !detailEls.rig) return;
      detailEls.rig.classList.remove('is-animating', 'is-stepping');
    }, stepping ? 230 : 540);
  }

  function rotateBookBy(deltaTurn, deltaTilt) {
    if (!HAS_3D) return;

    bookState.turn += deltaTurn;
    bookState.tiltX = Math.max(-32, Math.min(32, bookState.tiltX + deltaTilt));
    pulseRigAnimation(true);
    applyBookTransform();
  }

  function detailFocusable() {
    var nodes = detailOverlay.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    var focusable = [];

    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node.closest && node.closest('[inert]')) continue;
      if (node.getClientRects().length === 0) continue;
      if (global.getComputedStyle && global.getComputedStyle(node).visibility === 'hidden') continue;
      focusable.push(node);
    }
    return focusable;
  }

  function trapDetailFocus(event) {
    if (!detailEls.card) return;

    var focusable = detailFocusable();
    if (!focusable.length) return;

    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = document.activeElement;
    var inside = focusable.indexOf(active) !== -1;

    /* Focus can sit on the panel heading (tabindex -1); let Tab move on
       naturally from there instead of forcing it back to the controls. */
    if (!inside) return;

    if (event.shiftKey) {
      if (active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onDetailKeydown(event) {
    if (!detailOverlay || detailOverlay.hidden || !detailIsOpen) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeDetail();
      return;
    }

    if (event.key === 'Tab') {
      trapDetailFocus(event);
      return;
    }

    if (!HAS_3D || event.altKey || event.ctrlKey || event.metaKey) return;

    var target = event.target;
    var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (target && target.isContentEditable) return;
    if (detailEls.panel && detailEls.panel.contains(target) &&
        detailEls.card.classList.contains('is-reading')) return;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      rotateBookBy(-15, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      rotateBookBy(15, 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      rotateBookBy(0, -8);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      rotateBookBy(0, 8);
    }
  }

  function onBookPointerDown(event) {
    if (!HAS_3D || bookState.dragging) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    bookState.dragging = true;
    bookState.pointerId = event.pointerId;
    bookState.startX = event.clientX;
    bookState.startY = event.clientY;
    bookState.startTurn = bookState.turn;
    bookState.startTiltX = bookState.tiltX;

    detailEls.scene.classList.add('is-dragging');
    detailEls.rig.classList.remove('is-stepping');
    detailEls.rig.classList.add('is-dragging', 'is-animating');
    if (rigTimer) {
      clearTimeout(rigTimer);
      rigTimer = null;
    }

    try {
      if (detailEls.scene.setPointerCapture) {
        detailEls.scene.setPointerCapture(event.pointerId);
      }
    } catch (err) {
      /* Pointer capture is optional; moves still arrive while over the book. */
    }
    event.preventDefault();
  }

  function onBookPointerMove(event) {
    if (!bookState.dragging || event.pointerId !== bookState.pointerId) return;

    var dx = event.clientX - bookState.startX;
    var dy = event.clientY - bookState.startY;
    bookState.turn = bookState.startTurn + dx * 0.55;
    bookState.tiltX = Math.max(-32, Math.min(32, bookState.startTiltX - dy * 0.28));
    applyBookTransform();
    event.preventDefault();
  }

  function onBookPointerUp(event) {
    if (!bookState.dragging) return;
    if (event && typeof event.pointerId === 'number' &&
        bookState.pointerId !== null && event.pointerId !== bookState.pointerId) return;

    var pointerId = bookState.pointerId;
    bookState.dragging = false;
    bookState.pointerId = null;

    detailEls.scene.classList.remove('is-dragging');
    detailEls.rig.classList.remove('is-dragging', 'is-animating');
    try {
      if (pointerId !== null && detailEls.scene.releasePointerCapture) {
        detailEls.scene.releasePointerCapture(pointerId);
      }
    } catch (err) {
      /* The browser may have released the capture itself. */
    }
    applyBookTransform();
  }

  function onBookControl(event) {
    if (!HAS_3D) return;

    var action = event.currentTarget.dataset.bookAction;

    if (action === 'open') {
      if (bookState.coverOpen) {
        bookState.coverOpen = false;
        bookState.tiltX = 0;
        setPanelReading(false);
        applyBookTransform();
        return;
      }

      /* Always swing the cover from the front view, tipped slightly so the
         open spread reads as a 3D book. */
      bookState.coverOpen = true;
      bookState.turn = 0;
      bookState.tiltX = 6;
      setPanelReading(true);
      pulseRigAnimation(false);
      applyBookTransform();

      global.requestAnimationFrame(function () {
        if (detailEls.title && typeof detailEls.title.focus === 'function') {
          detailEls.title.focus();
        }
      });
      return;
    }

    if (action === 'flip') {
      var turned = ((bookState.turn % 360) + 360) % 360;
      var toBack = Math.abs(turned - 0) <= Math.abs(turned - 180) ||
        Math.abs(turned - 360) <= Math.abs(turned - 180);

      if (bookState.coverOpen) {
        bookState.coverOpen = false;
        setPanelReading(false);
      }
      bookState.turn = toBack ? 180 : 0;
      bookState.tiltX = 0;
      pulseRigAnimation(false);
      applyBookTransform();
      return;
    }

    if (action === 'reset') {
      bookState.coverOpen = false;
      bookState.dragging = false;
      bookState.pointerId = null;
      detailEls.scene.classList.remove('is-dragging');
      detailEls.rig.classList.remove('is-dragging');
      setPanelReading(false);
      bookState.turn = 0;
      bookState.tiltX = 0;
      pulseRigAnimation(false);
      applyBookTransform();
    }
  }

  /* ---- Detail card ---- */

  function populateDetail(movie) {
    detailEls.title.textContent = movie.title || 'Untitled';
    detailEls.year.textContent = movie.year ? String(movie.year) : 'Year unknown';
    detailEls.genres.textContent = movie.genres && movie.genres.length
      ? movie.genres.join(' \u00b7 ')
      : 'Other';
    detailEls.overview.textContent = movie.overview || 'No overview on file.';
    detailEls.note.value = movie.note || '';
    detailEls.noteStatus.textContent = 'Notes save automatically.';
    detailEls.noteStatus.classList.remove('is-error');
    detailEls.full.href = 'movie.html?id=' + encodeURIComponent(movie.id);

    setDetailPoster(movie);
    updateDetailActions(movie);
    updateDetailStars(movie.rating);
    resetRemoveButton();
    buildDetailBook(movie);
  }

  function openDetail(id, trigger) {
    if (!storage) return;

    var movie = storage.getById(id);
    if (!movie) {
      toast('That movie is no longer on your shelf.', 'error');
      return;
    }

    ensureDetail();

    if (detailCloseTimer) {
      clearTimeout(detailCloseTimer);
      detailCloseTimer = null;
    }
    if (detailReturnTimer) {
      clearTimeout(detailReturnTimer);
      detailReturnTimer = null;
    }
    if (rigTimer) {
      clearTimeout(rigTimer);
      rigTimer = null;
    }

    if (detailTrigger && detailTrigger !== trigger) {
      detailTrigger.classList.remove('is-pulled');
    }

    var source = trigger && trigger.classList && trigger.classList.contains('book') &&
      !trigger.classList.contains('book--detail')
      ? trigger
      : null;

    if (!source) {
      var candidates = document.querySelectorAll('.shelf-board [data-open-movie]');
      for (var c = 0; c < candidates.length; c += 1) {
        if (candidates[c].dataset.openMovie === String(movie.id)) {
          var rect = candidates[c].getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            source = candidates[c];
            break;
          }
        }
      }
    }

    detailLastFocus = trigger && typeof trigger.focus === 'function'
      ? trigger
      : document.activeElement;
    detailTrigger = source;
    if (detailTrigger) detailTrigger.classList.add('is-pulled');

    detailMovieId = movie.id;
    detailIsOpen = true;
    populateDetail(movie);

    var reduceMotion = prefersReducedMotion();
    var animate = HAS_3D && !reduceMotion;

    resetBookState();
    detailOverlay.hidden = false;
    document.body.classList.add('detail-open');
    if (detailEls.scroll) detailEls.scroll.scrollTop = 0;

    if (!HAS_3D) {
      setPanelReading(true);
    }

    if (animate) {
      var start = computeSlideStart(detailTrigger);
      /* Place the book in its slot with no transition, then fly it out. */
      detailEls.rig.classList.add('is-dragging');
      detailEls.rig.style.setProperty('--rig-x', start.x.toFixed(1) + 'px');
      detailEls.rig.style.setProperty('--rig-y', start.y.toFixed(1) + 'px');
      detailEls.rig.style.setProperty('--rig-scale', start.scale.toFixed(4));
      bookState.turn = 90;
      bookState.tiltX = 0;
      applyBookTransform();
      void detailEls.rig.offsetWidth;
      detailEls.rig.classList.remove('is-dragging');
      detailEls.rig.classList.add('is-animating');
    }

    global.requestAnimationFrame(function () {
      if (!detailIsOpen) return;

      detailOverlay.classList.add('is-open');

      if (animate) {
        detailEls.rig.style.setProperty('--rig-x', '0px');
        detailEls.rig.style.setProperty('--rig-y', '0px');
        detailEls.rig.style.setProperty('--rig-scale', '1');
        bookState.turn = 0;
        bookState.tiltX = 0;
        applyBookTransform();
        rigTimer = global.setTimeout(function () {
          rigTimer = null;
          if (!bookState.dragging && detailEls.rig) {
            detailEls.rig.classList.remove('is-animating');
          }
        }, 540);
      }

      detailEls.close.focus();
    });
  }

  function flushNoteSave() {
    if (!detailNoteTimer) return;
    clearTimeout(detailNoteTimer);
    detailNoteTimer = null;
    commitNote(detailMovieId, detailEls.note.value);
  }

  function closeDetail() {
    if (!detailOverlay || detailOverlay.hidden || !detailIsOpen) return;

    flushNoteSave();

    var restore = detailLastFocus;
    var restoreShelf = restore && restore.closest ? restore.closest('.shelf-section') : null;
    var restoreId = detailMovieId;
    var reduceMotion = prefersReducedMotion();
    var coverWasOpen = bookState.coverOpen;

    detailLastFocus = null;
    detailMovieId = null;
    detailIsOpen = false;

    bookState.dragging = false;
    bookState.pointerId = null;
    if (detailEls.scene) detailEls.scene.classList.remove('is-dragging');
    if (detailEls.rig) detailEls.rig.classList.remove('is-dragging', 'is-stepping');
    if (rigTimer) {
      clearTimeout(rigTimer);
      rigTimer = null;
    }

    /* First the cover folds shut over the page, then the book turns
       spine-first and slides back into its slot as the overlay fades. */
    bookState.coverOpen = false;
    setPanelReading(false);
    applyBookTransform();

    function returnToSlot() {
      if (detailIsOpen || detailOverlay.hidden) return;

      var activeTrigger = detailTrigger;
      var canReturn = HAS_3D && !reduceMotion && activeTrigger &&
        document.contains(activeTrigger) &&
        activeTrigger.getBoundingClientRect().width > 0;

      if (canReturn) {
        var start = computeSlideStart(activeTrigger);
        detailEls.rig.classList.add('is-animating');
        bookState.turn = 90;
        bookState.tiltX = 0;
        applyBookTransform();
        detailEls.rig.style.setProperty('--rig-x', start.x.toFixed(1) + 'px');
        detailEls.rig.style.setProperty('--rig-y', start.y.toFixed(1) + 'px');
        detailEls.rig.style.setProperty('--rig-scale', start.scale.toFixed(4));
      }

      detailOverlay.classList.remove('is-open');
      document.body.classList.remove('detail-open');
      resetRemoveButton();

      var delay = reduceMotion ? 240 : (canReturn ? 480 : 320);

      if (detailCloseTimer) clearTimeout(detailCloseTimer);
      detailCloseTimer = setTimeout(function () {
        detailCloseTimer = null;
        if (detailIsOpen) return;

        detailOverlay.classList.remove('is-open');
        detailOverlay.hidden = true;

        if (detailEls.rig) {
          detailEls.rig.classList.remove('is-animating', 'is-dragging', 'is-stepping');
          detailEls.rig.style.removeProperty('--rig-x');
          detailEls.rig.style.removeProperty('--rig-y');
          detailEls.rig.style.removeProperty('--rig-scale');
        }
        if (activeTrigger && activeTrigger.isConnected) {
          activeTrigger.classList.remove('is-pulled');
        }

        var target = restore && typeof restore.focus === 'function' && document.contains(restore)
          ? restore
          : null;

        if (!target && restoreId !== null) {
          var triggers = document.querySelectorAll('[data-open-movie]');
          for (var i = 0; i < triggers.length; i += 1) {
            if (triggers[i].dataset.openMovie === String(restoreId)) {
              target = triggers[i];
              break;
            }
          }
        }

        /* The trigger can disappear when a card action changes the current list. */
        if (!target && restoreShelf && document.contains(restoreShelf)) {
          target = restoreShelf.querySelector('[data-open-movie]');
        }

        if (target) target.focus();
      }, delay);
    }

    if (coverWasOpen && HAS_3D && !reduceMotion) {
      if (detailReturnTimer) clearTimeout(detailReturnTimer);
      detailReturnTimer = setTimeout(function () {
        detailReturnTimer = null;
        returnToSlot();
      }, 340);
    } else {
      returnToSlot();
    }
  }

  function onDetailAction(event) {
    var button = event.currentTarget;
    var action = button.dataset.detailAction;
    var movie = detailMovieId === null ? null : storage.getById(detailMovieId);
    if (!movie || !DETAIL_LABELS[action]) return;

    var before = movie;
    var saved = null;

    try {
      if (action === 'wishlist') saved = storage.toggleWishlist(movie.id);
      else if (action === 'watched') saved = storage.toggleWatched(movie.id);
      else saved = storage.toggleFavourite(movie.id);
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that change. This browser may be blocking localStorage.', 'error');
      return;
    }

    updateDetailActions(saved);

    if (action === 'watched' && saved.watched) {
      detailEls.stamp.classList.remove('is-pressing');
      void detailEls.stamp.offsetWidth;
      detailEls.stamp.classList.add('is-pressing');
    }

    notifyChange();
    toast(detailActionMessage(movie, action, saved, before), saved[action] ? 'success' : '');
  }

  function detailActionMessage(movie, action, saved, before) {
    var title = '"' + (movie.title || 'This movie') + '"';

    if (action === 'wishlist') {
      if (saved.wishlist) {
        return before.watched
          ? title + ' moved from Watched to your wishlist.'
          : title + ' added to your wishlist.';
      }
      return title + ' removed from your wishlist.';
    }

    if (action === 'watched') {
      if (saved.watched) {
        return before.wishlist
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
    if (detailMovieId === null) return;

    var movie = storage.getById(detailMovieId);
    if (!movie) return;

    var value = Number(event.currentTarget.dataset.rating);
    var next = movie.rating === value ? 0 : value;
    var saved;

    try {
      saved = storage.setRating(movie.id, next);
    } catch (err) {
      saved = null;
    }

    if (!saved) {
      toast('Could not save that rating.', 'error');
      return;
    }

    updateDetailStars(saved.rating);
    notifyChange();
  }

  function queueNoteSave() {
    if (detailMovieId === null) return;

    detailEls.noteStatus.textContent = 'Saving\u2026';
    detailEls.noteStatus.classList.remove('is-error');

    if (detailNoteTimer) clearTimeout(detailNoteTimer);
    detailNoteTimer = setTimeout(function () {
      detailNoteTimer = null;
      commitNote(detailMovieId, detailEls.note.value);
    }, 450);
  }

  function commitNote(id, value) {
    if (id === null) return;

    var saved;
    try {
      saved = storage.setNote(id, value);
    } catch (err) {
      saved = null;
    }

    if (detailMovieId !== id) return;

    if (!saved) {
      detailEls.noteStatus.textContent = 'Could not save this note. The browser may be blocking localStorage.';
      detailEls.noteStatus.classList.add('is-error');
      return;
    }

    detailEls.noteStatus.textContent = 'Saved.';
    detailEls.noteStatus.classList.remove('is-error');
  }

  function resetRemoveButton() {
    if (!detailEls.remove) return;

    detailConfirmingRemove = false;
    detailEls.remove.textContent = 'Remove from shelf';
    detailEls.remove.classList.remove('is-confirming');

    if (detailConfirmTimer) {
      clearTimeout(detailConfirmTimer);
      detailConfirmTimer = null;
    }
  }

  function onRemoveClick() {
    if (detailMovieId === null) return;

    if (!detailConfirmingRemove) {
      detailConfirmingRemove = true;
      detailEls.remove.textContent = 'Confirm remove';
      detailEls.remove.classList.add('is-confirming');

      detailConfirmTimer = setTimeout(resetRemoveButton, 4000);
      return;
    }

    var movie = storage.getById(detailMovieId);
    var title = movie ? (movie.title || 'This movie') : 'This movie';
    var removed;

    try {
      removed = storage.remove(detailMovieId);
    } catch (err) {
      removed = false;
    }

    if (!removed) {
      toast('Could not remove that movie.', 'error');
      resetRemoveButton();
      return;
    }

    closeDetail();
    notifyChange();
    toast('"' + title + '" removed from your shelf.');
  }

  /* ------------------------------------------------------------------
     Shared change notification
     ------------------------------------------------------------------ */

  function dispatchChange() {
    if (typeof global.CustomEvent !== 'function') return;
    global.dispatchEvent(new global.CustomEvent('mms:collectionchange'));
  }

  function notifyChange() {
    refreshCounts();
    dispatchChange();
  }

  function initShelfClicks() {
    document.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest
        ? event.target.closest('[data-open-movie]')
        : null;

      if (!trigger) return;
      event.preventDefault();
      openDetail(trigger.dataset.openMovie, trigger);
    });
  }

  /* ------------------------------------------------------------------
     Cross-tab refreshes
     ------------------------------------------------------------------ */

  function initStorageSync() {
    if (!storage) return;

    global.addEventListener('storage', function (event) {
      if (!event.key || event.key === storage.KEYS.movies) {
        refreshCounts();
        if (detailMovieId !== null && !storage.getById(detailMovieId)) closeDetail();
        dispatchChange();
      }
      if (!event.key || event.key === storage.KEYS.apiKey) {
        updateKeyBanner();
      }
    });

    global.addEventListener('pageshow', function (event) {
      if (!event.persisted) return;
      refreshCounts();
      updateKeyBanner();
      dispatchChange();
    });
  }

  /* ------------------------------------------------------------------
     Expose + start
     ------------------------------------------------------------------ */

  global.MovieUI = {
    refreshCounts: refreshCounts,
    updateKeyBanner: updateKeyBanner,
    toast: toast,
    createShelf: createShelf,
    createEmptyState: createEmptyState,
    openDetail: openDetail,
    closeDetail: closeDetail
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
