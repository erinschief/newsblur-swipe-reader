# iPhone swipe and NewsBlur login investigation

Historical v2/v3 findings. v4 replaces password/cookie sign-in with a prepared OAuth PKCE flow; provider registration and end-to-end verification are still required. See the current README and `public/oauth-setup.html`.

## Swipe: application bug, with a touch-specific event sequence

The old code starts a pointer gesture on the article, but waits until horizontal movement to call `article.setPointerCapture()`. Touch pointerdown can implicitly capture to a descendant such as the paragraph being touched. Moving capture to the article emits `lostpointercapture` on that descendant. The event bubbles; the old article listener unconditionally erased the active gesture. A mouse-only or pure direction-function test does not exercise that failure. This is a concrete defect that explains touch gestures stopping; the exact events on the reporting iPhone were not remotely recorded.

The fix uses Touch Events for finger gestures, with a non-passive touchmove listener. Only a confirmed horizontal gesture calls preventDefault. Vertical movement remains native; small ambiguous initial movement waits for a clear direction rather than immediately locking vertical. Mouse/pen input keeps pointer capture, taken at pointerdown; capture-loss handling ignores descendant events. Duplicate touch pointer events are ignored. Touchcancel, second fingers, sub-threshold release, and movement back below threshold cancel without committing. Share is called synchronously from release to retain user activation.

`test/gestures.test.js` exercises these event sequences, including bubbled descendant capture loss, touch/pen/mouse, native scroll cancellation rules, and multi-touch. These are event-handler regression tests, not physical Safari or frame-rate measurements.

### Retest the installed app

1. Open the installed app online and wait for **Update app**, then tap it. If absent, fully close/reopen online and wait a few seconds. The install status must include **v3 · swipe & glow**; otherwise an older service-worker version is still running. Deleting/reinstalling the icon is not the first fix.
2. Using samples, begin on article text away from links, controls, and the screen edge. Drag horizontally: the card should follow your finger; right shows a check, left a share symbol. Release below 108 CSS px or drag back below it: snap back without advancing.
3. Release right over threshold: advance once. Release left: open the native share sheet. Cancel: keep article and scroll position. Complete sharing: advance only after Safari reports successful handoff.
4. From halfway down the long article, scroll vertically and diagonally, then repeat horizontal gestures. Confirm native vertical scrolling, preserved position after cancellation, and no accidental read. Pinch zoom or interrupt a gesture: no action.
5. If still broken, report the iOS version, whether status says v3, whether the card moves at all, and whether the Mark read/Share buttons work. This separates event delivery from action completion.

## Authentication: cookie architecture conflicts with Safari privacy policy

On 2026-11-22 we inspected NewsBlur's current public source and live unauthenticated headers:

- `apps/api/views.py:login` authenticates username/password with Django `login_user` and returns `{code: 1}`. It does **not** return a bearer token. Authentication of later requests depends on a `newsblur_sessionid` cookie.
- `newsblur_web/settings.py` sets the cookie domain to `.newsblur.com`; our page is on `erinschief.github.io`. It configures OAuth middleware as well as cookie sessions.
- A live request from origin `https://erinschief.github.io` to `/reader/feeds?flat=true&update_counts=false` without a cookie returned 403. It included `Access-Control-Allow-Origin: https://erinschief.github.io` and `Access-Control-Allow-Credentials: true`. Therefore the origin is permitted by CORS; CORS permission does not override browser cookie policy.
- The normal feeds endpoint can return demo feeds without authentication, so it cannot prove login. The flat endpoint is an intentional authentication check.
- WebKit documents full third-party-cookie blocking by default. `credentials: include` asks to use cookies but cannot force Safari to accept or send them. A Home Screen installation does not make NewsBlur same-site with GitHub Pages. Signing in in a separate tab is not a reliable fix; cookie/storage sharing between Safari and installed web apps also varies by iOS version.

The observed error means the authentication probe returned 401/403. It does not, by itself, prove which cookie was rejected or that the password was correct. The revised UI distinguishes login rejection from a successful login response followed by a missing authenticated session. No real credentials were used in this investigation, and there is no device network trace. Other HTTP 403 responses are no longer labelled automatically as a blocked-cookie session.

### Compatible fixes

**Recommended: OAuth authorization code + PKCE for a registered public browser client.** Login happens first-party on NewsBlur; only a device-held bearer token is sent directly to NewsBlur's APIs in an Authorization header, with cookies omitted. Persist tokens only on this device and clear/revoke on disconnect. A static browser app must not embed a confidential client secret. The return flow must be designed for installed-iOS context continuity and to keep usable credentials away from the hosting server; prefer a supported fragment response/relay, and verify NewsBlur's response-mode support before choosing it. Query callbacks expose the one-time authorization code to the static host even though PKCE limits its usefulness without the device verifier.

NewsBlur has `/oauth/authorize` and `/oauth/token`, PKCE-related provider configuration, bearer-token middleware, and read/write scopes. Live OPTIONS preflights permitted the Authorization header for reader calls and form-encoded token exchange from our origin. This supports the OAuth direction, but is **not** an end-to-end account test. An application client ID/redirect registration is still required; public-client support and callback behavior must be verified with that registration. The app does not yet implement OAuth. NewsBlur's MCP discovery advertises `/mcp/…` and confidential-client authentication methods; it is not evidence that dynamic registration there is suitable for this static PWA. Do not borrow an existing native extension's client ID or commit client secrets.

**Alternative: a native iPhone app with native networking and local secure credential storage.** Merely wrapping the existing site in WKWebView will not necessarily solve third-party cookies; the authentication/network transport needs to be native.

A server-side cookie proxy would work around browser cookie policy but would send credentials/session tokens through that server, contrary to the user's requirement. It has not been restored. Reinstalling, making the repo public, changing service-worker caches, adding CORS headers, or adding `credentials: include` will not fix this architecture. Disabling Safari's privacy protection is not the proposed solution. Storage Access API support would need appropriate NewsBlur-origin cooperation; it is not something this GitHub-hosted app can grant itself.

## Sources

- https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
- https://webkit.org/tracking-prevention/
- https://www.w3.org/TR/pointerevents3/#implicit-pointer-capture
- https://github.com/samuelclay/NewsBlur/blob/master/apps/api/views.py
- https://github.com/samuelclay/NewsBlur/blob/master/newsblur_web/settings.py
- https://github.com/samuelclay/NewsBlur/blob/master/apps/oauth/urls.py
- https://github.com/samuelclay/NewsBlur/blob/master/apps/mcp/validators.py
- https://www.newsblur.com/.well-known/oauth-authorization-server
