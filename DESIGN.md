# NutriTrack design system

## Direction

NutriTrack is a personal nutrition app with two separate interfaces. The Windows desktop app uses the desktop dashboard, while the Android app uses the phone layout. Both follow the Midnight Kitchen look, pairing a dark slate surface with blue for actions and green for progress.

## Visual rules

- Use dark slate surfaces with cool borders as the primary material.
- Use controlled blue for primary actions, active tabs and calorie emphasis.
- Use controlled green for positive progress, white for primary headings and muted lavender for fat. Avoid neon glow and decorative blur circles.
- Keep cards clean and single level. Borders and spacing create hierarchy without nesting cards inside cards.
- Keep corner radii consistent across buttons, cards and profile avatars.
- Use the display font for section headings only, standard sans for labels and body copy, and monospace strictly for numbers and dates.
- Motion reflects state changes such as sheet slides, drawer openings, analysis spinners and checkmark transitions, while respecting reduced motion settings.
- The Windows desktop interface is in English. The Android app supports English by default and Turkish from settings.

## Desktop composition

The desktop layout has a top bar with the active profile, Switch and Settings. Below it sit the date strip, the calorie summary and the macro tiles. A tab bar switches between Progress, Plan, Recipes and Workouts, Daily Check In, Log Food and Advanced Progress.

Log Food places the photo, text description and manual entry column beside the recorded meals list, giving daily balance and meal entry equal weight. Key storage and Gemini photo transfer notes sit right beside the controls they describe.

## Phone composition

The phone layout (375 to 412 pixels) is the primary target for Android.

- The bottom navigation bar holds five tabs, namely Today, Progress, a centered Add action, Check in and Plan.
- Advanced progress and report export live under the Progress screen.
- Recipe recommendations and workout suggestions live under the Plan screen.
- Touch targets measure at least 44 pixels high for buttons, inputs and selectors.
- Modals open as bottom sheets and dismiss with the Android back button or the Escape key.

## States

Every interactive control has clear hover, focus, active, disabled, loading, success and error states where applicable. Empty states point to the next useful action, and errors keep recoverable input intact.

## Accessibility

Visible focus rings use the blue accent, and body text meets WCAG AA contrast. Controls stay reachable by keyboard, and touch targets follow mobile sizing on the phone layout.
