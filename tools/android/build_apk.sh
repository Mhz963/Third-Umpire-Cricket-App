#!/usr/bin/env bash
# Builds the Android demo app: the game's web build (apps/preview/dist) inside a small full-screen WebView app
# (apps/android), signed with a debug key so it installs on any phone that allows apps from outside the Play Store.
#
#   bash tools/android/build_apk.sh        -> apps/android/build/third-umpire-demo.apk
#
# Needs the Android SDK (build-tools 35, platform android-34; ANDROID_HOME, else D:/Android/sdk), a JDK 17+ and
# Python 3 on PATH. No Gradle: aapt2 (resources), javac and d8 (code), zipalign and apksigner. The version is the
# manifest's (raise android:versionCode there so a newer build installs over an older one); VERSION_CODE=n overrides
# it. Runs in Git Bash on Windows, and on Linux in GitHub's build (.github/workflows/build-apk.yml).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/d/Android/sdk}}"
BT="$SDK/build-tools/${BUILD_TOOLS:-35.0.0}"
JAR="$SDK/platforms/${PLATFORM:-android-34}/android.jar"
APP="$ROOT/apps/android"
OUT="$APP/build"
VERSION_CODE="${VERSION_CODE:-}"
# the SDK's tools are .exe and .bat files on Windows, plain programs and scripts on Linux and macOS
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) EXE=.exe BAT=.bat ;;
  *) EXE= BAT= ;;
esac
AAPT2="$BT/aapt2$EXE" D8="$BT/d8$BAT" ZIPALIGN="$BT/zipalign$EXE" APKSIGNER="$BT/apksigner$BAT"
PY="$(command -v python || command -v python3 || true)"
for f in "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER" "$JAR"; do
  [ -e "$f" ] || { echo "missing: $f"; exit 1; }
done
command -v javac >/dev/null || { echo "missing: a JDK (javac) on PATH"; exit 1; }
[ -n "$PY" ] || { echo "missing: Python 3 on PATH"; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex"

echo "1/5 the game (web build)"
(cd "$ROOT" && pnpm build >/dev/null)

echo "2/5 manifest and resources"
"$AAPT2" compile --dir "$APP/res" -o "$OUT/res.zip"
"$AAPT2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$APP/AndroidManifest.xml" \
  ${VERSION_CODE:+--version-code "$VERSION_CODE" --replace-version} "$OUT/res.zip"

echo "3/5 code"
javac --release 8 -Xlint:-options -nowarn -cp "$JAR" -d "$OUT/classes" $(find "$APP/src" -name '*.java')
"$D8" --release --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

echo "4/5 the APK"
"$PY" -I "$ROOT/tools/android/pack_apk.py" "$OUT/base.apk" "$OUT/dex/classes.dex" "$ROOT/apps/preview/dist" \
  "$OUT/unsigned.apk"
"$ZIPALIGN" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "5/5 signing"
# The usual Android debug key (its public, conventional passwords): fine for a demo, not for the Play Store. The key
# file stays out of git; GitHub's build writes it from the DEMO_KEYSTORE_B64 secret, else a new one is made here.
KS="$APP/demo-debug.keystore"
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass android -keypass android -alias androiddebugkey \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
"$APKSIGNER" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --out "$OUT/third-umpire-demo.apk" "$OUT/aligned.apk"
"$APKSIGNER" verify "$OUT/third-umpire-demo.apk"
rm -f "$OUT/unsigned.apk" "$OUT/aligned.apk" "$OUT/base.apk" "$OUT/res.zip"
ls -la "$OUT/third-umpire-demo.apk"
