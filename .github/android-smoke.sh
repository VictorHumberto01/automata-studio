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

# Mouse and keyboard: real events from adb, checked by the app itself (src-tauri/src/input-test.js).
# The emulator is a tablet held sideways, 2560x1600: the canvas covers x 112 to 1840 (device pixels), y 140 to 1500.
adb shell am force-stop "$PACKAGE"
adb shell am start -n "$PACKAGE/.MainActivity" --es test input
sleep 15
tap() { adb shell input mouse tap "$1" "$2"; sleep 1; }
drag() { adb shell input mouse swipe "$1" "$2" "$3" "$4" 700; sleep 1.5; }
key() { adb shell input keyevent "$@"; sleep 0.8; }
keys() { adb shell input keycombination "$@"; sleep 1; }
tap 1500 110                       # focus, on the empty part of the top bar (a click on the canvas would make a state)
key KEYCODE_S
tap 700 800; tap 1100 800; tap 1500 800
key KEYCODE_T
drag 700 800 1100 800
adb shell input text a; sleep 0.5
key KEYCODE_ENTER
keys KEYCODE_CTRL_LEFT KEYCODE_Z
keys KEYCODE_CTRL_LEFT KEYCODE_SHIFT_LEFT KEYCODE_Z
key KEYCODE_V
drag 1500 800 1500 1100
# Not every Android has "input scroll": then the app is told (F11) that the wheel can't be tried here
if adb shell input 2>&1 | grep -q "scroll"; then
  adb shell input mouse scroll 1000 1000 --axis VSCROLL,-3
else
  echo "::warning::This emulator can't send a mouse wheel: that check is skipped"
  key KEYCODE_F11
fi
sleep 1
key KEYCODE_F12
sleep 3
adb exec-out screencap -p > "$OUT/input.png"
adb logcat -d > "$OUT/logcat-input.txt"
grep -h "INPUT TEST" "$OUT/logcat-input.txt" | tail -3 || true
# The app covers the screen in green when every check passed, in red otherwise
adb exec-out screencap > "$RUNNER_TEMP/screen.raw"
COLOUR=$(python3 -c "
import struct,sys
d=open(sys.argv[1],'rb').read(); w,h=struct.unpack('<II',d[:8])
for header in (16,12):
    i=header+((h//2)*w+w//2)*4; r,g,b=d[i],d[i+1],d[i+2]
    if (r,g,b)!=(0,0,0): break
print(r,g,b)" "$RUNNER_TEMP/screen.raw")
echo "colour in the middle of the screen: $COLOUR"
read -r R G B <<< "$COLOUR"
if [ "$G" -gt 150 ] && [ "$R" -lt 80 ]; then echo "ANDROID INPUT OK"; else echo "::error::The mouse and keyboard test failed (see input.png)"; exit 1; fi
