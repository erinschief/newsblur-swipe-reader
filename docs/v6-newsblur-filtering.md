# v6 diagnosis: training filters, muted sites, and unread parity

The reader had two independent visibility bugs: every story request passed `include_hidden=true`, and all feed/folder/account totals added `ps + nt + ng` without checking the subscription's `active` flag. `ps` is focused/positive unread, `nt` neutral unread, and `ng` negative/hidden unread. A muted NewsBlur subscription is `active: false`; its canonical feed record is still returned by `/reader/feeds`, along with its unread counts. Listing it in the API response does not mean it belongs in an active reading view.

That explains how the app could display a trained-hidden article and inflate totals. The reported totals differ by 813 (1102 minus 289). The defects are verified from this app and NewsBlur's implementation; the actual distribution of those 813 stories between hidden training and muted sites has not been observed on the user's account. Settings now displays those mutually exclusive bucket totals locally to help verify parity after refresh. No account data or credentials were exported or used during this diagnosis.

## Corrected contract

- Visible unread is `ps + nt` only for active subscriptions. `ng` is never added. Muted subscriptions contribute zero to account/folder/feed visible counts and are excluded from request feed IDs even when nested in an otherwise active folder.
- Muted/hidden-only folder choices disappear. If that is the current selection, its hidden placeholder changes to `(0)` instead of retaining its previous count.
- NewsBlur computes classifier scores on the server, including folder/global and advanced classifiers. Requests set `include_hidden=false` for both single-feed and river endpoints. Queue ingestion/rendering also rejects negative aggregate scores, including any buffered negative stories.
- If an older API response lacks `score`, the fallback follows `UserSubscription.score_story`: non-feed manual hide at -2 wins, otherwise a non-feed positive classifier wins, then a non-feed negative classifier, then feed training. It includes regex/text/URL/prompt classifier fields. A dislike alone is not sufficient to hide a story that has a stronger like.
- Metadata refresh prunes buffered stories from newly muted sites. Excluding a story does not call a mark-read endpoint. Explicit mark-read actions decrement the corresponding focused or neutral bucket, not the hidden bucket. Timed mute expiry is left to NewsBlur, which returns the updated active flag on refresh.
- Server pages are counted before hidden removal. A response with `stories: []` and `has_more: true` must continue. Bounded scans return a continuation cursor and schedule another pass if no eligible stories have appeared; they do not claim exhaustion from a short/empty visible page. Newest refresh/oldest refill and consumed-hash deduplication remain intact.

## Other requested changes

Metadata under the title now uses a `<time>` element with date and publication time in the device's locale/timezone. The epoch `story_timestamp` is preferred over formatted/ambiguous `story_date`; legacy timezone-free ISO-style dates are interpreted as UTC. Invalid dates are omitted rather than rendering an incorrect timestamp.

The About popover ends with **Check for updates** and a status message (checking, downloading, up to date, available, offline, or failure/retry). The separate **Update app** button installs a waiting service worker and reloads only after that explicit action. Neither checking nor a normal feed refresh reloads the current article. Stories can be manually refreshed in Settings → Check for new stories.

## Validation

Automated regression cases cover all the above, including a synthetic 1102-total/289-visible fixture with an inactive feed, positive override, manual-hide precedence, existing queue pruning, muted-only folders, feed/river request flags, short and empty filtered pages, scan continuation, publication timezone handling, and update-check success/failure without reload. Existing auth, gesture, swipe-animation, and offline-cache tests also run. Real-account parity still needs checking on the user's iPhone after installing v6.

NewsBlur source inspected:

- https://github.com/samuelclay/NewsBlur/blob/master/apps/reader/models.py (`UserSubscription.canonical`, `UserSubscription.score_story`)
- https://github.com/samuelclay/NewsBlur/blob/master/apps/reader/views.py (`load_feeds`, `load_single_feed`, `load_river_stories__redis` and their `include_hidden`/`has_more` handling)
