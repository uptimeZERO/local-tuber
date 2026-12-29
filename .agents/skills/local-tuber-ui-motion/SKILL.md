---
name: local-tuber-ui-motion
description: Use when adding, changing or reviewing Local Tuber desktop controls that appear, disappear, expand, collapse or switch views. Implement entry and exit animations with reliable reduced-motion behaviour. Excludes avatar effects and audio-driven rendering.
---

# Local Tuber UI motion

Trace each conditional render through both directions. Include empty states, badges, contextual buttons, dialogs, individual list items, bulk removal and automatic dismissal. Give each a deliberate entry and exit. Keep animated content inside its panel.

## Choose how the element leaves

- For optional controls, reuse `Reveal` from `src/Interface.tsx` when space should collapse. To keep neighbouring controls stationary, reserve the slot and transition visibility and opacity instead. See Stop all in `src/Actions.module.css`.
- For React list removals, retain keyed visual rows until their exit finishes. See `useQueueRows` in `src/Actions.tsx`. Apply the real operation immediately. Exiting rows must be inert and excluded from counts and commands. Keep focus on an available control if the focused element disappears.
- For navigation and dialogs, check existing view transitions and native dialog styles in `src/Interface.module.css` before adding another animation. Avoid animating the same change twice.

## Slide between tabs

- Determine direction from the previous and next visible tab indices for clicks, keyboard navigation and programmatic changes. Selecting a tab to the right brings its content in from the right while the old content leaves to the left. Reverse both directions for a tab to the left. A middle tab must work from either side. Selecting the current tab should leave the view still.
- For segmented controls, reuse `Segments`, `Carousel` and `navigate(update, nextIndex - currentIndex)` from `src/Interface.tsx`. Keep the moving selection indicator outside the content snapshot. For the main panel tabs keep the shorter directional slide and the continuous tab border.
- Clip both views to the content area throughout the slide, including view-transition snapshots. Keep the tab strip and fixed controls stationary. Verify the middle tab from both directions, rapid reversals, scrolling and reduced motion. Switching must remain functional without view-transition support.

## Make motion optional

Define usable final states without animation. Add motion under `@media (prefers-reduced-motion: no-preference)`. Explicitly cancel active transitions under `reduce` when switching preferences could leave an exit running. Keep the desktop preference independent of the avatar's Disable motion setting.

If cleanup depends on motion, inspect the relevant finite animations after applying the exit state. Remove immediately if none started. Handle cancellation as well as completion, for example with `Promise.allSettled` on the animations' `finished` promises. Guard against stale cleanup after reversal, tab changes or a new render. Avoid fixed delays and relying solely on end events.

## Verify in a browser

Exercise entry, exit, immediate reversal, repeated changes and bulk removal where applicable. Check a frame during normal motion and verify the final layout. Repeat with reduced motion enabled before the change and switched on during an exit. Assert that no invisible controls remain interactive, no exiting rows linger and adjacent headings keep their intended position. Extend the relevant smoke test, using an isolated instance for `tests/panel-smoke.mjs`.
