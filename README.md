# herdr-void

My [Herdr](https://herdr.dev) config: the `void` layout, its mods, themes, keys and settings.

![The void layout](void-screenshot.png)

This repo is checked out **as** `~/.config/herdr-app`. `.gitignore` tracks only the paths it lists; everything else there belongs to Herdr.

| Path | What it does |
|---|---|
| [`layouts/`](layouts/) | The `void` layout: Herdr's `main` layout with the mods below swapped in, a Spotify player in the sidebar and Nord themes. |
| [`mods/void-side/`](mods/void-side/) | Sidebar. Shows each space's agents inside the spaces list, with git info per space and pane. |
| [`mods/void-tabs/`](mods/void-tabs/) | Tab row. Herdr's tab bar plus a Calendar button counting today's remaining meetings. |
| [`mods/void-peek/`](mods/void-peek/) | Title bar of a peeked sub-agent, with buttons to jump to its parent, send Esc, or close. |
| [`mods/void-toast/`](mods/void-toast/) | In-app notifications, with a × to dismiss without running the action and a tooltip for long text. |
| [`mods/sheet-pane-middle-paste/`](mods/sheet-pane-middle-paste/) | Pane header. Herdr's own, plus middle-click paste into the focused pane (macOS has none). |
| [`mods/last-space/`](mods/last-space/) | One key flips between two chosen spaces. Closing a space returns you to the one you were on before. |
| [`mods/spotify-sidebar/`](mods/spotify-sidebar/) | Spotify player in the sidebar: cover, controls, queue, playlists, search and device picking, including Sonos. |
| [`themes/`](themes/) | Nord dark and light. |
| [`keys.json`](keys.json), [`settings.json`](settings.json), [`AGENTS.local.md`](AGENTS.local.md) | Key bindings, app settings, and notes on this setup for agents. |
| [`skills/herdr-void/`](skills/herdr-void/) | Agent skill for editing and committing this checkout. |

`void.json` also uses `gcal`, which isn't in this repo yet. Without it, that block is empty.

## Install

Herdr creates `~/.config/herdr-app` on first start, so clone into it rather than over it:

```sh
cd ~/.config/herdr-app
git init -b main
git remote add origin git@github.com:elementalvoid/herdr-void.git
# keys.json is stored with __HOME__ in place of your home folder; these expand it on checkout.
git config filter.home.clean  'sed "s#$HOME#__HOME__#g"'
git config filter.home.smudge 'sed "s#__HOME__#$HOME#g"'
git fetch origin
git checkout -f -t origin/main   # overwrites Herdr's default keys.json and settings.json
```

Optional, the agent skill: `ln -s ~/.config/herdr-app/skills/herdr-void ~/.agents/skills/herdr-void`
