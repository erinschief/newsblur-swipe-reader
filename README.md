# Fieldnotes — NewsBlur swipe reader

A single-user iPhone Home Screen reader. No build step or third-party runtime dependencies. Node 22+.

## Local setup

```sh
npm start
# http://localhost:3000
npm test
```

Starts with three original sample articles, including long bodies for scroll testing. Connect account opens a NewsBlur login; disconnect returns to samples. Sample read actions affect only the in-memory queue. Reload or use “Read samples again” to reset.

For an iPhone, serve through an HTTPS reverse proxy or a trusted HTTPS development tunnel to localhost:3000. Set `COOKIE_SECURE=true` behind HTTPS. For LAN development use `HOST=0.0.0.0 npm start`, but plain HTTP on a LAN does not enable Web Share or service workers. Open the HTTPS URL in Safari → Share → Add to Home Screen → Open as Web App. Launch the installed icon. Keep this personal deployment private; it has no multi-user administration or rate limiting. Do not expose development HTTP directly to the internet.

No `.env` loader is needed: configure `PORT`, `HOST`, and `COOKIE_SECURE` in the process environment. Never commit credentials, cookies, tunnel tokens, or private keys. Username/password travel only to the same-origin server, which submits them to NewsBlur over HTTPS. The browser receives a random HttpOnly SameSite=Strict app cookie; NewsBlur cookies stay in server memory for up to 24 hours. Restarting the server requires reconnecting. No localStorage or service-worker cache contains session data or articles. Use HTTPS to protect login traffic.

## Reading and iPhone acceptance checks

1. In sample mode select All Unread, a folder, then a feed. Verify title → author/publisher/date → optional thumbnail → body. Samples have no thumbnail; connected stories render `image_urls[0]` when provided.
2. Scroll a long article with vertical and slightly diagonal motions. Native vertical scroll and pinch zoom must remain usable. A horizontal gesture locks only after 9 px and a 1.25:1 horizontal bias. Begin outside links/buttons. Scroll back to the middle for the next checks.
3. Drag left/right less than 108 CSS px and release: hollow action bubble grows, card snaps back, article remains unread at the same scroll position. Crossing threshold fills the bubble; dragging back below threshold before release must cancel. `pointercancel` must also cancel.
4. Release left past threshold: mark read, then advance and reset scroll to top. With an account, verify NewsBlur itself reflects the read state. An API failure must keep the current article and allow retry.
5. Release right past threshold: Safari's native share sheet opens. Cancel: article stays unread and at the exact scroll position. Select a destination and complete the share: only after `navigator.share()` resolves does the app mark read and advance. Repeat with the Share button. Unsupported/denied sharing keeps the story unread.
6. Test a share target failure, Airplane Mode before marking read, session expiry, and extraction failure. A successful share followed by failed marking stays on the article; use Mark read to retry without sharing again.
7. In a real account, test nested folders and a feed with more than one page. Read several stories rapidly and confirm the next article is prepared. Empty unread lists offer Refresh unread. NewsBlur errors offer retry.
8. Use Safari Web Inspector's timeline on the physical iPhone while dragging and scrolling. Confirm steady frames on a 60 Hz phone, and test a ProMotion device with Low Power Mode disabled. Transforms and bubble updates use requestAnimationFrame (no fixed 60 Hz timer), allowing higher refresh rates where Safari permits. Hardware performance has not been measured in this environment.

Web Share resolves when the browser reports handoff; it cannot prove that a recipient received a message. Individual share targets/iOS versions may report completion differently. Physical-device validation is required. No custom share dialog or clipboard fallback is treated as successful sharing.

## NewsBlur integration

API reference: https://www.newsblur.com/api (and https://github.com/samuelclay/NewsBlur).

The server allows only these upstream operations against the fixed `https://www.newsblur.com` origin:

- `POST /api/login` with username/password; keep returned cookies server-side.
- `GET /reader/feeds` for feeds and nested folders.
- `GET /reader/feed/:id` or `/reader/river_stories`, with `read_filter=unread`, `order=oldest`, `page`, and repeated `feeds` filters for folder selections.
- `GET /rss_feeds/original_text?story_hash=…` for short/excerpt-like feed bodies. On failure retain feed content and offer retry. The heuristic is under 800 text characters or a “read more/continue reading” marker; APIs do not consistently flag excerpts.
- `POST /reader/mark_story_hashes_as_read` with `story_hash` only after release or successful share resolution.

The first two stories are prepared before initial display. The next body's extraction and image are prefetched; the queue refills below three stories by rereading the first unread page and deduplicating buffered stories, avoiding offset skips as read stories leave the unread list. Article HTML is reconstructed with an allowlist, stripping scripts, handlers, frames, styles, unsafe URLs and arbitrary attributes. CSP adds another boundary. External images can contact their publishers. Folder/feed pagination is oldest-first; refreshed lists reconcile read state with NewsBlur.

## Validation and limits

`npm test` covers gesture classification/thresholds, share cancel/failure/success ordering, read failure, nested folders, excerpt detection, authentication boundaries, static-path allowlisting, and cross-origin POST rejection. `node --check` checks source syntax. Live NewsBlur authentication and real iOS share targets require manual checks above. The app is online-first; the service worker deliberately caches no private data. Article progress and sample read state reset on reload. No offline queue, background sync, or multi-user features in v1.
