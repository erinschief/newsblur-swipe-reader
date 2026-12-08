# On Deck — NewsBlur swipe reader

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

The root URL opens `./public/`, which is the stable installation path. A single GitHub Actions workflow (`.github/workflows/pages.yml`) runs the test suite and deploys the site from `main`.

This is a **project site**, separate from your existing account site. It uses `https://erinschief.github.io/newsblur-swipe-reader/` and never changes your other repository, site, or custom-domain configuration.

1. In this repository on GitHub, open **Settings → Pages → Build and deployment → Source → GitHub Actions**.
2. Future merges or pushes to `main` run the tests first and then publish through **Actions → Test and deploy Pages**, automatically stamping the deployed service worker cache version, release note, and build date without extra version-bump commits.
3. Wait for a successful deployment, then open the Pages URL shown in the workflow on your iPhone in **Safari**.
4. Wait for **Ready for offline use**, then choose **Share → Add to Home Screen → Open as Web App → Add**.
5. Launch On Deck from the Home Screen. Wait for **Saved on this device**, turn on Airplane Mode, fully close the app, then reopen it. Sample reading, scrolling, and marking samples read must still work.

GitHub supports one account site plus a project site per repository. This repository and its Pages website are public. NewsBlur credentials and tokens are not included in either; they remain in device-local website storage. GitHub's limits include a 1 GB published site and a soft 100 GB/month bandwidth limit—this app is far smaller. See https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits and https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages .

The site is live at https://erinschief.github.io/newsblur-swipe-reader/public/.

### Offline behavior and updates

The app shell is cached by a service worker. In **Settings → Offline reading**, choose **0**, **Oldest 50** (default), **Oldest 100**, or **All unread**. The selection applies across the connected account. On Deck keeps visible unread articles oldest first in IndexedDB and saves available article images in Cache Storage. OAuth credentials and API responses are kept out of these caches. Choosing **0** clears saved article bodies and images while keeping bookmarks and queued read changes.

On launch, cached stories can appear immediately. Online startup sends any queued offline read/unread changes first, then reconciles against NewsBlur's authoritative oldest unread window, removing stories read elsewhere and respecting muted feeds/training. Read actions refill the cache in the background. Recently read articles and their images are retained separately through the five-second undo window, then removed. Offline read/undo changes survive reload and are sent on reconnect; share cancellation still keeps the story unread. Disconnecting clears the article cache, queued changes, and approved images along with the local account session.

**Offline reading** shows download progress, queued changes, storage errors, and estimated article storage. **All unread** includes separate estimates for the oldest 50 and 100 saved articles. The estimates count serialized article data and cached images the browser can measure. Some cross-origin images hide their sizes. Downloads run while On Deck is open. Publisher failures, extraction limits, and Safari storage limits can affect what is available offline. Reloading forgets the temporary send-to-bottom order. Pending read/unread changes are protected from an authoritative refresh until they have synced.

App updates install automatically when the reader is idle. The banner shows update progress and briefly announces the installed release. Article downloads pause during installation. On each successful deploy from `main`, `scripts/stage-pages.mjs` stamps a fresh `VERSION` in `public/sw.js` along with the Settings release line and build date in `public/index.html`, so no manual version-bump commits are needed. An update replaces the app shell and preserves the IndexedDB library and image cache. Removing the Home Screen icon alone may leave Safari website data on the device. Use iPhone Settings → Apps → Safari → Advanced → Website Data to clear the app's local website data.

For desktop development, `npm start` serves the same files at localhost. For temporary iPhone testing you may still use an HTTPS tunnel; it is not needed once GitHub Pages is enabled. `HOST=0.0.0.0` permits LAN access, but ordinary LAN HTTP does not support service workers or Web Share. Configure `PORT` as needed. No credentials or tokens belong in environment variables.

## OAuth preparation (v4)

The reader now uses OAuth authorization code with PKCE S256 and bearer-token API calls. There is no password form, cookie login, client secret, or authentication proxy. Its access/refresh tokens and temporary verifier live in this device's localStorage; tokens go only to NewsBlur. The unread article library and minimal feed/folder metadata are saved locally for offline reading; OAuth responses and credentials are excluded from those caches. Browser/OS storage management and backups remain outside the app's control.

**Provider registration is still required, but email may not be necessary.** First try NewsBlur's self-service https://www.newsblur.com/account/applications/register/ while signed in. Choose Public, Authorization code, the app name, and the exact redirect URI below; copy only the Client ID into this reader. The live route and source templates exist, but access for this account and a real authorization grant have not been verified. NewsBlur's API documentation describes emailing its maintainer as a fallback. See the installable [registration instructions](public/oauth-setup.html), or open `https://erinschief.github.io/newsblur-swipe-reader/public/oauth-setup.html` in Safari. The page includes a complete request; send it yourself with your NewsBlur username, never your password. No request was sent during development.

Request a **public browser client**, authorization code + enforced **PKCE S256**, scopes **read write**, no client-secret authentication, and **fragment response mode**. Use this exact redirect URI:

```text
https://erinschief.github.io/newsblur-swipe-reader/public/oauth-callback.html
```

After registering the public client yourself or receiving provider confirmation, enter its public client ID in **Connect account → Continue to NewsBlur**. Sign in only on NewsBlur's website. The registered ID is non-secret and can be entered on each installation; it is remembered locally rather than committed to the repository. Do not paste a confidential client secret into this app.

### Returning to the installed iPhone app

The authorization request asks for `response_mode=fragment`. Fragment data is not transmitted in the HTTP request to GitHub Pages. The callback immediately removes it from browser history. If the callback has access to the original app's localStorage, it exchanges the code directly with NewsBlur and returns to the reader. If iOS opens the callback in a separate Safari storage context, the callback instead offers **Copy return code**. Return to the installed app → Connect account → Returning from Safari? → paste → Complete sign-in. Only the original context holds the PKCE verifier needed for exchange. The pending request expires after ten minutes.

No query-callback fallback is allowed: if NewsBlur ignores fragment mode and returns a code in the query string, the callback rejects it and does not exchange it. That unexpected query would already have reached the hosting server; therefore NewsBlur's fragment-mode support must be confirmed before real-account testing. OAuthlib's current source supports this mode; NewsBlur's deployed provider/version and the registered client must still be verified. Do not infer it from the MCP discovery endpoint, which advertises confidential-client methods rather than a browser-public-client contract.

Token exchange, proactive refresh, a single retry after HTTP 401, and best-effort token revocation go directly to NewsBlur with `credentials: omit`. Disconnect clears local tokens and pending verifier immediately even if offline. Failed revocation is reported so you can revoke the application from NewsBlur. A refresh in flight cannot restore tokens after disconnect. HTTP 403 does not cause an endless refresh loop.

### Validation and remaining setup

Automated tests cover the PKCE challenge, state/expiry checks, callback parsing, device storage, refresh rotation, destination restrictions, disconnect/revocation failures, and all existing gesture/share behavior. They use mock tokens. No real NewsBlur account, OAuth client registration, authorization grant, callback mode, revocation, or installed-iPhone context continuity has been verified. v4's label **OAuth ready** means the implementation is prepared, not that a working provider registration exists.

Source references: https://www.newsblur.com/api ; https://github.com/samuelclay/NewsBlur/blob/master/apps/oauth/urls.py ; https://github.com/samuelclay/NewsBlur/blob/master/newsblur_web/settings.py ; https://github.com/oauthlib/oauthlib/blob/master/oauthlib/oauth2/rfc6749/grant_types/authorization_code.py .

## Reading and iPhone acceptance checks

1. In sample mode select All Unread, a folder, then a feed. Verify title → author/publisher/date → optional thumbnail → body. Samples have no thumbnail; connected stories render `image_urls[0]` when provided.
2. Scroll a long article with vertical and slightly diagonal motions. Native vertical scroll and pinch zoom must remain usable. An article swipe locks horizontally after 18 px of travel with a 1.65:1 horizontal bias. The card lifts once it moves. Pulling down to defer requires starting at the top of the page. Scroll back to the middle for the next checks.
3. Drag left/right less than 108 CSS px and release: hollow action bubble grows, card snaps back, article remains unread at the same scroll position. Crossing threshold fills the bubble; dragging back below threshold before release must cancel. `pointercancel` must also cancel.
4. Release right past threshold: mark read, then advance and reset scroll to top. With an account, verify NewsBlur itself reflects the read state. An API failure must keep the current article and allow retry.
5. Release left past threshold: Safari's native share sheet opens. Cancel: article stays unread and at the exact scroll position. Select a destination and complete the share: only after `navigator.share()` resolves does the app mark read and advance. Repeat with the Share button. Unsupported/denied sharing keeps the story unread.
6. Test a share target failure, Airplane Mode before marking read, session expiry / blocked cookies, and extraction failure. A successful share followed by failed marking stays on the article; use Mark read to retry without sharing again.
7. In a real account, test nested folders and a feed with more than one page. Read several stories rapidly and confirm the next article is prepared. Empty unread lists offer Refresh unread. NewsBlur errors offer retry.
8. Use Safari Web Inspector's timeline on the physical iPhone while dragging and scrolling. Confirm steady frames on a 60 Hz phone, and test a ProMotion device with Low Power Mode disabled. Transforms and bubble updates use requestAnimationFrame (no fixed 60 Hz timer), allowing higher refresh rates where Safari permits. Hardware performance has not been measured in this environment.

Web Share resolves when the browser reports handoff; it cannot prove that a recipient received a message. Individual share targets/iOS versions may report completion differently. Physical-device validation is required. No custom share dialog or clipboard fallback is treated as successful sharing.

## NewsBlur integration

API reference: https://www.newsblur.com/api (and https://github.com/samuelclay/NewsBlur).

Authenticated requests call only the fixed `https://www.newsblur.com` origin:

- `GET /oauth/authorize` for first-party sign-in and `POST /oauth/token` for PKCE code/refresh exchange; protected API calls use the device-held bearer token and omit cookies.
- `GET /reader/feeds?flat=true&update_counts=false` to confirm an authenticated session, then `/reader/feeds` for nested folders and feeds. The ordinary feeds endpoint can return anonymous demo data, so it alone is not an authentication check.
- `GET /reader/feed/:id` or `/reader/river_stories`, with unread/oldest filters and explicit feed IDs.
- `GET /rss_feeds/original_text?story_hash=…` for empty feed bodies or explicit excerpts; retain feed text and offer retry on failure.
- `POST /reader/mark_story_hashes_as_read` with form-encoded `story_hash` only after release or successful share resolution.

Requests omit referrers, bypass the browser HTTP cache, and never put login credentials in URLs. The static host's CSP permits HTTPS connections for credential-free publisher article fetching. Authenticated NewsBlur and Raindrop clients remain restricted to their fixed API origins. The reader uses the NewsBlur feed body when present. Explicit continuation cues such as “continue reading” trigger full-text extraction.

The first two stories are prepared before initial display. The next body's extraction and image are prefetched; the queue refills below three stories by rereading the first unread page and deduplicating buffered stories, avoiding offset skips as read stories leave the unread list. Article HTML is reconstructed with an allowlist, stripping scripts, handlers, frames, styles, unsafe URLs and arbitrary attributes. CSP adds another boundary. External images can contact their publishers. Folder/feed pagination is oldest-first; refreshed lists reconcile read state with NewsBlur.

## Validation and limits

`npm test` covers gesture classification/thresholds, share cancel/failure/success ordering, read failure, nested folders, excerpt detection, retired server authentication routes, static-path allowlisting, direct-to-NewsBlur request destinations, OAuth state/PKCE/refresh/privacy checks, project-path installation, offline cached launches, update activation, and exclusion of private/network traffic from caching. `node --check` checks source syntax. Live NewsBlur authentication and real iOS share targets require manual checks above. The app shell and samples work offline; the service worker deliberately caches no private data. Article progress and sample read state reset on reload. No offline queue, background sync, or multi-user features in v1.

## v3 gesture feedback

Swipe right to mark read and left to share. The corresponding footer button glows while dragging, and the bubble fills/glows at the release threshold. A committed card animates offscreen in that direction; cancelled/failed sharing or read failures restore it without resetting scroll. Reduced Motion skips the departure animation. The iOS-style share glyph is Lucide's open-source `share` icon, with its license shipped in `public/icon-license.txt`. The version at the top reads “v3 · swipe & glow.”

## v5 compact reader and background refresh

About (i) holds the saved/version note and available updates; the gear opens full-screen account, theme, and typography settings. Red indicates no connected account and yellow an API/sync/offline issue. Folders sort by sibling title, retain nested indentation, show aggregate unread counts, and omit empty choices. New unread articles append during foreground/background fetches while the current DOM and scroll position stay intact. The swipe pivot is anchored to the touch point with viewport-bounded rotation for long articles. See [v5 implementation details and iPhone checks](docs/v5-reading-refinements.md), including iOS background execution limits and the public card-stack reference.

## v6: NewsBlur training and muted-site parity

Counts and folder choices now use **positive + neutral unread from active subscriptions only**. Negative unread counts (`ng`) and all unread from muted (`active: false`) subscriptions are excluded. Both single-feed and river requests use `include_hidden=false`; negative scored stories are also removed defensively before display. The server's aggregate score is authoritative; a fallback follows NewsBlur's like/dislike/manual-hide precedence rather than dropping every story with any negative classifier. Settings shows the visible, training-hidden, and muted unread buckets locally for count comparison. Excluded stories are never automatically marked read.

Filtered pages can be short or empty before the end of unread; pagination now follows `has_more`, with bounded scans and continuation rather than false exhaustion. Publication details include the local date **and time**, preferring NewsBlur's UTC timestamp. About ends with **Check for updates**; checking/downloading does not reload an article, and a waiting release still requires **Update app**. For article refresh, use Settings → Check for new stories.

The reported 1102 vs 289 discrepancy is consistent with the old app counting hidden/muted buckets. We verified those code defects and NewsBlur's canonical `active`/`ps`/`nt`/`ng` fields, but have not inspected this user's account counts. The numerical regression fixture uses the same totals as a synthetic example, not an account export. See [v6 diagnosis](docs/v6-newsblur-filtering.md).

## v7: oldest-first, end-only pull-up and a moving paper deck

All Unread, every folder, and individual feeds now request oldest-first on initial load, refresh, and refill. The upcoming queue also sorts by publication timestamp; background changes keep the article currently being read in place. There is no newest-first discovery path that can put new items ahead of the backlog.

At the end of an article, a new upward drag grows/fills a check bubble and pushes the card upward. Release past 108 CSS pixels to mark read and advance; shorter pulls and cancellation snap back. The article endpoint must already be visible when the gesture starts and still be visible on release. Reaching the bottom during an ordinary scrolling gesture never arms a read action. Downward scrolling and pinch zoom remain native.

Paper edges use small pixel-based quadrilaterals instead of rotating the article content. The top paper is subtly misaligned, three backing layers have different offsets/edge angles, and the layout cycles after each successful read/share. Cancellation preserves the arrangement. Text stays horizontally level during both dragging and departure; only the paper skin can tilt slightly. Below the card, the visible tips read **Share — Swipe left** and **Mark read — Swipe right**. See [v7 iPhone checks](docs/v7-pull-up-and-deck.md).

## v8: automatic updates and a rounded card fan

Once v8 is installed, newly discovered releases activate and reload automatically. No install confirmation button remains; About's **Check for updates** is an optional immediate check. Updates defer while a finger is held, a swipe/share/API operation is active, an account/settings dialog is open, or the device is offline, then apply automatically when ready. A one-use, 30-minute sessionStorage marker stores only the current article hash, scope, scroll offset, deck turn, and sample-only consumed hashes. It contains no access/refresh tokens or article bodies. After reload the reader re-fetches an eligible unread current story directly from NewsBlur if necessary and restores the reading position; unavailable/now-hidden/muted/read stories fall back to current unread. Existing OAuth tokens remain in device-local storage.

The top card and backing cards have rounded playing-card corners and stronger alternating fan angles. Paper edges use bounded shear so a long article does not fan hundreds of pixels offscreen; text stays level. Horizontal dragging now has a gentle floating lift plus clearer paper lean/hold shadow, with the existing growing/filling action circles retained. The read-button subtext describes both right-swipe and end-pull at rest, becomes pull-specific during a pull, and says “Marking read…” after release.

**Migrating from v7 requires its existing Update app button once.** Old client code cannot acquire automatic-install behavior until this release is installed. Future updates need no extra taps. See [v8 validation and iPhone checks](docs/v8-automatic-updates.md).

## v9: pull down to send a card to the bottom

Start a new downward drag while the top of the article is visible. The card follows the pull and a stack-arrow bubble grows and fills. Release past 108 CSS pixels to send the card to the bottom; shorter pulls, retreating below the threshold, and cancelled gestures snap back. Scrolling to the top during an existing gesture does not arm this action. Pulling up at the end still marks read, and horizontal gestures retain their share/read actions.

Sent-down cards remain unread in NewsBlur and keep their unread counts. They return after the other buffered cards, in the order they were sent down; sending a returning card down again moves it to the end again. Background fetches put ordinary unread stories ahead of the deferred tail without replacing the article being read. The ordering exists only in page memory: manual reloads and automatic version reloads discard it and begin with the actual oldest eligible unread story in the selected scope. No deferred story IDs or ordering are saved to device storage or sent to a server. See [v9 iPhone checks](docs/v9-send-to-bottom.md).

## v10: swipe feedback and slide-under animation

Horizontal dragging keeps v8's thumb translation and small lift, with level text and independent paper lean. Horizontal bubble position is restored explicitly after vertical pulls; cancelled animation frames are cleared, and the paper and card settle back together. The backing cards now expose rounded corners above the deck as well as along its sides and bottom.

Sending a card down uses a short downward slide followed by a paper skin tucking underneath the next article. Only transforms and opacity animate; the temporary skin contains no article text and is removed on completion or cancellation. Reduce Motion skips both phases. The deferred queue, unread counts, share behavior, and reload reset are unchanged. About no longer displays the saved/offline status line; service-worker installation, offline samples, and automatic updates remain available.

On iPhone, alternate short left/right drags before and after a cancelled and committed top pull, including in the middle of a long story. Confirm the card follows the finger, the icon stays beside the touch point, and cancellation restores the same scroll position. Send down two cards to check the slide-under effect and unchanged counts. Verify upper corners in a two-card scope and with dark theme. Check About for the v10 version and absence of the old saved/offline line. Desktop browser checks and automated motion/queue/update tests supplement these physical-device checks.

## v11: steady native picker and card border

The folder picker remains a native HTML select, including its platform selection sheet, folder indentation, and keyboard/accessibility behavior. Its collapsed label uses a softer color in both themes. A fixed decorative chevron replaces the platform arrow, which was visibly dimming when the app temporarily disabled the picker during card actions. Explicit enabled/disabled text color and opacity keep the face stable; the control is still locked during a transaction. Label contrast remains about 5.1:1 in light theme and 8.0:1 in dark theme.

The top paper keeps its resting fan angle and rounded corners throughout a gesture. Horizontal motion no longer changes its shear independently of the article, so the outline does not deform as the finger reverses. Layout sizing is consistent at rest and touch-down. Text stays level, the card retains its thumb translation and small lift, and backing-card fan/upper corners, growing action bubbles, pull-up read, and slide-under send-to-bottom remain.

Validation: automated tests cover unchanged paper geometry during horizontal reversals and both vertical actions across short and very long cards. Desktop browser checks confirmed native scope selection, identical picker/chevron colors while disabled, and unchanged border transforms after short drags in either direction. On iPhone, compare several consecutive send-to-bottom actions in each theme, confirm the chevron does not pulse, open the native folder sheet, and reverse a horizontal drag on a long article. Physical Safari rendering remains a manual acceptance check.

## v12: equal footer controls and a first-card hint

Share, the center phrase, and Mark read each occupy one third of the footer; on phones the row spans the available screen width. Both buttons use identical, constant label styling with no subtext. Only a threshold-ready action adds a soft blurred glow behind its label. Short drags stay unlit, and retreating below the threshold clears the glow immediately. The growing action circles retain their existing feedback before the threshold. Buttons remain tappable and retain their accessible names and focus outlines.

The pull-down instruction has moved out of the article content to just above the front card's top boundary, over the fanned corners and a blurred backing for contrast. It reads “Pull down to send card to bottom of deck” and hides after the first completed read, share, or send-to-bottom action in the reading session. Cancelled/short drags, failed API calls, and cancelled sharing do not dismiss it. Fresh page loads show it again; automatic updates retain the existing deck-turn resume state. The pull-up instruction at the article end remains available.

Browser validation confirmed three equal sections at wide and narrow widths, no footer subtext, no glow after a short drag, unchanged text styling while a ready action glows, and dismissal after sending the first card to the bottom. On iPhone, check the three full-width sections, reverse a drag after crossing the threshold to confirm immediate glow removal, and cancel a first share before completing an action to verify the instruction stays visible.

## v13: refresh shuffle and accurate loading states

The empty deck switches to **Refreshing feed…** as soon as a refresh starts, with **Refreshing…** beside the picker. It remains in that state through feed metadata, story fetching, text preparation, queued requests, and sparse-page scan continuations. A checked empty result with zero provider unread shows **All caught up.**; failures show a retry state, and positive NewsBlur counts with no returned stories show **No stories available yet.** instead of claiming completion. Retry buttons read **Refresh feed** and disappear while a request is active.

While refreshing, the backing cards slide alternately left/right like a small shuffle. The empty front paper also lifts subtly. An existing article's text, border, DOM, and native scroll stay still; refresh does not reorder its current card or the temporary send-to-bottom queue. Only paper translations animate, avoiding height-dependent rotation on long stories. The shuffle stops after success/failure, pauses during a slide-under action, and is disabled by Reduce Motion. No extra network calls or credentials are introduced by the animation.

Validation includes app lifecycle tests with delayed mock responses for initial/repeated empty refreshes, loaded-story background refresh, failures/offline, positive-but-empty provider results, and sparse-page continuation. A separate account-free browser preview checked the actual loading CSS and moving backing layers at narrow width. On iPhone, open the app or change folders on a slow connection, confirm refreshing copy immediately replaces the empty state, and check that the shuffle stops on success or error. Use Settings → Check for new stories while midway through an article to verify that its text and scroll stay put; repeat with Reduce Motion enabled. Real-account Safari timing still requires those device checks.

## v14: empty-deck-only packet shuffle

Background refresh and bottom-of-deck refills no longer animate any cards. The loading illustration appears only while an empty/unloaded deck is fetching its first readable story, including sparse-page continuations. The request status and accurate refreshing/empty/error messages from v13 remain.

Inside the empty loading card, two small packets emulate a side shuffle: chunks transfer right-to-left, alternating above and beneath the receiving packet. Each visible transfer is about 216 ms with linear timing, followed by a brief hold. Resets happen while hidden, so there is no visible return stroke, vertical bounce, rotation, or circular motion. The surrounding article-sized paper fan stays still. Reduce Motion leaves two static packets.

The refresh lifecycle tests assert that initial empty loading enables the shuffle, completion stops it, and background fetches with a current article never enable it or replace the article DOM. A narrow browser preview checked the straight packet motion, alternating layer order, and absence of animations on the full-size backing/front papers. On iPhone, compare a fresh/scope load with Settings → Check for new stories midway through a loaded deck; only the empty load should shuffle.

## v15: tidy a scattered deck on return

Leaving a still-loaded reader prepares up to six short portrait cards from the current in-memory queue, using only article titles and authors. They scatter around the viewport with slightly tilted paper edges and level text. Returning gathers them beneath the article pile within 500 ms, then removes the snapshots. The actual article, DOM, scroll position, unread state, and deferred ordering remain unchanged. The effect neither fetches nor saves data.

The effect runs after a hidden/page-hide → visible return, including a restored browser-history page, and deduplicates Safari's overlapping lifecycle signals. Cold loads, empty/unloaded decks, native sharing/read operations, account/settings/About panels, active gestures, pinch zoom, and Reduce Motion skip it. A touch, wheel scroll, or key immediately clears it so reading can continue. Pending app updates wait for cleanup. Rapidly leaving again cancels the old effect without affecting the next return.

Validation includes bounded portrait layouts, title/author-only snapshots, half-second timing, cleanup/cancellation, first-load exclusion, visibility/history deduplication, operation gates, and repeated background/return cycles. A narrow browser preview confirmed the scattered appearance, gathering, unchanged article/scroll, and removal of all temporary cards. On iPhone, read midway through a long article, switch to another app and back, and verify one quick tidy at the same reading position. Repeat while sharing/cancelling a share, after a cold reload, with Reduce Motion, and with an immediate touch on return.

## v16: backing-card pocket shuffle and a longer timed return

Empty-deck refresh now shuffles the actual full-size backing cards behind the front message card. The small illustration inside the card is removed. Backing packets slide horizontally out to either side, switch order, then transfer back into the pile with a brisk straight stroke. The foreground message stays still, and background/bottom-of-deck refills still do not shuffle. Reduce Motion leaves the fan static.

The return effect now lasts three seconds. Up to eight larger title/author cards spread from the screen edges across its center and over the current article, hold briefly, then gather. The current article is raised above them only for the final tuck-under, instead of hiding them early. Text stays level, no article bodies or images are copied, and touches/scrolls can still dismiss the effect immediately.

Normally, return tidying plays on a fresh load or after **at least one hour away** from a still-loaded page. The reader compares wall-clock timestamps from hide and return, including time while iOS suspends the page. Short absences create no snapshots; cold reloads reset this in-memory timing. Settings → Debug → **Show messy stack on every return** bypasses only the duration check. The boolean override is saved in device-local storage, defaults off, and does not bypass sharing/dialog/gesture/Reduce Motion gates. Close Settings before switching apps to test it.

Automated coverage checks the one-hour boundary, duplicate hide signals, debug persistence/defaults, blocked storage, three-second completion, center-screen coverage, and cleanup. Browser checks confirmed the real backing-card animation, the Settings switch, and a wider sample return preview with complete cleanup. This browser environment did not reliably expose native tab visibility changes, so the actual iPhone return trigger remains a device check: test a quick return with debug off/on, then a normal return after more than 15 minutes away.

## v17: undo and quicker card motion

A committed drag action shows a bottom-center, rounded landscape playing-card toast for five seconds. Tap anywhere on it to undo; its title names the action and its subtitle reads “tap to undo”. The damped rise and wobble reuse the animation from [the geocaching site's toast](https://github.com/erinschief/geocache-field-site/blob/main/index.html). Reduce Motion skips the entrance animation. Below-threshold releases, cancelled/failed shares, failed reads, and footer button clicks do not create a toast.

Undo restores the original article DOM, scroll position, and temporary deck order, retaining stories fetched in the meantime. Read/share undo first calls NewsBlur's documented `POST /reader/mark_story_hash_as_unread` with `story_hash`; the reader restores the card only after NewsBlur accepts it. NewsBlur may refuse stories outside the account's unread retention window or removed stories. Failure shows the error and leaves the toast available to retry. Undoing a share restores unread state; it cannot retract a URL already handed to another app. Send-to-bottom undo only restores this page's temporary ordering. Snapshots remain in memory and are discarded on expiry, replacement, scope/account changes, or reload; no credentials or reading snapshots are sent to a new service.

Return tidying now finishes in 2.5 seconds. Each scattered title/author card approaches a side of the pile, moves behind the foreground article, and slips horizontally beneath it. Absences longer than one hour produce wider scatter and stronger paper angles; the normal greater-than-15-minute gate and Debug override remain. Empty-deck loading shuffle cycles take 650 ms instead of 900 ms. Background refresh with a loaded story remains still.

On iPhone, swipe right or pull up at the article end, then tap the toast within five seconds: the same article and reading position should return unread. Repeat for sending a card to the bottom, successful sharing, and share cancellation. Check that a short drag gives no toast, a later committed swipe replaces the previous undo, expiry removes it, and Reduce Motion suppresses wobbling. Test return tidying with Settings → Debug enabled, then disable it and compare absences over 15 minutes and over an hour. The browser sample check verified the whole-toast tap and restored article; real NewsBlur/iOS share-target behavior still requires physical-device checks.


## v18: compact toast, sliding cards, and immediate undo

The undo toast is now 154 × 110 CSS pixels, with a 13-pixel corner radius and smaller type. It stays centered 12 pixels above the bottom safe area; the five-second window, whole-card tap target, and entrance wobble remain.

Scattered return cards first travel completely beside the article. Each changes layers while stationary outside the front paper, then slides straight under its edge at full size. Cards arrive successively, keep their title text horizontal, and disappear through occlusion behind the deck rather than shrinking or being hidden abruptly while overlapping the article. The eight-card scene finishes within 2.5 seconds, preserving the initial scatter, 15-minute gate, one-hour extra mess, Debug override, and Reduce Motion behavior.

Undo now restores the original article DOM, scroll, counts, and temporary deck ordering immediately. For a read/shared article, the documented NewsBlur unread request runs afterward in the background. Reading that same story again waits for its unread write before sending the later read, so the final server state follows the latest action. Other stories remain browsable. Stale refresh responses cannot overwrite the optimistic restoration, and normal refresh resumes after writes finish.

A failed unread write keeps the local restoration and shows a yellow sync issue in Settings. Use **Check for new stories** there to retry; reconnecting, returning to the page, and the periodic refresh also retry. The site does not report a refused change as saved. Pending changes stay in this page's memory; an explicit reload or closing the page discards any unsaved undo, and NewsBlur's actual state applies on the next load. Automatic app updates wait for pending changes. Disconnecting clears account-scoped retries. Sharing undo still cannot retract a handoff to another app.

Validation covers immediate restoration before a delayed response, retained article nodes and scroll, stale metadata exclusion, server refusal and retry, same-story unread/read ordering, independent writes, account clearing, and layer changes only after a card fully clears the deck edge. Browser sample checks verified the compact bottom placement, full-toast click, restored article, revised insertion layering, and cleanup. On iPhone, repeat with a slow connection and airplane mode, undo and immediately read again, then reconnect and confirm the final unread state in NewsBlur. Use Debug to compare the return animation on a short and long article.


## v19: smaller, softer undo toast

The bottom undo toast is now 128 pixels wide (about 91 pixels tall), with proportionally smaller type, padding, and corners. It uses 85% opacity and a lighter shadow, including while disabled. Its bottom safe-area anchor, five-second undo window, and full-card tap target remain.

## v20: visible app update progress

The About button now swaps its information symbol for a rotating circular arrow while an existing app update downloads, waits for a safe reading moment, or activates. The old highlight ring is removed. The button remains usable to open About and read the detailed update status; its accessible label identifies downloading, waiting, or installation. Reduce Motion shows a stationary arrow. Failed downloads restore the ordinary information icon and show retry guidance. The automatic update and reading-position safeguards remain.

Lifecycle checks cover downloading → deferred installation → activation, first installation, and failed-download cleanup, alongside the existing update tests.


## v21: reveal the next article beneath a swipe

The next unread article is rendered into a stationary card below the foreground card. Dragging left/right, pulling at the article boundaries, and releasing an action reveal its title, author/publisher/date, thumbnail, and sanitized body. The existing preloader requests NewsBlur extracted text for excerpts and warms the thumbnail cache. Its prepared nodes become the active article on advance, avoiding another body parse or image-node replacement. If an unusually fast advance beats text extraction, the full text is applied afterward without interrupting a gesture or changing scroll. Cancellation retains the current article and scroll.

The underneath layer is absolutely positioned, paint-contained, and clipped to the current card's dimensions with rounded corners. A longer next article cannot extend below the front card or increase page height. It is inert, hidden from accessibility navigation, and has no separate scrolling surface. Only the active article owns end-of-story controls. For a swipe midway down a long story, the next article's beginning is positioned in the visible area using one layout read at gesture start. Animation frames only update transforms and indicators. Background refresh preserves the already-revealed next article during a gesture. The existing paper fan, native vertical scrolling, undo, and sharing rules remain.

Validation covers prepared-node promotion, below-threshold reset, share cancellation, mid-article positioning, refresh stability, last-card cleanup, and late extracted-text arrival. Browser checks showed the real next article under a released swipe. A short-front/long-next fixture had a 427-pixel card viewport containing 917 pixels of prepared article content without extending below the current card. On iPhone, test both horizontal directions, upward/downward pulls, cancellation, a mid-article swipe, and a longer next story; confirm it becomes normally scrollable only after promotion.


## v22: unrestricted vertical card travel

Pull-up and pull-down actions now translate the front card one-for-one with the finger, with no 180-pixel cap or resistance multiplier. Release animation starts at that full offset, and sending a card to the bottom tucks it back from there. The next-article layer remains stationary and clipped to the original card height. Boundary-only activation, native scrolling within articles, direction locking, the 108-pixel release threshold, and retreat-to-cancel remain. Integration coverage drives actual pointer handlers through long pulls, retreats, and releases in both directions; departure checks cover offsets beyond the previous cap.


## v23: top-card update status and paused article requests

While an app upgrade downloads, waits for a safe reading moment, or installs, the current card shows a compact sticky message above the article title. An empty pile instead shows “Updating app…” rather than refreshing or caught-up copy. The About arrow continues to indicate update activity.

Update state is published before the activation safety check and is retained for reader startup. New feed/article/full-text requests are ignored while updating. Existing read-only requests are cancelled with AbortController, their stale results are excluded, and sparse pagination stops. Cancellation is passed through both NewsBlur feed-count probe and feed requests and composed with the existing request deadline, with a fallback for Safari versions lacking AbortSignal.any. Cancelled extraction is retryable and is not reported as a NewsBlur error. Read/undo writes are not cancelled; the existing update gate waits for those operations, gestures, sharing, and the undo window. If installation fails, the notice clears and article fetching and interrupted text extraction resume automatically. A successful update reloads into the new version and its normal startup fetch.

Checks cover initial-fetch cancellation, loaded-card notice/DOM preservation, ignored refresh and extraction requests, immediate update-failure recovery, continuation invalidation, safe read completion, and cancellable authorized requests. The account-free browser fixture verified the visible banner above the title. On iPhone, open a released update on a slow connection, confirm the download/install message and paused article refresh, then confirm the new version fetches normally; also retry after an offline/failed update.


## v24: the oldest fifty unread articles, saved on device

The reader now maintains a persistent global offline pool of up to fifty unread articles. Article bodies are prepared with two background workers; existing extracted bodies are reused when the feed content is unchanged. A short/hidden-heavy API scan carries forward without replacing a verified cache until the oldest window is complete. The in-memory deck may include additional API-buffered articles, but only the oldest fifty are persisted, plus temporary undo copies. Each read triggers refill based on cache capacity, even when the in-memory deck already has more than fifty cards.

The offline outbox stores only story hashes, the intended read/unread action, and an ordering identifier. Unsent read→undo cancels the pending read; undo during an in-flight read sends unread afterward. Failed writes remain retryable; a later read supersedes a failed unread for that same article. Storage failures prevent a new offline read from being committed accidentally. Cache writes are serialized, and disconnect cleanup follows outstanding saves so an older save cannot restore private data. NewsBlur tokens remain in the existing device-local OAuth store and are attached only to direct NewsBlur requests.

The service worker saves only image requests explicitly approved by the current unread/undo pool. App icons keep priority in the offline shell cache (v24.1). Approved image lists survive worker restarts, requests omit credentials, and images are evicted when their articles leave that pool. This cache is separate from app-shell versions. Background warming avoids decoding the same saved images repeatedly. Images from publishers that cannot be fetched or stored are best-effort; no authentication/API responses or arbitrary navigations are cached.

Validation covers the cap/order, muted/trained-hidden exclusions, complete-window reconciliation, IndexedDB save/reopen/clear transactions, saved full bodies, cold offline launch without API requests, background refill, five-second retention, queued writes across reload, undo/write races, storage failures, and offline image hits/eviction across worker restarts. Runtime code has no new third-party dependency.

On iPhone:

1. Open online and wait for Settings → Offline reading to report the saved bodies (up to 50). Leave the app open while downloads finish.
2. Enable Airplane Mode, close/reopen the Home Screen app, then read several saved articles. Confirm native scrolling and the next-card reveal work. Mark one read, undo within five seconds, and confirm its text/position return; then read another and let undo expire.
3. Reload while still offline: consumed stories should remain removed and queued changes should remain listed. Reconnect and confirm those changes reach NewsBlur before refill.
4. While this app is closed, mark its oldest story read in NewsBlur or another reader. Reopen online and confirm reconciliation removes it and saves the next oldest article.
5. Compare folders, muted feeds, and training filters; the persistent global pool stays at 50. Test a failed image, an interrupted text download, and an app update during downloads. Disconnect and verify saved account articles and queued changes disappear.


## v25: feed completion and pull-up navigation

After the last visible unread story in a folder or feed is marked read, the entire deck and article action footer disappear. A card-free “Feed read” screen says “Swipe up to move to the next feed” and names the next destination. Its circular upward-arrow indicator grows from hollow to filled at the existing 108-pixel action threshold. Only release commits navigation; short pulls, retreats, interruptions, and horizontal drags do not change scope. The indicator can also be tapped for accessible navigation. Navigation never marks another article read.

Folders advance to the next unread folder in the dropdown's alphabetical/nested order, wrapping when needed; if no unread folders remain, an unread individual feed is used. Individual feeds advance through unread feeds in alphabetical order. Empty and muted targets are skipped. When nothing remains, the instruction becomes “No unread feeds remain” and the indicator is hidden. All Unread completion says “All feeds read”. Undo still restores the final article and its deck during the toast window; moving to another scope ends that previous undo window.

A confirmed zero-count scope stays completed during background checks and unrelated refill failures, rather than showing an error card. Genuine loading/API errors for a scope with unread stories still use the existing error state and Settings connection status. New unread counts restore the normal loading/story UI. Temporary return-animation cards are cleared on completion. App-update progress keeps its existing priority.

Tests cover zero-count completion despite refill failure, last-article undo, indicator threshold/retreat, horizontal cancellation, tap navigation, picker order/wrapping/muting, and unchanged unread counts when advancing. The account-free browser check confirmed the empty screen and actual short/full pull-up gestures. On iPhone, finish a one-story folder, try a short upward pull and a full pull, verify the next destination, then repeat with undo, an offline read, an API failure, and the final unread feed.


## v26: stack cleared and the next stack rising from below

The completion heading now says “Stack cleared”, including All Unread completion. As the final article is reached, the reader prepares the next unread folder/feed's first articles from samples, the offline library, or NewsBlur. On the cleared screen, their article card and angled backing papers rise from the bottom one-for-one with an upward pull until they reach the deck's resting position. The hollow-to-filled arrow threshold remains. Releasing past the threshold transfers the prepared article nodes into the active deck and continues upward from that same position in a 320 ms settle, with no fade or bounce. A short pull slides the preview back down and keeps the current scope. Tapping the arrow also brings the new stack up from below.

The preview is inert, clipped to the viewport, and preserves normal article typography and level text. Destination geometry is measured once at gesture start, keeping the movement loop to transforms. New gestures and app activation wait for the short entrance; manual scope changes cancel it cleanly. Reduce Motion skips the preview movement/entrance. Update detection cancels prefetching, and account/sample resets clear preview content. If the next scope is not yet cached or available, the normal loading/offline state is used while its content arrives. Navigation still never marks another story read.

Checks cover finger tracking, release-position continuity, prepared-node reuse, cancellation, reduced-motion/no-animation fallbacks, and preview cleanup. The browser sample check verified the renamed heading, rising papers and article text, and successful pull-up navigation. On iPhone, finish a one-story folder; compare short and long pulls, retreat below the threshold, tap the arrow, and repeat with cached versus uncached next folders and Reduce Motion. Confirm the next article settles into the same deck position and normal swiping resumes.


## v27: installed-update dot and faster aligned mini cards

A blue dot on About indicates that a newer version has launched since the previous recorded version. Opening About acknowledges it and removes the dot; an unacknowledged dot survives later launches. A device-local `fieldnotes.releaseNotice` record stores only the version and acknowledgement boolean. Fresh installs establish a baseline without a dot; already-installed readers can establish their first receipt on upgrade. The accessible button label also announces the installed version change, and the existing rotating arrow continues to show an update in progress. Storage restrictions do not block normal app use.

Return tidying now finishes within 1.3 seconds instead of 2.5. Each mini card begins moving after a shorter hold, clears the article more quickly, and slips behind the deck as before. Rotation is applied to the entire mini card, so the title and author follow its paper angle throughout travel. Different cards retain their own angles; the real article text and active deck remain unchanged. The 15-minute gate, one-hour extra scatter, Debug override, Reduce Motion behavior, and immediate gesture dismissal remain.

Tests cover new/same-version receipts, acknowledgement persistence, first installation, existing-install migration, unavailable storage, faster timing, shared text/paper rotation, layering, and cleanup. The account-free browser check confirmed the blue dot and its acknowledgement, rotated title/author text, and complete removal of the quick return scene. On iPhone, update/relaunch and open About to clear the dot, then enable the return Debug switch and leave/return to compare the quicker motion and aligned mini-card titles.

## v28: linger before tidying

Scattered return cards stay in their initial positions for an additional 500 ms before the existing movement begins. Each card retains its 900 ms travel, the 400 ms stagger span, whole-card rotation, and layer-switch timing relative to travel. The scene now completes within 1.8 seconds. Touching or scrolling still dismisses it immediately, and Reduce Motion remains respected.

## v29: protect the home-bar edge

A fixed bottom strip reserves the iPhone safe-area inset plus 12 px (at least 28 px on other screens) for native system gestures. It has no action handlers and uses the current page background. Article and cleared-stack swipes also reject starts inside its measured bounds, even if an event reaches their surface. Starting there and dragging into the article cannot arm an action. Drags that start above it keep their full travel range. Bottom page padding and the undo toast clear the protected strip.

On iPhone Home Screen, scroll to an article end and swipe from the home bar to leave the app: it must stay unread and in place on return. Repeat with a cleared stack and confirm it does not change folders. Begin a pull just above the strip to verify marking read and folder navigation still work, and verify the undo toast is fully tappable above the strip. Tests cover touch/pointer starts, boundary coordinates, leaving the guard, valid pulls just above it, and drags crossing into it.

## v30: invisible home-bar protection

The fixed home-bar touch shield is transparent, so cards and the rest of the interface remain visible to the bottom edge. The extra page padding introduced for the shield is removed, restoring the previous page spacing. Hit testing and swipe-start rejection remain enabled: touches in the protected area cannot activate the content beneath it, and native system gestures retain their normal handling. The undo toast remains above the protected area so it is tappable.

## v31: estimated reading time

Article cards show a quiet `~N min read` estimate in the upper-right corner above the title. It uses the sanitized article body at approximately 225 words per minute, rounded up with a one-minute minimum; textless bodies omit the label. The estimate updates when extracted full text arrives and is included on preloaded cards, folder previews, and restored cards. No extra network request or account data is required.

## v32: Green and lire palettes

Settings → Appearance now separates Theme (Green or lire) from Light / Dark / Follow system. Green remains the default and existing appearance-mode choices carry over. lire uses softly tinted white paper with charcoal text in light mode and neutral charcoal surfaces with pale gray text in dark mode, following the supplied references. Cards, backing papers, pickers, settings, popovers, undo toast, focus rings, and swipe-action glows all use the selected palette; update and connection dots retain their status colors. Safari's theme-color follows the selected palette and mode. Theme preferences are saved only on this device.

## v33: wider articles and adjustable reading width

The default card stack and text area are slightly wider. Settings → Reading layout → Article width offers a live Narrower / Wider slider, saved only on this device. It adjusts the stack's page gutters and inner text inset together; desktop reading width also scales. The active card, preloaded story, folder preview, and reading-time label share the same insets. On a 390 px phone the default text area grows from about 304 px to 328 px, with a roughly 294–346 px slider range. Existing font, spacing, and theme choices carry over.

Settings opens with focus on its heading, avoiding an automatic highlighted close button. Tab navigation still reaches the close button and keeps its keyboard focus indicator. Check the slider at both ends on iPhone, close Settings, compare the current and underneath card during a drag, and reload to verify the saved width.

## v34: simpler article details

The title returns to its original top spacing. Reading time now appears in the details beneath the publication date, without the approximation symbol. Known author and feed title share the first details line; missing, blank, or explicit unknown-author placeholders are omitted. Dates and reading time each occupy their own line when available. This applies to active articles and previews, with extracted-text reading estimates still updating in place. Decorative mini cards also omit unknown-author placeholders.

## v35: steady footer swipe highlights

Mark read and Share now use identical dedicated glow layers under their labels and icons, rather than negatively stacked blurred pseudo-elements. The ready state changes only when the drag crosses or retreats below its threshold, so holding a qualifying drag keeps the glow steady; cancelling clears it without taking an action. The swipe-down instruction is removed entirely. Pulling down at the top still sends the card to the bottom, with the same drag bubble and release behavior.

## v36: compact publication dates

Publication dates use abbreviated month names (for example, Nov 24, 2026). Only articles published today or yesterday include the time. Recency follows the device's local calendar, including month/year transitions and daylight-saving changes. Date labels are refreshed on return and during the existing two-minute foreground check, without replacing article content.

## v37: relative publication dates

Article details now begin the publication label with a relative date, followed by a bullet and the actual abbreviated date, for example `Two weeks ago • Nov 12, 2026`. Today and Yesterday retain their publication time. Longer intervals use approximate weeks, months, and years; relative labels follow the device locale, with small numbers spelled out in English. Existing foreground date-label updates keep these labels current without replacing the article.

## v38: right-edge open and simpler newsletter bylines

Swipe inward from the rightmost 24 px while viewing an article, then release past the normal threshold to open it. This edge gesture is separate from the ordinary left/share and right/mark-read swipes. The hollow Open article prompt fills at the threshold; retreating, short pulls, cancellation, vertical scrolling, and protected home-bar starts do not open anything. Opening preserves the unread state, stack, and scroll position. A small ↗ link beside the feed title is also available if iOS intercepts the edge gesture.

Feed articles open their original web URL. Newsletters use NewsBlur's newsletter story permalink, identified from its documented `is_newsletter` metadata, newsletter feed-address format, or story permalink. Newsletter sender names are omitted. Other bylines omit an author when that full name already appears in the feed title, ignoring case and punctuation, while avoiding partial-word matches. Offline metadata retains only a newsletter boolean, without storing the newsletter email address.

A web app cannot instantiate native `SFSafariViewController` or force a particular browser. The gesture and fallback link request the normal iOS browser handoff with no opener, referrer, OAuth token, or credentials in the URL. iOS decides whether it appears as a browser sheet or opens the user's browser. On iPhone, compare a center-origin share swipe with an edge-origin open, cancel below threshold, scroll vertically at the edge, open both a feed and newsletter, then return and confirm the same unread story and reading position. Newsletter permalink behavior follows [NewsBlur's source](https://github.com/samuelclay/NewsBlur/blob/main/apps/newsletters/models.py) and [feed metadata](https://github.com/samuelclay/NewsBlur/blob/main/apps/rss_feeds/models.py).

Publishing uses GitHub Pages' existing built-in `pages build and deployment` workflow for the main branch. The repository's `Validate iPhone web app` workflow runs tests on pushes and pull requests; it does not create a second Pages deployment. This avoids redundant publishing attempts and removes the custom artifact-discovery/deployment path.

## v39: text selection takes priority over swipes

Creating or extending a text highlight cancels an in-progress card gesture, resets its visual feedback, and prevents release from taking an action. Touches or pointer drags beginning inside an existing selection, including a small buffer around iOS selection handles, stay with native text selection. Clearing that selection mid-touch does not turn the same touch into a swipe: start a fresh gesture after deselecting, or begin outside the highlighted area. An unchanged selection elsewhere does not block a normal swipe.

The shared gesture guard also applies to right-edge opening and cleared-stack navigation. Selection changes are checked during movement and again before release, and native context menus or selected-text drag operations cancel without being prevented. On iPhone, long-press a word, extend both handles horizontally and vertically, drag selected text, and release past each swipe threshold: there must be no read/share/defer/open action. Then try a swipe from blank card space outside the selection, and a new swipe after deselecting.

Article titles now open their article URL (or NewsBlur newsletter permalink); feed titles open the supplied feed homepage when available. The separate ↗ fallback link is removed. Missing or unsafe homepage URLs leave a plain feed title, and opening links does not mark the article read. Homepage metadata survives offline reload, so these links remain available without fetching account metadata again.

## v40: steady viewport and circular open feedback

The root document now locks horizontal overflow and horizontal overscroll, with body-level clipping for transformed card edges. Page-level touch handling allows native vertical scrolling and deliberate pinch zoom, while disabling automatic double-tap zoom; text-size adjustment is fixed at 100% to avoid automatic text inflation. The initial viewport remains device-width at scale 1, without restricting the user's maximum zoom.

Right-edge opening now uses a 62 px circular external-link icon, matching the other action bubbles. Its small inward slide and growth remain entirely within the viewport, including before the threshold, rather than translating a wider text pill past the right edge. Card travel distances remain unrestricted. On iPhone, launch at normal scale, try short and long card drags in every direction and the right-edge open gesture, then scroll vertically; the document itself should not shift sideways. Repeat at both article-width extremes and after opening Settings. Deliberate pinch zoom remains available.

## v41: tap outside to dismiss selection

A stationary tap outside an existing text highlight now explicitly clears the selection on release. This handles Safari retaining highlights when the reader's gesture recognizer resets after a tap. The observer is passive and never prevents native events: starting inside a highlight or its handles, dragging, scrolling, creating or changing a highlight, opening a context menu, selected-text dragging, and interrupted gestures keep their normal behavior. An outside swipe may still act on the card; moving out and back is not treated as a tap. The protected home-bar strip and editable fields are excluded.

On iPhone, highlight a word and tap blank article padding or unselected text outside the handle buffer: the highlight should clear without moving or marking the story. Repeat near a handle, after dragging a handle, after scrolling, and after an interrupted touch. Verify normal outside-selection swipes and article/feed title links still work.

## v42: upcoming-only return cards and consistent edge opening

Return tidying excludes the currently displayed article and uses up to eight other articles from the current queue. A one-item folder does not play the effect, including with the Debug override. The real front card remains in place.

Right-edge opening may now start over linked article content and in the reading area below a short card. Ordinary link taps, native vertical scrolling, text-selection protection, and the home-bar guard remain intact; a horizontal edge drag suppresses its synthetic link click to avoid opening both destinations. The circular indicator anchors at the starting thumb height using the same clamping as the other horizontal swipe indicators. Opening still happens only on release and leaves the story unread.

## v43: swipe from linked card content

Horizontal card swipes can start on the article title, feed name, and body links, as well as plain text and blank card space. Stationary taps still open the appropriate link. A recognized card drag suppresses the subsequent synthetic link click, including a drag released below the action threshold, so moving a card does not also navigate. Native link dragging is prevented only during a card gesture with no selected text.

Vertical movement away from the article boundaries remains native page scrolling. Existing top/bottom pull actions, right-edge opening, selection-handle protection, and outside-tap deselection are preserved. Verify title taps versus left/right title drags, scrolling over title and body links, retreating below threshold, and long-press text selection on iPhone.

## v44: use the working title-link browser handoff

The right-edge release now activates the current article's actual title anchor synchronously, rather than calling `window.open`. This uses the same URL, target, and opener/referrer protection as the working title tap. The normal cancellation paths still never open a link or mark anything read.

Because iOS may reject automatic opening after a drag, the circular open icon is also a real link: if no browser opens, it remains tappable instead of disappearing silently. Browser handoff, leaving the page, or tapping elsewhere dismisses it. It remains keyboard accessible while awaiting a tap, and uses the same feed/newsletter destination. Verify an edge release on iPhone, compare with a title tap, and, if Safari requires direct activation, tap the retained circle. The story and reading position remain unchanged.

## v45: restore native title taps and avoid popup-dependent opening

Link touches now remain fully native until movement clearly becomes a drag. Small finger movement no longer calls `preventDefault` at an article boundary, and mouse/pen pointer capture is deferred for links so a normal click reaches the title anchor. Card swipes over linked text, vertical scrolling, and selection protection remain available.

The edge action now follows the article URL directly with top-level navigation instead of `window.open` or a synthetic title click. This avoids popup activation requirements after a swipe. The reading position and current story are saved only in device-local session storage before leaving; a normal browser Back can return to the reader. iOS controls whether an out-of-scope destination appears in its browser view or navigates the current view. The circular animation is unchanged, and the icon is itself a native link if navigation is rejected. Test native title taps with slight finger movement, title drags, and edge release on the iPhone.

## v46: clean navigation and browser returns

Article titles, feed homepages, article-body links, and edge opening now use the same current browsing context. Native link taps remain native; they no longer create an additional browser window. Reading state is saved locally before following a link.

Leaving, losing visibility, and browser `pageshow` reset gesture tracking, click suppression, pointer capture, pending selection dismissal, drag transforms, action glows, open feedback, and folder-entry previews. This reset preserves the article DOM, scroll position, unread queue, credentials, and in-flight read/undo writes. When Back restores a live cached page, the one-use navigation marker is consumed so it cannot affect a later reload. Long-away return tidying remains eligible after the gesture reset.

Verify the exact round trip on iPhone: edge open → Back → title tap → Back, then scroll vertically and swipe the card. Repeat several times, including a cancelled drag before leaving, a selected word, and a feed homepage link. Every return should leave the same unread story in place with no held-card styles or stray open bubble.

## v47: direct title/feed taps and fill-to-open

A short tap on the article title or linked feed name now follows its URL directly from touch/pointer release, using the same navigation method as edge opening. It does not depend on Safari producing a later compatibility click after returning to the reader. Keyboard/click activation uses that path too, with duplicate navigation suppressed. Swipes, long presses, text selection, and Back-state cleanup remain distinct.

The right-edge action now opens immediately when the circular indicator reaches its threshold; releasing is no longer required. Retreating after the fill does not undo an opening. A short drag that never fills the circle still cancels. One gesture opens at most once, even if it crosses the threshold repeatedly.

## v48: filled edge indicator before opening

Filling the right-edge circle commits the opening, then holds the filled icon at the swipe height for 500 ms before following the article URL. Lifting or retreating during that pause keeps the completed state visible. Ordinary title/feed taps remain immediate. Leaving the page or dismissing with Escape cancels any pending opening, so it cannot fire after returning.

## v49: local reading-position memory

Leaving the app saves the current article, folder and scroll position on this device. Returning resumes that article; positions in the first screenful reopen at the top. The bookmark also survives a reload or iOS discarding the app. A cached article can resume offline; online startup checks NewsBlur and drops the bookmark if that article was read elsewhere or is no longer eligible. Disconnecting clears the bookmark. No reading-position data is sent to a server. Deferred deck order still resets on reload.

On iPhone, scroll beyond the first screenful of a long story, switch apps, and return. Repeat after force-closing/reopening the Home Screen app, and offline after caching the article. Repeat near the top: it should reopen at the beginning. Check that a late-loading image does not lose your saved place and that touching/scrolling stops any pending restoration. Mark the saved story read in another reader, then relaunch online and confirm it leaves the stack after sync.

## v50: title boundary pulls

Linked article titles now reserve eligible vertical boundary pulls on the first small touch move, before Safari can commit to scrolling the page. The title's tap tolerance no longer delays that decision. Downward title drags at the top send the card to the bottom on threshold release; upward drags at the article end mark it read. Vertical scrolling elsewhere remains native, and short title taps, text selection and long presses retain their existing handling.

On iPhone, start a slow downward drag directly on title text at the top of a story. The card should follow your thumb without moving the page. Release short to snap back, and beyond the threshold to defer it. Verify a title tap still opens the article, a long press still selects text, and an upward drag at the beginning of a long article still scrolls normally.

## v51: unread stack total and sync indicator

The toolbar shows the selected folder/feed's unread total at the same size as its title, with “in stack” below. It reflects NewsBlur's filtered unread count, independent of loaded stories or offline downloads. The closed picker shows only its name; its native menu retains counts and nested folder indentation. The settings cog stays yellow while NewsBlur sync is running, incomplete or has queued read changes, and clears after a successful sync. Offline download counts/errors alone do not drive that indicator; offline details remain in Settings.

## v52: larger, simpler stack toolbar

The list title and unread total use larger matching type (28px on phones). The chevron sits beside the title, the count moves slightly inward, and the daily ritual eyebrow is removed. Long list names still truncate to preserve room for the unread count; the menu stays native.

## Raindrop reading and two-way sync (v134)

In **Settings → Connected Apps → Raindrop.io**, open [Raindrop Integrations](https://app.raindrop.io/settings/integrations), create a personal application and copy its **Test token**. Enter only that token in On Deck, connect, choose a collection, optionally include subcollections, and choose **Sync collection**. The personal-token path needs no backend, client secret, callback URL, or native app. Raindrop's normal OAuth flow still requires a client secret and is not used here.

The token and minimal account/collection settings are stored in device-local localStorage, separately from NewsBlur and outside settings backups. It goes only to the fixed `https://api.raindrop.io` origin, in an Authorization header. Requests use GET for account/collection sync and PUT only to move a marked-read or undone bookmark. They omit cookies/referrers, disallow redirects, bypass HTTP caches, and time out after 20 seconds. Root and nested collections are listed alphabetically by full path; Unsorted is available, while All and Trash are not offered. The token may grant broader account access than the selected folder; selection limits this app's bookmark requests, not the token's provider permissions.

Each sync retrieves the selected collection's bookmark metadata oldest saved first, following 50-item pages and deduplicating IDs. Requests are spaced during multi-page downloads to respect the provider rate limit. After the full download succeeds, the list replaces the last snapshot in a separate IndexedDB database (`ondeck-raindrop`). Titles, links, excerpts, tags and save dates are retained for offline browsing. Settings expands **Saved bookmarks** to display 50 at a time with **Show more bookmarks**. New syncs reconcile removed and edited bookmarks. Errors, rate limits and cancellation preserve the last successful snapshot for that selection. Changing selection clears the old snapshot. Expired authorization clears local access and saved bookmarks; disconnect cancels requests and removes both credentials and cached bookmarks. An incomplete operation cannot restore access after disconnect or replace a newly selected collection.

Choose **Read collection** or select the collection under **Raindrop** in the main stack picker. Nested collections appear indented beneath it with their own article counts; choosing a folder filters the local deck to that folder and its descendants. The parent view includes the whole synced collection. Choosing an unsynced child while online enables Include subcollections and syncs the selected tree. Offline, the last downloaded folders remain readable. The chosen nested view is remembered on this device. Automatic sync refreshes collection names and hierarchy as well as bookmarks. Each article shows its actual collection path (for example, `Reading / Essays`) where an RSS feed title normally appears. **Mark read moves the bookmark to Raindrop Trash by default**, as requested. Settings can select a different destination outside the synced folder tree. Undo moves it back to its exact original collection. A failed provider request keeps the current card. Read moves and Undo require internet access; there is no offline mutation queue. Sync pulls additions, edits and removals from Raindrop and preserves locally extracted bodies for unchanged URLs. Returning a bookmark to the reading collection makes it available again on sync.

Defuddle 0.19.13 and the inert LinkeDOM DOM adapter are bundled locally. Extraction uses synchronous parsing with async/network fallbacks disabled. This replaces Mozilla Readability. No AI, external extraction service, runtime CDN, Pro subscription or backend is required. The reader tries a direct public HTTPS publisher request, omitting cookies, referrers and account tokens. Publisher requests follow ordinary redirects, then validate the final public HTTPS URL and resolve article links against it. This succeeds only when that site permits browser cross-origin access. After collection sync or restoring saved bookmarks, On Deck downloads missing article text in the background with two workers while the app is open. The visible reader shares in-flight requests with the queue. Successful extraction is sanitized through the existing renderer and stored with the bookmark in IndexedDB for offline reading. Settings shows the number of articles saved offline. Failed downloads persist a failure marker, and the card says **Could not be saved offline. Open in browser to read.** with an **Open in browser** link. A later metadata sync retries unsaved articles. Publisher HTML is limited to 2 MB and requests time out after 15 seconds. There are no manual fetch or HTML import controls. Previously saved article bodies remain readable while the background downloader refreshes them with Defuddle. A failed refresh keeps the existing offline body. Successfully refreshed articles are tagged with the parser version so they are not repeatedly downloaded. See [vendor provenance and licenses](public/vendor/README.md).

A browser-only PWA cannot inspect another Safari tab or bypass publisher CORS. Dynamic, paywalled, PDF, non-HTTPS and CORS-blocked pages can need the original browser. Redirect support does not override a publisher’s CORS policy. This does not download Raindrop Pro permanent copies. Raindrop syncs the chosen collection automatically on launch, after a visible return when more than 15 seconds have passed, every two minutes while visible, and when the connection returns—the same refresh cadence as NewsBlur. This works even while reading an RSS stack and without a NewsBlur login. The providers keep independent refresh times. In-flight work, gestures, offline mode, and app updates prevent overlapping automatic requests; manual Sync collection remains available. Cached bookmarks appear first, and successful syncs trigger background article downloads. There is no promise of continuous sync while iOS suspends the web app. App updates defer while a Raindrop operation or article download is active. Stop sync, changing selection, and disconnect abort publisher downloads; late responses cannot restore removed bookmarks or overwrite a different account/collection.

The service worker caches the new app modules but excludes authenticated API requests. Disconnect clears this app's saved token; revoke the token in Raindrop Integrations if you also want to invalidate it at the provider. Browser/OS storage and backups remain under the user's device controls.

Validation uses mock tokens and covers fixed destinations and request privacy, authentication, nested collection choices, pagination/deduplication, snapshot reconciliation, cancellation and account/collection isolation, provider errors, storage failure, safe bookmark rendering, and the existing NewsBlur reader checks. Actual personal-account authentication still needs a token entered on your device. Raindrop's unauthenticated CORS preflight from the Pages origin was verified to return HTTP 204 allowing Authorization and GET/PUT.

References: [CORS](https://developer.raindrop.io/#cross-origin-resource-sharing), [personal Test token](https://developer.raindrop.io/v1/authentication/token), [collections](https://developer.raindrop.io/v1/collections/methods), [bookmark pagination](https://developer.raindrop.io/v1/raindrops/multiple).
