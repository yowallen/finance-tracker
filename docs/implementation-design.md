# Mobile-first finance tracker redesign

Status: shipped, then replaced by view navigation.

The original notes for this redesign were corrupted in the repository (overlapping lines, missing words). This page keeps the decisions that still matter.

What shipped from that design:

- One month selector shared by the summary and the calendar.
- An accessible transaction sheet instead of a form buried down the page.
- Compact rows, 44px controls, and an undo toast instead of confirm dialogs.
- A bottom bar for the primary tasks.

What changed afterward:

- Home, Calendar, Bills, Cards, and More are separate views addressed by the URL hash (`#/home`, `#/calendar`, `#/bills`, `#/cards`, `#/more`).
- Add stays available as its own button.
- Wide screens use a side rail instead of the bottom bar.
- Vitest covers the money and statement calculations.
