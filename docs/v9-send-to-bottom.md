# v9: temporary send-to-bottom queue

At the top of a story, begin a fresh downward drag on the card, outside a link or button. The card moves down and a stack-arrow circle grows and fills. Release beyond 108 CSS pixels to send it to the bottom without marking it read. The card animates down, the deck changes pose, and the next story opens at its top. With one unread card, the same card remains unread.

The queue uses an in-memory ordered Set of story hashes. Ordinary unread cards precede deferred cards; deferred cards follow move order. Deferring a card again moves it behind the other deferred cards. Background refresh retains this ordering and the current article. Near the ordinary queue's end, the app requests more unread stories before cycling deferred cards. Sending down never calls the mark-read endpoint, changes unread counters, or records a consumed story.

No deferred ordering is persisted. Reloading clears it, including automatic app updates. If deferrals existed, the automatic-update resume marker omits the pinned article and scroll position, allowing the selected scope's true oldest eligible unread story to lead after reload. OAuth storage is unchanged.

## iPhone acceptance checks

1. In All Unread with at least three stories, note A, B, and C. At A's top, pull down past the filled bubble and release. B should appear; NewsBlur must still show A unread and the count must stay the same.
2. Send B down too. After reading or sending down the ordinary cards, A should return before B. Send A down again; B should now precede A.
3. Pull less than the threshold, cross it and retreat, and cancel a touch. Each must restore the same article without reordering it. Repeat with VoiceOver disabled for the touch-gesture checks and with Reduce Motion enabled for the animation alternative.
4. Scroll a long story upward toward its top in one continuous gesture. It must remain scrolling. Lift your finger, then start a new downward pull with the top visible to send it down. Normal upward reading scroll from the top must still work.
5. At the bottom, start a fresh upward pull. It must still mark read and advance. Horizontal right still marks read; left still shares. Cancelling the share sheet must retain article, scroll, and unread status.
6. Send the oldest story down, trigger Settings → Check for new stories, and confirm it stays behind ordinary cards. Reload the page: that oldest eligible unread story must lead again. Repeat across an automatic app-version update when one is available.
7. Try a folder/feed scope and a one-card scope. Counts must remain unchanged on send-down; the one-card case must remain readable and unread.

Automated validation covers FIFO/re-deferral, background merge ordering, reload reset, no read/share side effects, top-boundary eligibility, scrolling into the boundary, cancellation/retreat, short-card direction locking, positive downward departure, and update-resume privacy. Physical iPhone/Safari gesture and account checks remain manual.
