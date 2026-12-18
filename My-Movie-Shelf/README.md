# My Movie Shelf

A vintage-library movie tracker built with plain HTML, CSS, and classic
JavaScript. Search TMDB, save films to a wishlist, mark them watched, keep
favourites, rate them out of five, and browse the whole collection as book
spines on wooden shelves.

No accounts, no build step, no tracking. The API key and movie collection are
stored in your browser only.

## Pages

- **Home** (`index.html`) — collection totals, average rating, a random
  wishlist pick, the newest arrivals, and one shelf per genre.
- **Catalog** (`search.html`) — search TMDB or browse popular movies, then add
  them to a list.
- **Wishlist** (`wishlist.html`) — films you want to watch, with a genre
  filter, sorting, and genre shelves.
- **Watched** (`watched.html`) — films you have seen, with ribbons on the
  spines and an oxblood WATCHED stamp in the detail card.
- **Favourites** (`favourites.html`) — the films you love, marked with hearts.
- **Movie details** (`movie.html?id=<tmdb id>`) — a full catalogue card for one
  film with cast, trailer, streaming providers, recommendations, and the same
  shelf actions. Open it with **Full details** from any detail card.
- **Settings** (`settings.html`) — save or test the TMDB key, export/import a
  JSON backup, and clear the shelf.

Click a spine (or focus it and press Enter) to open its detail card. From
there you can change list membership, click the stars to rate the film, write
a note that saves automatically, or remove the film from the shelf. Close the
card with the close button, Escape, or a click outside it. **Full details**
opens that film's full catalogue card on its own page.

## Get a TMDB key

The shelf pages work offline with whatever you have saved. Searching and
browsing popular movies need a free TMDB API key:

1. Create an account at <https://www.themoviedb.org/signup>.
2. Request an API key (v3 auth) at <https://www.themoviedb.org/settings/api>.
3. Open **Settings** in the app, paste the key into the password field, and
   press **Save key**.
4. Press **Test key** to confirm it works.

The key is kept in this browser's localStorage. Never commit a key to source
control; there is no default key in the code.

## Run locally

Open `index.html` directly in a modern browser, or serve the folder with any
static server:

```sh
python -m http.server 8000
```

Then visit <http://localhost:8000>. The app also works from `file://`, so no
server is required.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository (for example `my-movie-shelf`).
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.
5. Wait for the deployment, then open
   `https://<your-username>.github.io/<repository>/`.

All links and asset paths are relative, so the site works from a repository
subpath without changes.

## Your data stays in your browser

The TMDB key and movie collection live only in the localStorage of the browser
and device where you entered them. They do **not** sync between browsers,
devices, or profiles, and nothing is sent to a server other than the TMDB API
requests needed for search and metadata.

To move a collection to another browser or device, use **Settings → Export
backup** to download a JSON file, then choose that file under **Settings →
Import** on the other device and press **Import**. Import can merge with or
replace the current shelf.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.
Movie metadata and poster artwork come from
[The Movie Database (TMDB)](https://www.themoviedb.org/).

Fonts: [Playfair Display](https://fonts.google.com/specimen/Playfair+Display),
[Special Elite](https://fonts.google.com/specimen/Special+Elite), and
[EB Garamond](https://fonts.google.com/specimen/EB+Garamond) via Google Fonts.

## Browser support

Current Chrome, Edge, Firefox, and Safari. Works from 360 px wide, respects
`prefers-reduced-motion`, and keeps keyboard focus visible and trapped inside
the open detail card.
