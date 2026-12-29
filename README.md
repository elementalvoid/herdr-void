# herdr-void

My [Herdr](https://herdr.dev) config: the `void` layout, its mods, themes, keys and settings.

| Path | What |
|---|---|
| `layouts/void.json` | The `void` layout |
| `mods/` | `void-side`, `void-tabs`, `void-peek`, `void-toast`, `last-space`, `sheet-pane-middle-paste`, `spotify-sidebar` |
| `themes/` | Nord dark and light |
| `keys.json`, `settings.json`, `AGENTS.local.md` | Keys, settings, setup notes |

`void.json` also uses `gcal`, which isn't in this repo yet. Without it, that block is empty.

## Install

Symlink each piece into `~/.config/herdr-app`:

```sh
repo=~/code/github/herdr-void
cfg=~/.config/herdr-app
for m in "$repo"/mods/*/; do ln -sfn "${m%/}" "$cfg/mods/$(basename "$m")"; done
ln -sf "$repo/layouts/void.json" "$cfg/layouts/void.json"
for t in "$repo"/themes/*.json; do ln -sf "$t" "$cfg/themes/"; done
ln -sf "$repo/settings.json" "$repo/AGENTS.local.md" "$cfg/"
```

`keys.json` is copied, not linked. Herdr doesn't expand `~` or `$HOME` in command arguments, so fill in the `__HOME__` placeholder:

```sh
sed "s#__HOME__#$HOME#" "$repo/keys.json" > "$cfg/keys.json"
```
