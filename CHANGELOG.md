# Changelog

All notable changes to MCED will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-12-06

### UI

#### Editor

- **Undo / redo** for setting edits (Ctrl+Z, Ctrl+Shift+Z or the toolbar); quick consecutive edits of one setting count as one step.
- **Review & save**: a before/after list of every pending change, shown before anything is written. Saving now writes every edited file (not only the open one) and keeps the pre-session version as `file.bak`, restorable from the toolbar.
- **Pinned settings** (star on hover) with a Pinned filter, and a **Problems** filter that flags values outside a mod's range, non-integers in integer settings and values not in an enum's options.
- **Config patch** (Tools menu): export everything you changed from the defaults as one JSON file, and apply such a patch to another instance or after a modpack update; unmatched or incompatible entries are reported, never guessed.
- Edits made outside MCED (game, launcher, other tools) are noticed when the window regains focus: the file reloads, or you are warned if you have unsaved edits.
- Config editor: search box (Ctrl/Cmd+F) over setting names, labels, descriptions and values; filter chips for "All", "Changed from default" and "Unsaved"; collapsible sections; a "changed from default" marker with one-click reset for toggles and lists; a clear empty-state message.
- **Reset section** button on every section that has changed settings (undoable), **expand / collapse all** sections, and **show in folder** for the open config file.
- **Compare with backup**: the raw editor can diff your file against its `.bak`, and **Use mod default** loads the jar's default config into the editor (not saved until you save).
- **Unsaved-changes guard**: closing the window or the instance with unsaved edits now asks first.
- Keyboard help (`?`), `/` to search within the open file; Ctrl+Z/Ctrl+Y now work (the old history store was never connected and was removed).
- "Copy changes" puts every setting that differs from its default on the clipboard as a Markdown table (for modpack changelogs and bug reports).
- The mod list shows each mod's setting count and how many differ from their defaults; **Format JSON** in the raw editor re-indents strict JSON files.
- **Problem dot** in the mod list for mods with out-of-range values.
- Ranges are also read from Cloth Config builder chains (`startIntField(..).setMin(..).setMax(..)`, `.range(..)`) in mod classes.

#### Pack tools (Tools menu and command palette)

- **Recommended settings**: a pack can ship `.mced/recommendations.json`; the editor shows what differs for the current mod as a banner with *Apply* / *Apply all* (undoable). The lightbulb button saves the changed settings of a file as recommendations.
- **Recommendations manager** (Tools menu) to review and remove the pack's shared recommendations; **Save .md** in Pack changes writes the changelog to a file.
- **Apply all to pack** in the Recommendations manager: sets every recommended value across all mods in one go (counts shown and confirmed first, `.bak` backups kept).
- **Pack problems** (Tools menu): scans every mod's config at once for values outside known ranges / option lists and files that can't be read, grouped by mod; click a row to jump to the setting.
- **Auto-fix in Pack problems**: out-of-range numbers can be clamped to the nearest allowed value per setting or all at once (originals kept as `.bak`).
- **Problems badge** in the header: shows how many out-of-range values are already visible in the loaded configs and opens Pack problems.
- **Pack changes** (Tools menu): every setting in the pack that differs from its default, filterable, one click to open; copy as a Markdown changelog or save all of them as recommendations.
- The Markdown changelog from Pack changes gets a **Why** column when settings have your notes.
- **Modpack update assistant** (Tools menu): save a snapshot of your changes before updating, then compare after: mods added / removed / updated, new and removed settings, upstream defaults that moved under your overrides, and what can't be re-applied. One click re-applies your changes. Config patches now carry that baseline too.
- **Config profiles** (Tools menu): save the settings you changed as a named profile ("low-end", "server", ...) in `.mced/profiles/` and apply one later with a click. Applying only sets the values the profile contains.
- **Profile preview**: see exactly which values a profile would change before applying it.
- **Pinned settings overview** (Tools menu): every starred setting of the pack in one list, click to open.
- **Shared pins**: pins are stored in `.mced/pins.json` inside the instance, so a team sharing the folder shares the list (sorted JSON, git-friendly). Existing local pins are used until an instance has its own file.
- **Leftover configs** (Tools menu): finds config files that no installed mod claims (typically left by removed mods). Selected files are archived to `.mced/archive/` before being removed from the config folder; nothing is selected by default.
- **Recently changed configs** (Tools menu): config files newest-first by last write time, with a relative time and a jump into the editor, to see what the game or a mod rewrote.
- **Export Configs as .zip** (Tools menu): bundles `config/`, `defaultconfigs/` and `.mced/` for sharing or bug reports (symlinks and files over 5 MB are skipped; you're reminded that configs can hold private values).
- **Command palette** now also opens the pack tools (update assistant, pack problems, pack changes, profiles, pinned, leftover configs, config patch).
- Shortcuts: `Ctrl+Shift+P` Pack problems, `Ctrl+Shift+G` Pack changes, `Ctrl+Shift+L` Config profiles.

#### Search

- **Global search works again.** The search dialog (Ctrl/Cmd+K area) called a function that never existed, so it never returned anything. It now searches every setting of every mod (names, descriptions, values; `mod:`, `type:`, `value:` prefixes), can filter to "Changed from default", is keyboard-driven, and opens the chosen setting directly in the editor.
- Global search with "Changed from default" and an empty query lists everything customised in the whole pack; the index follows your saves.
- **Search operators** that combine with each other and with free text in global search: `mod:`, `file:`, `type:`, `value:`, `is:changed`, `is:problem` (quote values with spaces: `mod:"better foliage"`).

#### Look and feel

- **Calmer look**: kept the purple identity but muted it. No more gradients, glows, blur or hover-zoom effects; flat graphite surfaces, smaller radii, neutral borders and quieter motion.

#### Raw editor

- **Compare with mod default**: the raw editor can show the config bundled in the mod's jar next to your file (Monaco side-by-side diff, still editable).

### Maintenance
- **Release pipeline fixed for Electron 45**: electron-builder 24 → 26 (its bundled `node-abi` could not recognise Electron 45, so packaging failed), `better-sqlite3` 12 → 13 (ships its own prebuilt binaries and builds against Electron 45), the obsolete `electron-rebuild` package removed, `win.publisherName` / `linux.desktop` moved to the new config schema, and CI / release workflows run on Node 22. A real Linux package was built and launched to verify.
- The version shown on the landing page and reported by the MCP server now comes from `package.json` instead of a hard-coded `1.3.0`.
- `scripts/ui-check.js` drives the real app end to end (open instance, edit, review, save, global search).
- **Releases run on GitHub Actions**: pushing a `v*` tag checks the tag against `package.json`, runs lint / type-checks / tests, builds Windows, macOS and Linux packages and the remote agent, and publishes the release with `RELEASE_NOTES_<version>.md` as its body (see `RELEASING.md`). CI also runs on `feature/**` pushes.
- Electron 28 → 45 (smoke test passes with sandbox on); dompurify pinned to the patched 3.5.1 via `overrides` (`npm audit` clean).
- Lint is clean (301 → 0 warnings) and CI now fails on any new warning; `src/main/index.ts` split into `ipc/{files,instance,modrinth}.ts` (665 → 275 lines).
- SECURITY.md documents the code-signing / `verifyUpdateCodeSignature` rollout.

### Parsing, detection & matching
- Config files are assigned to the best-matching mod via scoring (`create_enchantment_industry-common.toml` no longer lands on `create`), with one scan of config/defaultconfigs/serverconfig instead of one per mod.
- Unmatched files appear under a new "Other Configs" entry; the detected `configFolder` is honored.
- Per-format parsers/editors (cfg, properties, yaml, json/json5, toml, snbt) with in-place saves; fixes saves that silently did nothing.
- Setting names and tooltips are read from each mod's own language file (NeoForge `configuration.*`, Cloth AutoConfig, YACL), so the editor shows the same labels and help texts as the in-game screen; the config's own comments still take priority.
- User notes now work for every editable format: inline `@MCED:` lines for toml, yaml, cfg, properties and json5/jsonc; a local sidecar store for strict `.json` and `.snbt`, so those files are never touched.
- Mod jars are mined for settings info: default config files they bundle become "Reset to default" values, and ranges/comments declared by config annotations (Forge `@Config.RangeInt`, Cloth `@BoundedDiscrete`, MidnightConfig `@Entry` and similar) and by `builder.comment(..).defineInRange(name, def, min, max)` calls in Forge/NeoForge config classes, which are decoded straight from the method bytecode become sliders and descriptions.
- `ops.json`, `whitelist.json` and the banned lists are shape-checked before saving.
- Launcher/loader/version detection rewritten; NeoForge is no longer detected as Forge.

### Security
- Review fixes: Windows builds no longer configure a publisher name while unsigned (the updater would have rejected unsigned updates); MCED-Remote writes keep the file's permissions and write through symlinks; the MCP server caps request bodies by bytes, not characters; Markdown tables escape backslashes and pipes; the leftover-config archive path is rebuilt from safe segments.
- IPC file access is scoped to the opened instance; writes limited to config-like file types
- Fixed command injection in "open in editor" (no shell is used any more)
- `openExternal` only allows http(s) links; sandboxed window, navigation and new-window blocking
- Fixed XSS in the KubeJS code preview (HTML-escaped single-pass highlighter); strict production CSP
- MCED-Remote: **now binds to loopback by default - add `bind_address=0.0.0.0` to `mced-remote.properties` for LAN/remote access**; also constant-time key check, constant-time key check, failed-auth lockout, 2 MB upload cap, symlink-safe paths, atomic writes
- Warn when connecting to a public host over plain HTTP; MCP request bodies are size-capped
- Updated `adm-zip` to 0.6.x and other dependencies via `npm audit fix`

### Fixed
- Undo: a new edit after an undo is its own step instead of merging into an older one; note-only edits now appear in Review & save; Windows reserved names (`CON`, `NUL`, ...) can't be used as profile names; Pack problems also scans Other Configs / Server Files; HOCON `.conf` files open in the text editor because the Forge `.cfg` writer could corrupt them; close buttons have accessible names.
- Ctrl+S in the raw editor could write the current text into the file that was selected when the editor first mounted

### Changed
- Split `src/main/index.ts` into `ipc/content.ts`, `ipc/remote.ts`, `ipc/backup.ts` and `ipc/misc.ts`; removed the unused `GameLauncher` / `GameLauncherSimple`

### Added
- Raw editor warns about TOML/JSON/YAML syntax errors before saving (you can still save anyway)
- `.txt` is discovered everywhere (not just the main config folder); a test keeps the local and remote-agent extension lists identical
- "Server Files" also lists `ops.json`, `whitelist.json`, `banned-players.json`, `banned-ips.json`
- "Server Files" entry in the mod list for `server.properties`, `bukkit.yml`, `spigot.yml`, `paper.yml`, `user_jvm_args.txt`
- SNBT (`.snbt`, FTB mods) is parsed into editable settings (comments, type suffixes and lists preserved); XML, `.mcmeta`, `.lang`, `.mcfunction`, `.zs` (CraftTweaker) and `.hjson` open in the text editor with syntax highlighting
- Remote agent allows the new extensions as well
- All instance-based IPC channels (KubeJS, registries, recipes, export, launch) are now scoped to opened instances
- `.jsonc` and `.ini` config support; `.json` files with comments/trailing commas now parse
- Shared list of config file types; unit tests (vitest) and a CI workflow


## [1.3.0] - 2026-10-22

### Added

- **MCED-Remote** — standalone Java 17 HTTP agent (`mced-remote.jar`) that runs on Minecraft servers and exposes config files via a REST API, plus a full remote config editor UI built into the app
  - Browse, edit, and save server config files directly from the desktop app
  - Secure API-key authentication; API key stored with Electron `safeStorage` encryption
  - Server info panel shows mod loader, server type, and Java version
  - Auto-reconnect: when the 30-second health poll fails the client attempts one reconnect before marking the connection as error
  - Download link for `mced-remote.jar` in the connection manager footer
  - GitHub Actions workflow to build and attach the JAR to every release
- **Mod update banner** — when Modrinth reports an available update, a banner now appears in the ModCard detail panel showing the current and latest version with a download link
- **KubeJS inline diagnostics** — validation errors from `ScriptValidator` are now pushed to Monaco's `setModelMarkers`, so errors appear as inline squiggles and gutter icons alongside the existing issues panel

### Fixed

- **Monaco Ctrl+S** in RemoteFileBrowser: replaced the magic key-code literal `2097` with `monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS`; fixed stale closure so the save handler always sees current file state
- **Dimension script codegen**: the `console.log` inside generated KubeJS dimension scripts now correctly interpolates the dimension ID at generation time instead of emitting the literal `${dimension.id}` string
- **Deprecated `e.returnValue`**: removed the deprecated `BeforeUnloadEvent.returnValue` assignment in `CodeEditor.tsx` (calling `e.preventDefault()` alone is sufficient in modern browsers)
- **Landing page Quick Actions**: "View Documentation" and "Report Issue" buttons now open the correct GitHub URLs via `openExternal` instead of doing nothing
- **LandingPage version footer**: updated hardcoded version string from `1.0.6` to `1.3.0`

### Improved

- Removed scattered debug `console.log` calls from `store.ts`, `LandingPage.tsx`, `CreateCuttingEditor.tsx`, `CreateDeployingEditor.tsx`, `TagEditor.tsx`, and `index.ts`
- Cleaned up unused imports and variables across several components (`CreateCuttingEditor`, `LandingPage`, `ModCard`)

## [1.2.2] - 2026-01-21

### Fixed

- **Boolean Toggle Visibility**: Fixed boolean toggles not being visible in dark mode
  - Added bright purple border for better contrast
  - White knob on both ON and OFF states with proper shadows
  - Improved background colors for visibility in both themes
- **Boolean Type Detection**: Fixed `TRUE`/`FALSE` string values being incorrectly classified as enum types instead of boolean
- **Theme Initialization**: Removed forced dark mode on app startup that was overriding user preferences
- **Light Mode Support**: Fixed light mode being completely dark due to incorrect CSS variable defaults

### Added

- **Comprehensive Light Mode Styling**: Complete light mode support across entire application
  - Landing page with light blue gradients and appropriate text colors
  - All UI components (modals, cards, badges) properly styled for light theme
  - Color badges now use darker variants in light mode for readability
  - Settings, changelog, stats, and backup dialogs support both themes

### Improved

- **Toggle Switch Design**: Enhanced visibility with purple borders and better contrast
- **Color Badge Readability**: 
  - Orange (CurseForge): `text-orange-600` (light) / `text-orange-400` (dark)
  - Green (Minecraft version): `text-green-600` (light) / `text-green-400` (dark)
  - Blue (Loader): `text-blue-600` (light) / `text-blue-400` (dark)
  - Purple (Forge/Fabric): `text-purple-600` (light) / `text-purple-400` (dark)
- **CSS Variables**: Root variables now default to light mode, with `.dark` class for dark mode

## [1.2.1] - 2026-01-20

### Fixed

- **GitHub Actions Build**: Fixed build failure on Windows, macOS, and Linux by adding Python 3.11 setup for better-sqlite3 native module compilation
- Resolved `ModuleNotFoundError: No module named 'distutils'` error in GitHub Actions workflow

### Notes

- **KubeJS Editor**: Currently experimental - may have bugs or incomplete functionality

## [1.2.0] - 2026-01-20

### Added

- **Instance Menu** - New dropdown menu in header for quick access to open/close instance actions
- **Modern UI Design** - Complete redesign with rounded corners, smooth animations, and modern styling
- **Purple Theme** - Consistent purple accent color throughout the app (with green for Minecraft versions)
- **Enhanced Notifications** - Improved toast notifications with gradients and better visibility
- **Better Hover Effects** - Clear visual feedback on all interactive elements
- **Animated Background Elements** - Subtle pulsing gradients on landing page
- **Glassmorphism Effects** - Modern card effects with backdrop blur

### Improved

- **Landing Page**: Cleaner, more compact design with better sized buttons and improved recent instances cards
- **Header**: Better organized with instance dropdown menu, purple color scheme, removed redundant buttons
- **ModCard**: Better borders, shadows, and hover effects with rounded-2xl corners
- **ModListItem**: Modern card design with rounded corners and improved selected state
- **ModSearch**: Enhanced input styling with better focus states
- **StatusBar**: Enhanced dialog design with improved animations
- **Loading Overlay**: Better backdrop and animations
- **Sidebar**: Gradient background and improved spacing
- **Buttons**: All buttons now have consistent hover effects and scale animations
- **KubeJS Button**: Changed from blue to purple to match theme

### Changed

- **Color Palette**: Unified purple and black theme throughout (green kept for Minecraft versions)
- **Border Radius**: Increased globally from 0.5rem to 0.75rem
- **Animations**: Added fadeIn, slideInRight, and improved transitions
- **Shadows**: Enhanced with colored glows matching element colors

### Fixed

- Fixed instance name not displaying properly above version badges in header
- Fixed text gradient visibility issues on landing page
- Fixed instance menu positioning to open next to the button

## [1.1.1] - 2026-01-13

### Added

- **Recursive Config Scanning** - Now scans config folders recursively to find configs in subfolders
- **Properties File Support** - Added support for `.properties` config files
- **Text File Support** - Added support for `.txt` config files with improved type detection
- **Bulk Server Config Migration** - New global button to migrate all server configs to default configs at once
- **Priority System** - Default configs now take priority over server configs to avoid duplicates

### Improved

- Better config detection logic for determining which mods have configs
- Fixed config list overflow issues - properly scrolls when there are many files
- Enhanced text file parsing with better type detection for visual editor
- Better handling of version-specific config folders (e.g., `forge-1_20`)
- Improved handling of shared config folders (e.g., Xaero's mods)

### Fixed

- Fixed null value warnings in text inputs
- Fixed Discord RPC connection error handling
- Fixed navigation issue when migrating server configs
- Fixed path argument type error in migration functionality
- Removed debug console logs for cleaner output

### UI/UX

- Removed unnecessary config badges for cleaner interface
- Better handling of mods with multiple config files
- Improved visual editor for all config file types

## [1.0.9] - 2026-01-13

### Added

- **Discord Rich Presence** - Show your current activity in Discord with dynamic status updates
  - Real-time display of instance name, mod count, and current activity
  - Shows "Loading mods..." during mod scanning
  - Displays config file name on hover when editing
  - Toggle in Settings to enable/disable
- **Keyboard Shortcuts** - Quick access to common actions
  - Ctrl+S: Save all configs
  - Ctrl+Shift+S: Save current config
  - Ctrl+Z: Undo changes
  - Ctrl+F: Focus search
  - Ctrl+,: Open settings
  - Esc: Close modals
- **Advanced Search** - Enhanced search capabilities
  - Search within config values, not just mod names
  - Filter by config type (boolean, number, string, enum, array)
  - Recent searches history
- **Config Change Tracking** - Track and manage configuration changes
  - Visual indicators for modified settings
  - One-click reset to default values
  - "Modified" badges on changed settings
- **Config Statistics** - Analytics for your editing sessions
  - Most changed settings tracking
  - Time spent editing
  - Mod usage statistics
  - Per-session tracking
- **Changelog Viewer** - Complete change history
  - Track what you changed and when
  - Per-session changelog organization
  - Undo entire sessions
  - Detailed metadata with timestamps
- **Update Checker** - Stay up to date
  - Automatic update check on startup
  - Manual check from Settings
  - Non-intrusive notifications
  - Direct download links

### Fixed

- **Enum Detection** - Properly parse and display enum values
  - Fixed regex patterns to detect "Allowed Values: A, B, C" format
  - Now correctly handles CC:Tweaked monitor_renderer and similar settings
  - Enums now render as dropdowns instead of text inputs
  - Support for multiple enum comment formats:
    - `Allowed Values: BEST, TBO, VBO`
    - `Valid Options: OPTION_A, OPTION_B`
    - `Options: CHOICE_1, CHOICE_2`
    - `Enum: TYPE_A, TYPE_B`
- **Settings Modal UI** - Improved visual design
  - Opaque background for better separation
  - Better contrast for toggle switches
  - Neutral borders instead of purple
  - Cleaner overall appearance

### Changed

- **Config Parsing** - Enhanced type inference
  - Better detection of enum patterns
  - Improved metadata extraction from comments
  - Smarter type inference with metadata support
- **UI Components** - Better user experience
  - Improved dropdown rendering for enums
  - Better validation for value changes
  - More informative tooltips

### Technical

- Enhanced TOML, JSON, and Properties parsers with consistent enum detection
- Added Discord RPC service with automatic reconnection
- Implemented keyboard shortcut system
- Added comprehensive state management for new features
- Improved error handling in config parsing
- Better TypeScript typing throughout

## [1.0.8] - Previous Release

- Previous features and fixes

---

[1.3.0]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.3.0
[1.2.2]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.2.2
[1.2.1]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.2.1
[1.2.0]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.2.0
[1.1.1]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.1.1
[1.0.9]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.0.9
[1.0.8]: https://github.com/MinecraftEvolve/MCED/releases/tag/v1.0.8
