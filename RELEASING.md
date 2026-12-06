# Releasing

Releases are built and published by GitHub Actions (`.github/workflows/release.yml`).

1. Bump `version` in `package.json` (and `package-lock.json`), add the section to `CHANGELOG.md` and write
   `RELEASE_NOTES_<version>.md`.
2. Merge to `main`, then tag and push:
   ```bash
   git tag v1.4.0
   git push origin v1.4.0
   ```
3. The workflow then
   - checks that the tag matches `package.json` and that the release notes file exists,
   - runs lint, both type-checks and the unit tests,
   - builds the MCED-Remote agent jar,
   - builds the Windows (installer + portable), macOS and Linux packages and uploads them to a draft release,
   - attaches `mced-remote.jar`, fills in the release notes from `RELEASE_NOTES_<version>.md` and publishes the release.

Builds use Node 22 and Java 17. A failed check stops everything before any package is built. Builds are not code-signed until signing
certificates are added as repository secrets (see `SECURITY.md`).
