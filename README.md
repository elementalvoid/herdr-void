# herdr-void

My [Herdr](https://herdr.dev) config: the `void` layout, its mods, themes, keys and settings.

This repo is checked out **as** `~/.config/herdr-app`. `.gitignore` tracks only the paths it lists; everything else there belongs to Herdr.

| Path | What |
|---|---|
| `layouts/void.json` | The `void` layout ([README](layouts/README.md)) |
| `mods/` | `void-side`, `void-tabs`, `void-peek`, `void-toast`, `last-space`, `sheet-pane-middle-paste`, `spotify-sidebar` |
| `themes/` | Nord dark and light |
| `keys.json`, `settings.json`, `AGENTS.local.md` | Keys, settings, setup notes |
| `skills/herdr-void/` | Agent skill for working in this checkout |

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
