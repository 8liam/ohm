# Release runbook

Ohm releases are built on a maintainer's Mac and published to GitHub Releases on `8liam/ohm`. CI does not build them. The repository is public so the desktop updater can read releases without a token.

## Cut a macOS release

1. Merge to `main` and check out its tip. The Rust toolchain must be on `PATH` (`rustup` from Homebrew puts `cargo` in `/opt/homebrew/opt/rustup/bin`).
2. Build: `node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --build-version <x.y.z> --output-dir <dir>`. It writes `Ohm-<x.y.z>-arm64.dmg` and `Ohm-<x.y.z>-arm64.zip`.
3. Write `SHA256SUMS.txt` with `shasum -a 256` over both files.
4. Create the release as a draft on the `main` commit, upload the three files, then publish it as latest. Large uploads can time out; retry the single asset with `gh release upload --clobber`.

Keep the asset names. The updater finds `Ohm-<version>-<arch>.zip` on macOS and `.exe` on Windows, and refuses any asset without the sha256 digest GitHub records on upload.

## How the desktop updater installs

The app checks `releases/latest` 15 seconds after launch and every 30 minutes, and downloads a newer release in the background.

- **macOS, unsigned:** Ohm unpacks the zip with `ditto`, checks the bundle's version, and on "Restart to update" quits. A detached script waits for the old process to exit, swaps the bundle in with renames, and relaunches. An app the updater cannot write to, such as one run from the DMG, gets the release page instead.
- **Windows:** the NSIS installer runs silently on quit and relaunches Ohm.

## Signing macOS builds later

Unsigned builds need right-click, then Open, on first launch. Signing and notarizing removes that, and the swap updater keeps working, since it replaces the whole bundle. To switch:

1. Join the Apple Developer Program and create a Developer ID Application certificate.
2. Set `T3CODE_DESKTOP_SIGNED=true`, plus `CSC_LINK` (base64 `.p12`), `CSC_KEY_PASSWORD`, and `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` for notarization, when you run the build.
3. Remove the passkey requirement first. Signed builds still expect `T3CODE_APPLE_TEAM_ID`, a provisioning profile and Clerk passkey domains, which T3 Connect needed and Ohm does not (`resolveMacPasskeySigningConfiguration` in `scripts/build-desktop-artifact.ts`).
4. Optional: move to `electron-updater` (Squirrel.Mac), as T3 Code does. It needs signed builds and a `latest-mac.yml` on each release. The removed integration is in git history before commit `cff0655b14`.

## Windows payload topology and update validation

Windows packages the bundled server and its unpacked native modules in `resources/server.asar` (+ `server.asar.unpacked`) and embeds the matching-architecture Linux CLI archive as `resources/wsl-runtime.tar.gz` + SHA-256 sidecar (passed via `--wsl-runtime`). Avoid whole-package smart unpacking (keeps unpacked file counts and NSIS differential blockmaps bounded). `scripts/build-desktop-artifact.ts` enforces all structural, native-load, and WSL archive checks at build time.
