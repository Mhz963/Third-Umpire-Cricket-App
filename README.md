# Third Umpire

An offline cricket umpiring game for Android phones. Each ball brings a decision (LBW, caught behind, run-out,
stumping, wide, no-ball, backing up). You make the call, and a broadcast-style review shows whether you got it right.
The game is three.js in a full-screen WebView; the players, their animations and the grounds are made in Blender.

## Get the APK

- **Latest build:** [third-umpire-demo.apk](https://github.com/Mhz963/Third-Umpire-Cricket-App/releases/download/demo-apk/third-umpire-demo.apk)
  (Android 7 or newer). Open it on the phone and allow installing apps from your browser or file manager when asked.
- **Build a new one from the browser:** [Actions, Build APK](https://github.com/Mhz963/Third-Umpire-Cricket-App/actions/workflows/build-apk.yml),
  then **Run workflow**. It also runs by itself when a push changes the game or the app. It takes a few minutes; the
  APK replaces the one in the release `demo-apk` (same link as above) and is kept in the run's artifacts.
- **Signing:** the signing key is not in this repo. With the `DEMO_KEYSTORE_B64` secret set (Settings, Secrets and
  variables, Actions: the key file in base64), GitHub signs with the project's demo key, so a new build installs over
  the old one. Without it, each build gets a key of its own, and an earlier install has to be removed first.

## Run it on a PC

- `pnpm install`, then `pnpm dev`, and open http://127.0.0.1:5180/phone.html (`?ui=0` hides the developer panel).
  On a phone-sized or touch screen the game fills the display, with no drawn phone frame; `?frame=0` shows that here.
- **Build the APK here:** `bash tools/android/build_apk.sh` makes `apps/android/build/third-umpire-demo.apk`. It needs
  the Android SDK (build-tools 35, platform android-34; `ANDROID_HOME`, else `D:/Android/sdk`), a JDK 17 and Python 3.
  No Gradle. How it works: `docs/PLAN.md`, "Phone layout and the Android demo app".

## What's where

- `apps/preview`: the game (three.js, Vite). `src/phone/` is the phone screen and its menus, `src/lib/` the 3D world
  and the rules, `public/assets/` the packed models, textures and sounds.
- `apps/android`: the Android app, a full-screen WebView that serves the game from inside the APK, offline.
- `art/`: the Blender files, the sources (audio, sky, fonts, Quaternius models) and the exports. `tools/blender/`
  makes the players, their animations and the grounds; `tools/assets/` packs them for the game.
- `docs/`: `PLAN.md` (decisions, and every milestone as delivered), `CREDITS.md` (every third-party asset and its
  licence), `ASSETS.md`, `SCENARIOS.md`, and screenshots in `shots/` and `looks/`.

Not in this repo: the voice model (Kokoro-82M, 354 MB: over GitHub's file limit, and unused since the voice was
removed; see `art/src/voice/SOURCE.md`), the reference pictures collected from elsewhere, and the signing key.

Third-party assets keep their own licences: see `docs/CREDITS.md`.
