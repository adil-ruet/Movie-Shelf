PROJECT: "My Movie Shelf", a multi-page personal movie tracker.
Users search the TMDB API, save movies to Wishlist / Watched / Favourites,
and see them by genre on a vintage bookshelf, like picking a movie off a shelf.

TECH RULES
- Plain HTML, CSS, vanilla JavaScript only. No frameworks, npm or build tools.
- Use classic <script> tags, NOT ES modules, so it works from file:// and on
  GitHub Pages. Use relative links.
- Files: index.html, search.html, wishlist.html, watched.html,
  favourites.html, settings.html, css/style.css, js/storage.js, js/api.js,
  js/ui.js, js/home.js, js/search.js, js/lists.js, js/settings.js,
  README.md, .gitignore
- Fonts via one Google Fonts <link>. Everything else (paper grain, wood,
  icons) in CSS or inline SVG. No image files.
- Allowed network calls: TMDB API, https://image.tmdb.org/t/p/w342, Google Fonts.
- No alert(), confirm() or prompt(). Use in-page messages and toasts.
- Escape all API text before inserting into HTML.

API KEY
- Never hard-code a key. settings.html has a password input, "Save key",
  "Test key" (calls /configuration) and "Remove key". Store in localStorage
  inside try/catch.
- js/api.js has a commented line: const DEFAULT_API_KEY = ""; (leave empty).
- If no key is saved, every page shows a banner linking to settings.html.
- Errors to handle clearly: invalid key (401), offline, no results.

DATA MODEL (one collection in localStorage, safe defaults if corrupted)
Movie: id, title, year, poster_path, genres[], overview, wishlist (bool),
watched (bool), favourite (bool), rating 0-5, note, addedAt, watchedAt.
- A movie is stored once and appears in every list it belongs to.
- Marking watched removes it from the wishlist.
- A movie with several genres shows on each genre shelf. No genre = "Other".
- Genre names from /genre/movie/list, cached.

THEME: VINTAGE OLD-LIBRARY SHELF
CSS variables (exact):
  --white-old-paper-1: #f6eee3;  --white-old-paper-2: #eee7d7;
  --white-old-paper-3: #e5decf;  --white-old-paper-4: #e5cbba;
  --white-old-paper-5: #d9bda5;  --ink: #3b2a20;  --oxblood: #8c3b2e;
Paper tones for backgrounds, boards, spines, cards, buttons. Ink for text,
oxblood sparingly (stamps, highlights).
Fonts: Playfair Display (headings, spine titles), Special Elite (labels, name
plates, buttons, stamps), EB Garamond (body, notes). Add fallbacks.
Style: aged paper with subtle CSS grain, soft shadows, slightly uneven edges,
brass-style name plates made from palette tones.

NAVIGATION (same on every page)
Tabs styled like library index tabs: Home, Catalog, Wishlist, Watched,
Favourites, Settings. Current tab highlighted, count badge on each list.
Collapses to a menu button on phones.

SHELF AND CARD BEHAVIOUR
- Each movie is a book spine on a CSS board: vertical title
  (writing-mode: vertical-rl), varied height/width, color from the palette
  chosen deterministically from the movie id. Ribbon if watched, small heart
  if favourite.
- Hover/focus: spine lifts. Click/Enter: spine slides out, rotates, and opens
  a detail card on a dim overlay (poster, title, year, genres, overview,
  Wishlist/Watched/Favourite buttons, 5 clickable stars, auto-saved note,
  Remove). Closing (button, Escape, outside click) animates it back.
- Marking watched presses a rotated oxblood "WATCHED" stamp with animation.
- Crowded shelves scroll horizontally. Changes update shelves and badges
  immediately.

QUALITY
Responsive to 360px. Semantic HTML, labelled inputs, alt text, visible
keyboard focus, focus trapped in the open card, Escape closes it,
prefers-reduced-motion respected. Animate with transform/opacity only,
200-450ms. Clean commented code, no console errors.

MOVIE DETAILS PAGE (movie.html, js/movie.js)
- Opened as movie.html?id=<tmdb id>. Uses the shared nav, key banner, toasts.
- One API call: /movie/{id}?append_to_response=credits,videos,recommendations,
  watch/providers. Fields shown: poster, title, tagline, year, runtime, genres,
  overview, TMDB score and vote count (labelled "TMDB score", never "IMDb"),
  director, top 8 cast with photos (https://image.tmdb.org/t/p/w185), trailer
  as a link to YouTube (open in new tab, no embed), streaming providers for
  the user's country if present, and an "IMDb page" link using imdb_id.
- Buttons: Wishlist, Watched, Favourite (same rules as elsewhere), rating
  stars and note.
- "More like this" shelf from the recommendations result, each with an add
  button.
- Handle: no key, 404, offline. Style it as an old library catalogue card.

SUGGESTIONS (js/suggest.js, used on index.html and movie.html)
- getSuggestions(collection): take movies that are favourite or rated >= 4
  (max 10), fetch /movie/{id}/recommendations for each, score each result by
  how many source movies recommended it plus a small weight for vote_average,
  remove movies already in the collection, return the top 12 with a reason
  ("Because you liked <title>").
- Fallback when fewer than 3 source movies: find the user's top 2 genres and
  use /discover/movie?with_genres=...&sort_by=vote_average.desc
  &vote_count.gte=500, again excluding saved movies.
- Cache results in sessionStorage for 30 minutes, inside try/catch.
- Home page shows a "Suggested for you" shelf with an "Add to wishlist"
  button on each.MOVIE DETAILS PAGE (movie.html, js/movie.js)
- Opened as movie.html?id=<tmdb id>. Uses the shared nav, key banner, toasts.
- One API call: /movie/{id}?append_to_response=credits,videos,recommendations,
  watch/providers. Fields shown: poster, title, tagline, year, runtime, genres,
  overview, TMDB score and vote count (labelled "TMDB score", never "IMDb"),
  director, top 8 cast with photos (https://image.tmdb.org/t/p/w185), trailer
  as a link to YouTube (open in new tab, no embed), streaming providers for
  the user's country if present, and an "IMDb page" link using imdb_id.
- Buttons: Wishlist, Watched, Favourite (same rules as elsewhere), rating
  stars and note.
- "More like this" shelf from the recommendations result, each with an add
  button.
- Handle: no key, 404, offline. Style it as an old library catalogue card.

SUGGESTIONS (js/suggest.js, used on index.html and movie.html)
- getSuggestions(collection): take movies that are favourite or rated >= 4
  (max 10), fetch /movie/{id}/recommendations for each, score each result by
  how many source movies recommended it plus a small weight for vote_average,
  remove movies already in the collection, return the top 12 with a reason
  ("Because you liked <title>").
- Fallback when fewer than 3 source movies: find the user's top 2 genres and
  use /discover/movie?with_genres=...&sort_by=vote_average.desc
  &vote_count.gte=500, again excluding saved movies.
- Cache results in sessionStorage for 30 minutes, inside try/catch.
- Home page shows a "Suggested for you" shelf with an "Add to wishlist"
  button on each.


3D SHELF (CSS 3D only, no libraries)
- Each movie is a 3D book built from CSS faces inside a preserve-3d
  container: spine (visible by default, vertical title), front cover (poster,
  or a paper cover with the title if there is no poster), back cover
  (overview and genres), top/bottom/page-edge faces. Dimensions vary per book
  but are deterministic from the movie id.
- The shelf has perspective (about 1200px) and the books sit on a board with
  a back panel, so the shelf looks like a real piece of furniture seen
  slightly from the front. Add faint gradients for shading and a soft
  shadow under each book.
- Hover or focus: the book tilts out slightly (rotateY and translateZ).
- Click or Enter: the book slides out of its slot toward the viewer, rotates
  to show the front cover, and floats centered over a dimmed overlay at a
  larger size.
- Once out: drag (mouse and touch, pointer events) to rotate the book freely
  on the Y axis, snapping back to the front on release if the user presses
  "Reset". A "Flip" button turns it to show the back cover. An "Open" button
  swings the front cover open (hinge on the left) to reveal the details panel
  (status buttons, stars, note, Full details link).
- Mouse parallax: the whole shelf rotates up to 3 degrees following the
  pointer. Disable on touch devices.
- Close (button, Escape, outside click) returns the book to its slot with the
  reverse animation.
- Performance: only render books on the visible shelves, use transform and
  opacity for animation, will-change only during animations.
- Accessibility: every book is a button with an aria-label ("Inception,
  2010, on shelf Science Fiction"); keyboard users get Enter to open, arrow
  keys to rotate, Escape to close. With prefers-reduced-motion, skip the
  slide and rotate animations and just fade the card in.
- Fallback: if the browser lacks 3D transform support, show the flat spine
  version.