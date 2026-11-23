# v7: chronological scopes, pull-up and changing paper edges

Every NewsBlur request now uses `order=oldest`, including account, folder, feed, foreground refresh and refill. Upcoming cards are sorted by authoritative publication time after deduplication, while a current article remains pinned during background fetching. Empty/short training-filtered pages continue using the v6 has_more rules. Hidden and muted exclusion is unchanged.

## Pull up only at the end

The end marker lives after the full article body and any full-text retry control. At pointer/touch start, the gesture records whether that marker's bottom is already in the visible viewport (with 12 px clearance). Moving upward while eligible claims only that gesture; the active article translates upward with resistance and the existing circular check feedback fills at 108 CSS px of finger travel. The footer's Read button glows as it does during a right swipe. Releasing past the threshold uses the same mark-read/advance transaction as the button/right swipe, but with an upward departure animation. Failure restores the article at the same page scroll position.

Eligibility is not acquired mid-gesture: scrolling down from the middle of an article, even all the way to the end, remains scrolling. Lift your finger and begin a new upward pull once the end is visible. Downward gestures, short pulls, a return below threshold, touchcancel, multi-touch, a browser-owned non-cancelable scroll, and layout changes that hide the endpoint do not mark read. Touch handling claims a small clear upward movement early only at an already-visible end, avoiding Safari's native rubber-band scroll winning before the threshold feedback can begin. Mouse/pen use the same endpoint guard; wheel/trackpad scrolling alone does not mark read.

## Paper versus text

The article's paper skin and content are separate DOM layers. Content transforms are translation only with zero rotation, including horizontal and upward departure. Six small quadrilateral paper contours provide differently angled edges without stretching rotation offsets across an arbitrarily long article. Three backing papers have different contours and offsets. After a successful read/share, the deck advances to the next variation; failed/cancelled actions do not advance it. The skin's optional drag tilt is independently limited so edge displacement stays within about 10 px even for very tall articles. Decoration has no pointer events or accessibility content. Queue size controls the number of backing cards shown.

## Verification

Automated tests cover oldest-first endpoint parameters, sorting while preserving a current card, end eligibility at start/release, no mid-scroll arming, upward threshold/reversal/cancellation, downward/horizontal input at the end, upward animation continuity, level text, and bounded/different deck layouts. All earlier OAuth, visibility, muted-site, offline and update tests run as well.

A local Chrome browser check verified the layered paper appearance, visible button tips, an unchanged current article after a short end pull, and one advance after a committed upward drag, followed by a different paper layout with level text. Physical iOS touch behavior still needs verification; browser mouse input and synthetic gesture tests cannot prove Safari rubber-band handling.

On iPhone after installing v7:

1. Compare dates in All Unread, a folder, and a feed; upcoming articles should be oldest to newest.
2. Scroll down normally from mid-article to the end without lifting. No read should happen. Lift and begin a fresh upward pull on article text or the end hint.
3. Pull below threshold and release, then cross threshold and move back below it. Both should snap back without advancing.
4. Pull past threshold and release. The card should exit upward, mark read, and show the next story at its top exactly once.
5. Pinch/interrupt, scroll downward from the end, and cancel a left-swipe share. Keep the article and original paper arrangement. Complete a right swipe or share: change the deck arrangement.
6. Watch the text during motion and at rest. It should remain horizontal even while the paper contours are slightly misaligned. Repeat deep in a very long article and with Reduce Motion enabled.
