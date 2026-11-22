# v5 reading refinements

Historical v5 behavior. v6 corrects training-hidden/muted filtering, count semantics and filtered pagination; see `v6-newsblur-filtering.md`.

The main screen has one compact header and one short picker section. The About (i) button holds installation/version information and the update button. An available update outlines the About icon. The gear opens full-screen settings. NewsBlur status is the first section; the gear has a red dot with no local authorization and yellow when an API/sync error or offline state is detected. Color is accompanied by accessible labels and settings text. Local appearance preferences include system/light/dark, serif/sans, text size, and line spacing.

Folders are sorted among siblings, then flattened in tree order with nonbreaking-space indentation for native iOS pickers. Counts sum positive/neutral/negative unread counts because this app requests all unread, including hidden stories. Descendant feed IDs are deduplicated for parent totals. Empty folders and feeds are omitted. If the active folder becomes empty, a hidden disabled option retains its scope label until the user chooses something else. Actual device rendering of indentation is still worth checking because native picker presentation varies by iOS.

Refresh occurs on initial connected launch, returning to a visible app, browser restoration, network recovery, manual retry, and every two minutes while visible. iOS does not guarantee JavaScript execution while the app is suspended; this is foreground-triggered background fetching, not an OS background-sync promise. NewsBlur metadata updates counts. Newest unread pages are appended without replacing the current article DOM, resetting scroll, or discarding the queued order. Story hashes are deduplicated, including successfully consumed stories to avoid eventual-consistency reappearance. Refresh scans up to four 30-story pages per cycle; oldest-unread refills keep the backlog reachable. Only the first/current article and the next article are prepared for reading; real stories remain in memory rather than persistent offline caches.

## Long-card motion

The previous transform origin was a percentage of total article height, so a small angle could create a huge horizontal displacement far from the pivot. v5 anchors the transform origin at the touch position in article-local pixels, based on its current screen rectangle. Angle uses `atan(dx / (3 × viewportHeight))`, capped at five degrees, instead of article height. Thus visible text near the finger follows the swipe even when most of the article is offscreen. Action bubbles are positioned in viewport coordinates near the touch and remain behind the moving card. Snap-back and departure use the same geometry; Reduced Motion skips departure.

Public reference: [CardStackView](https://github.com/yuyakaido/CardStackView) documents bounded rotation (`Max Degree`), action overlays, and overlay interpolation for Tinder-style card stacks. No verified public Bumble implementation was found in this investigation, so the code does not claim to copy Bumble's internals. The app-specific solution is driven by the visible-viewport geometry of long, natively scrolling articles.

## iPhone checks

- Open About to see v5 and saved status. Open Settings; verify full-screen layout, account status, theme changes, typography, persistence on reopening, and red/yellow gear state.
- Check nested folders, alphabetical sibling order, `(unread)` counts, and absence of zero-unread choices.
- Scroll deep into a long article and drag near the top/middle/bottom of the screen. The local text should follow your thumb in either direction; the circle stays underneath it. Repeat while zoomed and with Reduce Motion enabled.
- While halfway through a story, background/foreground the app or trigger sync in Settings. New stories should append at the bottom of the queue without replacing the current story or moving its scroll position. Repeated refresh must not duplicate stories.
- Cancel a left-swipe share; keep the same article and scroll. Successfully share or swipe right; mark read once and advance.

Automated tests cover hierarchy/counts, stable folder identities, append-only queue merges, pagination controls, preference sanitization, and visible-point displacement for short and extremely tall cards, plus existing OAuth/gesture/share tests. They do not substitute for physical iPhone interaction, native picker rendering, or real-account network checks.
