#!/usr/bin/env bash
# Installs the APK on the emulator, opens it, and checks that it is still up and showing something.
set -euo pipefail
APK="$1"
OUT="$(dirname "$APK")"
PACKAGE=com.automatastudio.app
adb install -r "$APK"
adb logcat -c
adb shell monkey -p "$PACKAGE" -c android.intent.category.LAUNCHER 1
sleep 30
adb exec-out screencap -p > "$OUT/screen.png"
adb logcat -d > "$OUT/logcat.txt"
if ! adb shell pidof "$PACKAGE" > /dev/null; then
  echo "::error::The app is not running 30 seconds after it was opened"
  grep -E "FATAL|AndroidRuntime|panicked" "$OUT/logcat.txt" | head -50 || true
  exit 1
fi
if grep -E "FATAL EXCEPTION|panicked at" "$OUT/logcat.txt"; then
  echo "::error::The app crashed"
  exit 1
fi
# A screen that is all one colour means the page never showed
COLOURS=$(python3 -c "import sys,zlib,struct;d=open(sys.argv[1],'rb').read();print(len(set(d[i:i+64] for i in range(1000,len(d)-64,4096))))" "$OUT/screen.png")
echo "distinct parts of the screen: $COLOURS"
[ "$COLOURS" -gt 5 ]
echo "ANDROID SMOKE OK"
