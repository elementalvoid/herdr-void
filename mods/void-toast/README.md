# Void toast

How in-app notifications look in the `void` layout. A clone of Herdr's shipped `toast` mod (0.1.21) with a dismiss button in the corner and a tooltip for long bodies.

## Features

- Same toast as Herdr's: dot or icon, title, one line of body. Click runs its action and closes it.
- **×** button in the top-right corner closes the toast without running its action (e.g. close a meeting toast without joining).
- Hover the body to see the full text in a tooltip.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/void-toast`.
2. Set it on the layout root (in this repo, `layouts/void.json`):

   ```json
   "toast": "void-toast"
   ```

3. `herdr-app check ~/.config/herdr-app/mods/void-toast`

Only used when Settings > Alerts is set to In-app.

## What it runs and reaches

Nothing. It draws `mods/workspace-chrome/x.svg` (a shipped Herdr icon) for the ×.

## Differences from `toast`

- Adds a 26px × button, absolute at top 6 / right 6, that closes the toast without running its action.
- Right padding is 40px (was 18) to leave room for the ×.
- The body line has a tooltip with the full body.

## Development

See `RECIPE.md`.
