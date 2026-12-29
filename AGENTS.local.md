# Local setup notes

- **gcal badge mirror:** in the `void` layout, `mods/void-tabs/calendar.js` draws the Calendar button left of Files, copying gcal's `SOON_MS`, `URGENT_MS` and primary-calendar filter. The `gcal` block in `void.json` is 0px so it keeps polling. When you change gcal's badge, change `void-tabs/calendar.js` too and run `herdr-app check mods/void-tabs`.
- **void toasts:** `void.json` root sets `"toast": "void-toast"`, a `toast` clone with a close button.
- **This folder is a git repo** (public: elementalvoid/herdr-void). Load the `herdr-void` skill before changing tracked config or committing.
