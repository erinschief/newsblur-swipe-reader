# v8 automatic updates, rounded cards and gesture feedback

## Updates without an install button

`pwa.js` automatically activates a waiting service worker when an active previous worker exists. A synchronous app readiness gate defers activation during a held finger/scroll gesture, swipe/share/mark transaction, background authenticated request, sign-in/settings dialog, or offline reading. Idle, dialog-close, request completion, online recovery and foreground update checks trigger another attempt. The service worker's controller change reloads once, without requiring another tap. A first installation does not reload itself. About retains an optional Check for updates button, status text and current version, but no Update app button.

Before activation, the reader saves a small, whitelisted one-use marker in sessionStorage. It includes article hash, selected scope, scroll offset, deck variation, timestamp, and consumed sample hashes; access tokens, refresh tokens, username, password and article body are excluded. The marker expires after 30 minutes. Real articles are re-fetched from NewsBlur directly after reload and checked for unread/training/mute/scope eligibility. Tokens remain in existing localStorage and are never put in the marker or static host request. If the article is unavailable or no longer eligible, the reader continues with current unread. If sessionStorage is unavailable, updating still works but position restoration is not guaranteed.

v7's running code still has a manual Update app action, so installing v8 needs that final migration tap. The new behavior governs subsequent releases. iOS must allow the app to run and fetch the update; there is no promise of updates while the PWA is suspended.

## Paper appearance and motion

The old polygon outlines gave small straight-cut corners and little visible fan on tall cards. v8 uses actual rounded CSS rectangles (19–20 px radius) with alternating paper shears. A visible top-edge angle is independent of a bounded side lean divided by article height. This keeps the reference's loosely fanned appearance without rotating the text or drifting a long article far offscreen. Deck poses still change after a successful advance and stay fixed on cancellation. ResizeObserver recalculates skin transforms when article/image/font dimensions change without replacing article content.

Horizontal motion follows the thumb and adds up to 10 px of floating lift; paper tilt and hold shadow supply the loose-card feedback. Content stays horizontal. Departure starts from the same lifted position as the live drag, avoiding a jump at release. Upward pulling keeps its existing resisted vertical travel and growing check bubble. The read button's static tip mentions both actions; during pull it says Pull up / Release to mark read, then Marking read after release.

## Validation

All OAuth, hidden/muted filtering, oldest-first, queue, end-pull, offline and gesture tests remain. New/updated tests verify automatic activation without a button, exactly one reload, deferral and idle continuation, one-use/expired/blocked local resume storage, no token/body persistence in markers, stronger bounded fan geometry, and continuous level-text drag/departure transforms.

A Chrome preview checked rounded fanned cards, a horizontal advance, pull-specific button wording and upward advance. A local test release was discovered through a second preview tab; the original tab automatically reloaded with no install-button action, retained its second sample article and consumed state, and restored scrollY from 581 to 581. This verifies sample/update plumbing, not live NewsBlur re-fetch or physical Safari timing.

On iPhone: install v8 once via v7's Update app, check the stronger rounded fan at the top and bottom of a long article, verify text stays level during a held drag, and verify the read tip changes during end-pull. For a future automatic release, confirm it waits for a share/gesture to finish, installs without another tap, and restores the current eligible article and approximate reading position.
