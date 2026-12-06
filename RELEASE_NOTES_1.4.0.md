# MCED 1.4.0 Release Notes

This release is about understanding your mods' settings better: config files are matched to the right
mod more reliably, many more formats can be edited safely, and the editor can now pull names, defaults and
ranges straight out of the mod jars. It also brings a much newer Electron and a round of security hardening.

## Highlights

### Smarter settings
- **Setting names and descriptions from the mod itself.** MCED reads each mod's language file
  (NeoForge, Cloth Config, YACL) and shows the same names and tooltips as the in-game screen.
- **Defaults and ranges from the jar.** Default config files bundled in a jar become "reset to default"
  values; ranges declared with config annotations, `defineInRange(...)` and Cloth Config builder calls become sliders.
- **Better config → mod matching.** Files are scored against every mod, so `create_enchantment_industry-common.toml`
  no longer lands under `create`. Files nobody owns appear under **Other Configs**.
- **Correct detection** for Prism/MultiMC, CurseForge, Modrinth, ATLauncher, GDLauncher, FTB, vanilla and
  server layouts. NeoForge is no longer mistaken for Forge, and your launcher's real config folder is used.

### More formats, safer saving
- New: `.cfg` (Forge), `.properties`, `.ini`, `.conf`, `.txt`, `.jsonc`, `.snbt` (FTB Quests/Chunks/Essentials).
  XML, `.mcmeta`, `.lang`, `.mcfunction`, `.zs` and `.hjson` open in a highlighted text editor.
- Saving edits only the values you changed. Comments, ordering and formatting stay exactly as they were.
  Previously some edits silently did nothing; anything that can't be written safely is now reported.
- Syntax is checked before saving raw edits, and `ops.json` / `whitelist.json` / ban lists are shape-checked.
- **Server Files** entry for `server.properties`, `bukkit.yml`, `spigot.yml`, `paper.yml`, JVM args and player lists.

### A calmer interface
The purple stays, but muted: gradients, glows and hover-zoom effects are gone in favour of flat graphite surfaces, tighter corners and quieter animations.

### Built for packs and teams
- **Recommended settings** per mod, applied with one click (`.mced/recommendations.json`).
- **Pack problems**: one overview of every out-of-range or unreadable config in the pack.
- **Modpack update assistant**: snapshot before updating, see what changed upstream afterwards, re-apply your changes.
- **Compare with mod default** side-by-side in the raw editor.
- **Config profiles**: save and switch between named sets of settings ("low-end", "server"), stored with the instance.
- **Editor extras**: diff against the `.bak` or the mod default, reset a whole section, collapse all, show in folder, a problem dot in the mod list, and a warning before closing with unsaved edits.
- **Search operators** (`mod:`, `file:`, `type:`, `value:`, `is:changed`, `is:problem`), **Export Configs as .zip** and notes in the Markdown changelog.
- **Recently changed configs** list, **Apply all to pack** for recommendations, setting counts in the mod list and a **Format JSON** button.
- **Recommendations manager**, **Save .md** for pack changes and `Ctrl+Shift+P/G/L` shortcuts.
- **Profile preview** and a header **problems badge** that opens Pack problems.
- **Leftover configs**: archive config files left behind by removed mods (copy kept in `.mced/archive/`).
- The command palette opens all the pack tools.
- **Pinned settings overview** across all mods.
- **Pack changes**: all non-default settings in one list, copyable as a Markdown changelog.
- **Auto-fix** for out-of-range values in Pack problems.
- **Shared pins** in `.mced/pins.json`, so the whole team sees the same starred settings.

### Editor improvements
- **Search** (Ctrl/Cmd+F) across names, descriptions and values, with filters for *Changed from default* and *Unsaved*.
- **Global search** across every setting of every mod (names, descriptions, values), opening the match directly in the editor. It silently returned nothing in earlier versions; that is fixed.
- **Copy changes** copies everything that differs from the defaults as a Markdown table.
- **Undo / redo**, **Review & save** (before/after list; the original is kept as `.bak` and can be restored),
  **pinned settings** and a **Problems** filter that flags out-of-range or invalid values.
- **Config patch** (Tools menu): export just your changes as a small JSON file and apply it to another instance
  or after a modpack update.
- MCED notices when a file is changed outside the app and reloads it (or warns you if you have unsaved edits).
- Press `?` for keyboard shortcuts; `/` jumps to the in-file search.
- Collapsible sections and a "changed from default" marker with one-click reset.
- **Notes on every setting, in every format.** Formats with comments keep notes inline (`#@MCED:`);
  strict `.json` and `.snbt` keep them in a local store so the game's files are never touched.

## Security
- File access over IPC is limited to the folders you opened, and writes only to config-like file types.
- "Open in editor" no longer goes through a shell (command injection fixed).
- External links are limited to http(s); the app window is sandboxed and blocks stray navigation.
- XSS in the KubeJS code preview fixed; strict Content-Security-Policy in production builds.
- **MCED-Remote now listens on loopback by default.** To reach a server from another machine, add
  `bind_address=0.0.0.0` to `mced-remote.properties`. It also uses constant-time key checks, a failed-login
  lockout, a 2 MB upload cap, symlink-safe paths and atomic writes.
- Connecting to a public host over plain HTTP shows a warning.

## Under the hood
- Electron 28 → 45; dompurify patched; `npm audit` reports no vulnerabilities.
- Test suite (vitest, 100+ tests), CI workflow, and a smoke test that drives the real Electron app.
- `src/main/index.ts` split into focused IPC modules; lint is warning-free and enforced in CI.

## Upgrading
- Existing configs, profiles and backups are untouched.
- If you use MCED-Remote across machines, update the agent jar **and** set `bind_address` as described above.
- Builds are not code-signed yet, see `SECURITY.md`.
