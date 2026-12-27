# Making a release

1. In the platform repo, tag the version to ship (`v1.0.0-beta.N`). It must already be on the website and working.
2. Here, on a branch: put the tag in `PLATFORM_VERSION`, raise `version` in `package.json` and `package-lock.json`, then run `npm test`.
3. Merge, then push the tag `vX.Y.Z` on that commit. The tag and `package.json` must agree.
4. `.github/workflows/build.yml` runs `npm test`, builds everything and makes a **draft** release:

   | System | Files |
   | --- | --- |
   | macOS (Apple silicon and Intel) | `.dmg`, `.zip` |
   | Windows x64 | `.exe` (NSIS) |
   | Linux x64 | `.AppImage`, `.deb` |

   plus a `SHA256SUMS` file for each.
5. Install the draft on at least one real computer: setup, Verify, Upload to a real board, Serial Monitor, the offline playground.
6. Publish it. While in beta, tick "Set as a pre-release".

For a test build without a release, run "Build installers" by hand from the Actions tab.

## What depends on a release

- The website's Download button picks the newest release by **installer file names** (`js/cairo_download.js` in the platform repo). Changing `artifactName` in `package.json` breaks it.
- Installed agents check GitHub for a newer version and offer a link. They do not update themselves.
- Dependabot opens update pull requests. **No tests run on pull requests**: run `npm test` yourself before merging, and open the app after an Electron update.
