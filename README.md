# Fieldnotes — NewsBlur swipe reader

A single-user iPhone Home Screen reader. No build step or third-party runtime dependencies. Node 22+.

## Local setup

```sh
npm start
# http://localhost:3000
npm test
```

Starts with three original sample articles, including long bodies for scroll testing. Connect account opens a NewsBlur login; disconnect returns to samples. Sample read actions affect only the in-memory queue. Reload or use “Read samples again” to reset.

## Install on your iPhone — no computer running afterward

The app is a Home Screen web app. Its files and original sample stories download to your iPhone once, then run locally even in Airplane Mode. Safari needs an HTTPS installation URL initially; opening HTML from Files is not a supported installation method.

### GitHub Pages setup (once)

The root URL opens `./public/`, which is the stable installation path. Both the custom app workflow and GitHub’s default branch publishing serve this same path.

This is a **project site**, separate from your existing account site. It uses `https://erinschief.github.io/newsblur-swipe-reader/` and never changes your other repository, site, or custom-domain configuration.

1. In this repository on GitHub, open **Settings → Pages → Build and deployment → Source → GitHub Actions**.
2. Open **Actions → Publish iPhone web app → Run workflow → main**. Future pushes to main deploy automatically.
3. Wait for a successful deployment, then open the Pages URL shown in the workflow on your iPhone in **Safari**.
4. Wait for **Ready for offline use**, then choose **Share → Add to Home Screen → Open as Web App → Add**.
5. Launch Fieldnotes from the Home Screen. Wait for **Saved on this device**, turn on Airplane Mode, fully close the app, then reopen it. Sample reading, scrolling, and marking samples read must still work.

GitHub supports one account site plus a project site per repository. This repository remains private, but its Pages website and shipped HTML/JS/assets are normally public. Pages for a private personal repository needs GitHub Pro (organizations need an eligible plan); if Settings says your plan is ineligible, do not make the repo public just to proceed. GitHub's limits include a 1 GB published site and a soft 100 GB/month bandwidth limit—this app is far smaller. See https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits and https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages .

The automation connection used to develop this app could push source but could not access Pages settings (GitHub returned 403). Enable Pages in GitHub's UI as above. Until its workflow succeeds, the URL is an intended address, not a verified live deployment.

### Offline behavior and updates

Only a fixed allowlist of the app's own public files is cached on your device. NewsBlur responses, credentials, cookies, real articles, and publisher images are never cached by this service worker. NewsBlur fetching, login, marking real stories read, and sending a share require network access. A failed request keeps the current story. Samples reset on reload. Native sharing depends on the selected iOS share target and connectivity.

When a new version downloads, **Update app** appears. Tap it when finished with the current story; updating reloads the app. Updates never force a reload during reading or sharing. Increment `VERSION` in `public/sw.js` whenever shipping changed app files. Safari can evict website storage; if offline launch stops working, reconnect and reopen the install page. Removing the Home Screen icon alone may not erase Safari website data; use iPhone Settings → Apps → Safari → Advanced → Website Data to clear it.

For desktop development, `npm start` serves the same files at localhost. For temporary iPhone testing you may still use an HTTPS tunnel; it is not needed once GitHub Pages is enabled. `HOST=0.0.0.0` permits LAN access, but ordinary LAN HTTP does not support service workers or Web Share. Configure `PORT` as needed. No credentials or tokens belong in environment variables.

## Device-only authentication

The Node server now serves static files only. It has **no login proxy, session map, or authenticated API handlers**. All former `/api/*` routes return 410 without parsing request bodies. The browser submits login directly over HTTPS to `https://www.newsblur.com/api/login` and calls NewsBlur APIs directly with `credentials: include`. NewsBlur issues and validates its own cookie; this reader does not read, copy, or store that cookie. No username, password, or session token is saved by this app in localStorage, sessionStorage, IndexedDB, or a service-worker cache. Password fields clear immediately on submission, including failed attempts. Browser-managed password saving/sync remains under your browser settings; the form requests password autocomplete off.

Your password and cookie necessarily reach **NewsBlur itself** for authentication. NewsBlur controls its account/session records and cookie lifetime. “Device-only” means this app's host receives neither login credentials nor NewsBlur session tokens, not that NewsBlur can authenticate without receiving them. Session persistence on your device is controlled by NewsBlur's cookie and browser policy. Disconnect calls NewsBlur logout directly; it may also sign out other NewsBlur tabs using the same cookie.

### iPhone authentication limitation (confirmed architecture mismatch)

Safari blocks third-party cookies. This page is on github.io and NewsBlur's password API authenticates subsequent requests with a newsblur.com cookie, not a token. CORS permission and Home Screen installation do not override that policy. Signing in in another tab is not a reliable fix. A registered public-client OAuth/PKCE flow with device-held bearer tokens is the recommended path; it is not yet implemented. No server proxy is used. See [the investigation and swipe retest instructions](docs/iphone-investigation.md) for evidence, caveats, and alternatives.

When updating an existing deployment, restart/redeploy the Node process to destroy the old in-memory sessions. The new server expires the obsolete `reader` cookie. This source change cannot terminate a separately running old deployment. No real credentials were used during development.

## Reading and iPhone acceptance checks

1. In sample mode select All Unread, a folder, then a feed. Verify title → author/publisher/date → optional thumbnail → body. Samples have no thumbnail; connected stories render `image_urls[0]` when provided.
2. Scroll a long article with vertical and slightly diagonal motions. Native vertical scroll and pinch zoom must remain usable. A horizontal gesture locks only after 9 px and a 1.25:1 horizontal bias. Begin outside links/buttons. Scroll back to the middle for the next checks.
3. Drag left/right less than 108 CSS px and release: hollow action bubble grows, card snaps back, article remains unread at the same scroll position. Crossing threshold fills the bubble; dragging back below threshold before release must cancel. `pointercancel` must also cancel.
4. Release right past threshold: mark read, then advance and reset scroll to top. With an account, verify NewsBlur itself reflects the read state. An API failure must keep the current article and allow retry.
5. Release left past threshold: Safari's native share sheet opens. Cancel: article stays unread and at the exact scroll position. Select a destination and complete the share: only after `navigator.share()` resolves does the app mark read and advance. Repeat with the Share button. Unsupported/denied sharing keeps the story unread.
6. Test a share target failure, Airplane Mode before marking read, session expiry / blocked cookies, and extraction failure. A successful share followed by failed marking stays on the article; use Mark read to retry without sharing again.
7. In a real account, test nested folders and a feed with more than one page. Read several stories rapidly and confirm the next article is prepared. Empty unread lists offer Refresh unread. NewsBlur errors offer retry.
8. Use Safari Web Inspector's timeline on the physical iPhone while dragging and scrolling. Confirm steady frames on a 60 Hz phone, and test a ProMotion device with Low Power Mode disabled. Transforms and bubble updates use requestAnimationFrame (no fixed 60 Hz timer), allowing higher refresh rates where Safari permits. Hardware performance has not been measured in this environment.

Web Share resolves when the browser reports handoff; it cannot prove that a recipient received a message. Individual share targets/iOS versions may report completion differently. Physical-device validation is required. No custom share dialog or clipboard fallback is treated as successful sharing.

## NewsBlur integration

API reference: https://www.newsblur.com/api (and https://github.com/samuelclay/NewsBlur).

The browser calls only the fixed `https://www.newsblur.com` origin:

- `POST /api/login` and `/api/logout`, with form-encoded bodies.
- `GET /reader/feeds?flat=true&update_counts=false` to confirm an authenticated session, then `/reader/feeds` for nested folders and feeds. The ordinary feeds endpoint can return anonymous demo data, so it alone is not an authentication check.
- `GET /reader/feed/:id` or `/reader/river_stories`, with unread/oldest filters and explicit feed IDs.
- `GET /rss_feeds/original_text?story_hash=…` for short/excerpt-like feed bodies; retain feed text and offer retry on failure.
- `POST /reader/mark_story_hashes_as_read` with form-encoded `story_hash` only after release or successful share resolution.

Requests omit referrers, bypass the browser HTTP cache, and never put login credentials in URLs. The static host's CSP permits API connections only to NewsBlur. The extraction heuristic is under 800 text characters or a “read more/continue reading” marker; APIs do not consistently flag excerpts.

The first two stories are prepared before initial display. The next body's extraction and image are prefetched; the queue refills below three stories by rereading the first unread page and deduplicating buffered stories, avoiding offset skips as read stories leave the unread list. Article HTML is reconstructed with an allowlist, stripping scripts, handlers, frames, styles, unsafe URLs and arbitrary attributes. CSP adds another boundary. External images can contact their publishers. Folder/feed pagination is oldest-first; refreshed lists reconcile read state with NewsBlur.

## Validation and limits

`npm test` covers gesture classification/thresholds, share cancel/failure/success ordering, read failure, nested folders, excerpt detection, retired server authentication routes, static-path allowlisting, direct-to-NewsBlur request destinations, blocked-cookie authentication probes, project-path installation, offline cached launches, update activation, and exclusion of private/network traffic from caching. `node --check` checks source syntax. Live NewsBlur authentication and real iOS share targets require manual checks above. The app shell and samples work offline; the service worker deliberately caches no private data. Article progress and sample read state reset on reload. No offline queue, background sync, or multi-user features in v1.

## v3 gesture feedback

Swipe right to mark read and left to share. The corresponding footer button glows while dragging, and the bubble fills/glows at the release threshold. A committed card animates offscreen in that direction; cancelled/failed sharing or read failures restore it without resetting scroll. Reduced Motion skips the departure animation. The iOS-style share glyph is Lucide's open-source `share` icon, with its license shipped in `public/icon-license.txt`. The version at the top reads “v3 · swipe & glow.”
