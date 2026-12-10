#!/usr/bin/env bash
# Waits until a freshly booted emulator is idle, then returns. Used by ci-android.sh before the proof starts.
#
# Why: for a while after boot the emulator is still starting system processes, and on a CI runner the launcher can miss
# its deadline, so the system puts an "isn't responding" window in front of everything. That window takes the focus, the
# app is no longer in front, and Meyar rightly stops (it never presses anything in a window it cannot name). The proof is
# about the app, not about how fast a runner boots, so it starts only once the home screen holds the focus steadily.
#
# It only waits and, when a "not responding" window is up, closes it. It never fails: after the limit it says so and
# returns, and the proof shows what it finds.
set -uo pipefail

SERIAL="${1:?usage: quiet-emulator.sh <emulator serial>}"
STEADY_NEEDED=5   # looks in a row with the home screen in front (2 s apart)
LOOKS=120         # at most about four minutes

device() { adb -s "$SERIAL" "$@"; }
focus() { device shell dumpsys window displays 2>/dev/null | tr -d '\r' | grep -m1 'mCurrentFocus' | sed 's/^ *//'; }

# Taps the middle of the "Wait" button of a not-responding window, if the screen shows one.
tap_wait() {
  local bounds
  bounds="$(device exec-out uiautomator dump /dev/tty 2>/dev/null | sed 's/></>\n</g' | grep 'text="Wait"' | grep -o 'bounds="[^"]*"' | head -n 1)"
  if [[ "$bounds" =~ \[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\] ]]; then
    device shell input tap $(((BASH_REMATCH[1] + BASH_REMATCH[3]) / 2)) $(((BASH_REMATCH[2] + BASH_REMATCH[4]) / 2))
  fi
}

device shell input keyevent KEYCODE_HOME >/dev/null 2>&1 || true

steady=0
for look in $(seq 1 "$LOOKS"); do
  line="$(focus)"
  if grep -qiE "Application Not Responding|isn't responding" <<<"$line"; then
    echo "A not-responding window has the focus (look ${look}); closing it: ${line}"
    device shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
    sleep 1
    if grep -qiE "Application Not Responding|isn't responding" <<<"$(focus)"; then
      tap_wait
    fi
    steady=0
  elif grep -qi 'launcher' <<<"$line"; then
    steady=$((steady + 1))
  else
    steady=0
  fi
  if [[ "$steady" -ge "$STEADY_NEEDED" ]]; then
    echo "The emulator is idle: the home screen held the focus for ${STEADY_NEEDED} looks in a row (look ${look})."
    exit 0
  fi
  sleep 2
done
echo "::warning::The emulator was not idle after ${LOOKS} looks; the last focus was: $(focus)"
exit 0
