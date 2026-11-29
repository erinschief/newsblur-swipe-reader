# Instapaper sign-in and backend setup

On Deck now implements Instapaper's OAuth 2 authorization code flow. NewsBlur's external sign-in and iPhone return-code experience remain intact and provide the UI pattern. Instapaper uses a separate application, backend, callback, and device session.

## Deployment prerequisite

The live reader is on GitHub Pages, which cannot run this backend. No external backend hosting or Instapaper client credentials were available during implementation. The implementation is ready for a single Node 24 process on hosting with a private persistent disk. A Dockerfile is included; no runtime npm dependencies are needed. Do not deploy multiple instances against this file store. A multi-instance deployment needs a transactional database adapter.

Keep the existing Pages reader. Deploy this repository's Node server as the connection backend, then configure the Pages frontend with its HTTPS origin. Alternatively the same Node server can serve the entire reader; set the app URL to that server's root. Moving the reader to a new origin will require reconnecting NewsBlur and will not automatically migrate device-local stories or preferences, so keeping Pages is preferable.

## Private server configuration

Set these variables in the hosting provider's private environment settings (names only are in `.env.example`):

- `INSTAPAPER_CLIENT_ID`: the Instapaper application's client ID / consumer key.
- `INSTAPAPER_CLIENT_SECRET`: its client secret / consumer secret. Never put it in frontend files, repository settings backups, or chat.
- `INSTAPAPER_BACKEND_ORIGIN`: the backend's exact HTTPS origin, without a path or trailing slash.
- `INSTAPAPER_APP_URL`: `https://erinschief.github.io/newsblur-swipe-reader/public/` for the existing reader. Include the trailing slash. This is the fixed frontend return destination, not Instapaper's registered callback.
- `INSTAPAPER_STORE_PATH`: a file on a private persistent disk, outside `public/`, e.g. `/private-data/instapaper.enc`. The Node process must own and be able to write this directory.
- `INSTAPAPER_STORE_KEY`: a base64-encoded random 32-byte encryption key. Generate it privately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Preserve this key across deployments. Losing it makes stored sessions unreadable; changing it requires removing the old store and reconnecting.
- `HOST=0.0.0.0`, and the hosting provider's `PORT`.

The server reads actual environment variables, not `.env` automatically. Run `npm start`. A missing configuration fails closed and reports setup is needed. The encrypted disk must survive redeploys. Restrict hosting log access: OAuth callback query URLs include a short-lived provider code, and authorization headers must not be logged by the hosting proxy.

## Instapaper application configuration

After the backend has an assigned hostname, add this exact URI in Instapaper Applications → your application → callback URIs:

```
https://YOUR-BACKEND-HOST/api/instapaper/callback
```

Use the backend hostname, not the GitHub Pages frontend callback file. Owner Only mode supports the account that registered the application. Approval is needed only to authorize other people's accounts. No personal access token needs to be pasted into the reader.

## Connect the Pages frontend

From the repository root run:

```
node scripts/configure-instapaper.mjs https://YOUR-BACKEND-HOST
```

This writes only the public origin into `public/instapaper-config.js` and adds the exact origin to the reader/callback/server CSPs. It does not read or write credentials. Commit those changes, bump the service-worker version when shipping a later release, and publish Pages. A reader served by the Node backend itself gets its origin dynamically from the server environment; no public configuration file edit is needed for that arrangement.

Then open Settings → Connected Apps → Instapaper → Connect Instapaper. Sign in and approve on Instapaper's own site. The normal browser callback completes automatically. If Safari returns to a separate storage context from the installed iPhone app, choose Copy return code, reopen On Deck, and paste it under Returning from Safari? → Complete Instapaper sign-in. Check connection & pull bookmarks retrieves the Home count and five most recent titles. This release does not change the main NewsBlur reading queue or mark Instapaper bookmarks read.

## How the flow works

1. On Deck creates a random device verifier and local state, keeping both in device storage. Only its SHA-256 challenge and state go to the backend. This is a proof for the backend handoff; it does not claim Instapaper supports PKCE.
2. The backend stores a separate random provider state with a ten-minute expiry and returns the fixed Instapaper authorization URL. The provider callback URI is fixed in server configuration.
3. The backend consumes provider state once, exchanges the provider code using its client secret, and encrypts the token on disk. An unpredictable one-time handoff code goes to the fixed frontend callback in a URL fragment. Instapaper access tokens never go to browser code or URLs.
4. The original app validates its state and redeems the handoff using the device verifier. Redemption is atomic and one-time; guessing the wrong verifier does not consume a valid code. A separate opaque backend session is returned to the device and remembered locally. It is not an Instapaper token, but it authorizes access through the backend, so treat device website storage as private.
5. Requests use the backend session in an Authorization header, omit cookies and referrers, and bypass caches. CORS permits only the configured reader origin. The only upstream data route is a fixed read-only bookmark query. There is no generic proxy, arbitrary redirect, or client-selected upstream URL.
6. Disconnect immediately clears device access and asks the backend to delete its encrypted session/token. If offline, the app explains that deletion was not confirmed. The provider grant is not claimed revoked; it can be revoked in Instapaper Applications. Backend sessions expire after 90 days, while pending and handoff records expire after ten minutes and are purged on store operations.

The encrypted file store serializes changes and replaces files atomically, using AES-256-GCM and mode 0600 for files, 0700 for newly created parent directories. It never serves the file publicly. Backups need the same encryption key. No tokens or session data are included in settings backup, service-worker caches, source, or test fixtures with real credentials.

## Verification

`npm test` covers the full authorization/callback/exchange/pull/disconnect flow against a mocked Instapaper provider and actual localhost HTTP server; encrypted store persistence across backend recreation; replay/expiry/state/origin checks; wrong-device redemption; provider revocation; storage errors; safe title rendering; and the existing reader tests. No real Instapaper credentials were used. A live grant, hosted proxy configuration, and installed-iPhone Safari handoff require verification after hosting and application setup.

Provider references: https://www.instapaper.com/developers/overview/authentication ; https://github.com/Instapaper/instapaper-api-js#runtime-support ; https://github.com/Instapaper/instapaper-api-js/blob/main/examples/oauth-server.ts .
