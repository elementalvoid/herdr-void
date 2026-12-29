---
name: herdr-void
description: Matt's Herdr config, versioned in ~/.config/herdr-app as the public repo elementalvoid/herdr-void. Use before changing anything in ~/.config/herdr-app (mods, layouts, themes, keys.json, settings.json), when adding a new mod or layout, or when committing Herdr config.
---

`~/.config/herdr-app` **is** the git checkout of `git@github.com:elementalvoid/herdr-void.git`. There is no second copy and nothing to sync. Edit files in place: Herdr hot-reloads them, and git sees the change.

The repo is **public**. Every commit passes the privacy scan below.

## What's tracked

`.gitignore` is a whitelist: `/*` ignores everything, then `!` lines list Matt's files. Read it for the current list. Herdr writes the other files in this folder: shipped mods and layouts, `AGENTS.md`, `*.d.ts`, `layouts/.state/`, `view.json` and the like. Leave them out of the repo.

- **New personal mod, layout or theme:** add a `!` line for it in the right section of `.gitignore`. Otherwise git never sees it.
- **Changing a shipped mod or layout** (`sheet-side`, `main`, ...): clone it first (`herdr-app do mod.clone '{"name":"…","as":"…"}'`, or `layout.clone`), then track the clone. Herdr replaces shipped files on every start.
- **Local only, untracked on purpose:** `mods/gcal` (`void.json` uses it) and `mods/jump`. Leave them untracked unless Matt says otherwise.

## Making a change

1. Edit in place.
2. Verify:
   - **Mods:** `herdr-app check mods/<name>`. Run the `*.test.mjs` files too, if any (`node <file>`).
   - **Every change:** `herdr-app status` shows `"errors": []`, and no `<name>.error` file appears next to an edited layout, `keys.json` or `settings.json`.
3. Look at `git -C ~/.config/herdr-app status` and the diff. Expect only your change.

Herdr also writes tracked files itself:
- **`settings.json`:** on every Settings or layout-option change. It also turns `1` into `1.0`.
- **`layouts/void.json`:** on `layout.set`.

Those diffs are real config changes. Commit them along with yours, or ask Matt if you don't recognize them.

## keys.json and `__HOME__`

A git clean/smudge filter (`.gitattributes`: `keys.json filter=home`) turns Matt's home path into `__HOME__` in the repo and back again on checkout. In the working tree, write real absolute paths; the filter handles the rest. Herdr doesn't expand `~` or `$HOME` in command arguments, so a literal `__HOME__` or `~` there breaks the key.

If `git config --get filter.home.clean` prints nothing, the filter isn't set up and `keys.json` would be committed with the real path. Run the two `git config` lines from `README.md` first.

## Committing

Commit when Matt asks, using the `commit` skill. Scope commits by mod or file: `feat(void-side): …`, `fix(keys): …`.

**Privacy scan.** Before every commit, run it on the staged diff and show Matt every hit before committing:

```sh
git -C ~/.config/herdr-app diff --cached | grep -niE -f ~/.config/herdr-app/.private-words
```

`.private-words` is a local, untracked list of extended regexes; the repo can't hold the words it bans. If the file is missing, ask Matt for the words before committing anything.

Also look for anything the grep can't catch: people's names, employer repo or project names, IDs from Matt's accounts, and screenshots (`preview.png`) showing private spaces or data. Matt's own name and `matt@elementalvoid.com` (the author and `LICENSE`) are fine.
