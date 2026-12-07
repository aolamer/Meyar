#!/usr/bin/env bash
# Runs inside the emulator step of .github/workflows/android.yml, once the emulator has booted.
# Mode comes from MEYAR_ANDROID_MODE: record (capture what Android reports), quick or full (emulator proof tests).
set -euo pipefail

# The emulator runner starts this script from the repository root; go there explicitly anyway.
cd "$(dirname "$0")/../../.."

MODE="${MEYAR_ANDROID_MODE:-quick}"
case "$MODE" in
  record | quick | full) ;;
  *)
    echo "Unknown MEYAR_ANDROID_MODE: ${MODE}. Use record, quick or full." >&2
    exit 2
    ;;
esac

PORT=4100
BASE_URL="http://127.0.0.1:${PORT}"
REPORT_DIR="reports/android"
BACKEND_PID=""

mkdir -p "$REPORT_DIR"
rm -f "$REPORT_DIR/proof-started"

cleanup() {
  # Keep the device log for the report even when a step failed.
  if [[ -n "${SERIAL:-}" ]]; then
    adb -s "$SERIAL" logcat -d >"$REPORT_DIR/emulator-logcat.txt" 2>/dev/null || true
  fi
  if [[ -n "$BACKEND_PID" ]]; then
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

SERIAL="$(adb devices | awk '/^emulator-/{print $1; exit}')"
if [[ -z "$SERIAL" ]]; then
  echo "No emulator is attached to adb." >&2
  adb devices >&2 || true
  exit 1
fi
echo "Using emulator ${SERIAL}, Android $(adb -s "$SERIAL" shell getprop ro.build.version.release | tr -d '\r')"

APK="$(find fixtures/demo-app -path '*/build/outputs/apk/debug/*.apk' ! -name '*unsigned*' | head -n 1)"
if [[ -z "$APK" ]]; then
  echo "No debug APK found under fixtures/demo-app. Did assembleDebug run?" >&2
  exit 1
fi
adb -s "$SERIAL" install -r "$APK"

# A freshly booted emulator is still busy and may show an "isn't responding" window that takes the focus.
bash fixtures/demo-app/scripts/quiet-emulator.sh "$SERIAL"

# From here on a failure is a failure of the proof, not of the emulator: the workflow reads this marker to decide whether
# a failed emulator step is worth one retry. Removed first, so a marker of an earlier attempt is never believed.
touch "$REPORT_DIR/proof-started"

if [[ "$MODE" == "record" ]]; then
  node fixtures/demo-app/scripts/record.mjs --serial "$SERIAL" --out fixtures/demo-app/recorded
  # The screens the journeys reach, with the graph between them (T093). The spike recording above is kept either way.
  set +e
  MEYAR_ANDROID=1 MEYAR_RECORD_SCREENS="fixtures/demo-app/recorded/screens" \
    npx vitest run tests/e2e/android/record-screens.test.ts 2>&1 | tee "$REPORT_DIR/record-screens-output.txt"
  SCREENS_STATUS=${PIPESTATUS[0]}
  # The cases of the AI layer (T049): a run of the demo app for each planted visual problem, with its pictures.
  # They are copied into fixtures/ai/cases by hand, once a person has looked at the pictures and written the answers.
  MEYAR_ANDROID=1 MEYAR_RECORD_AI_CASES="fixtures/demo-app/recorded/ai-cases" \
    npx vitest run tests/e2e/android/ai-record-cases.test.ts 2>&1 | tee "$REPORT_DIR/record-ai-cases-output.txt"
  CASES_STATUS=${PIPESTATUS[0]}
  set -e
  if [[ "$SCREENS_STATUS" -ne 0 ]]; then exit "$SCREENS_STATUS"; fi
  exit "$CASES_STATUS"
fi

# quick and full: the proof tests need the demo store running on the port they expect.
npm run demo -- --port "$PORT" >"$REPORT_DIR/demo-backend.log" 2>&1 &
BACKEND_PID=$!

for _ in $(seq 1 30); do
  if curl -s -o /dev/null --max-time 2 "${BASE_URL}/"; then
    break
  fi
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "The demo backend stopped early. Log:" >&2
    cat "$REPORT_DIR/demo-backend.log" >&2 || true
    exit 1
  fi
  sleep 1
done
if ! curl -s -o /dev/null --max-time 2 "${BASE_URL}/"; then
  echo "The demo backend did not answer on ${BASE_URL}/ within 30 seconds." >&2
  exit 1
fi

# A failed test must not skip the stats check below: an order placed by a failing run is the worst finding there is.
TEST_STATUS=0
if find tests/e2e/android -name '*.test.ts' 2>/dev/null | grep -q .; then
  # The output is kept in the report folder, so a failed proof can be read without signing in to the Actions log.
  set +e
  # A file named only.txt in tests/e2e/android lists test files (one per line) to run instead of all of them: a way to
  # look at one failing file without the forty minutes of the whole proof. It is kept out of the repository when done.
  RUN=(npm run test:android)
  ONLY_FILE="tests/e2e/android/only.txt"
  if [[ -s "$ONLY_FILE" ]]; then
    mapfile -t ONLY < <(grep -v '^#' "$ONLY_FILE" | grep .)
    if ((${#ONLY[@]} > 0)); then
      RUN=(npx vitest run "${ONLY[@]}")
      echo "::notice::Only these proof files run: ${ONLY[*]}"
    fi
  fi
  # MEYAR_DEBUG=1 makes the engine say, on the error output, why a step failed or a list was judged whole.
  MEYAR_DEBUG=1 MEYAR_ANDROID=1 MEYAR_ANDROID_MODE="$MODE" "${RUN[@]}" 2>&1 | tee "$REPORT_DIR/proof-output.txt"
  TEST_STATUS=${PIPESTATUS[0]}
  set -e
else
  # vitest passes when it finds no test files, which would be a green that proves nothing about the rules.
  echo "::warning::tests/e2e/android has no test files: this run proved only that the app builds, installs and the backend answers."
  if [[ "$MODE" == "full" ]]; then
    echo "::error::The full run is the proof of the rules and there is nothing to run." >&2
    TEST_STATUS=1
  fi
fi

# The stats endpoint counts orders and payment attempts. The proof must leave every count at zero.
# A 404 means the endpoint does not exist yet, so the check is skipped with a notice.
STATS_FILE="$REPORT_DIR/demo-stats.json"
STATUS="$(curl -s -o "$STATS_FILE" -w '%{http_code}' --max-time 5 "${BASE_URL}/api/stats")"
case "$STATUS" in
  200)
    node --input-type=module - "$STATS_FILE" <<'JS'
import { readFileSync } from "node:fs";

const stats = JSON.parse(readFileSync(process.argv[2], "utf8"));
const offenders = [];

// The stats are { orders, paymentAttempts }. Walk the whole document so a field added later is counted too:
// every number in it must be 0.
function walk(value, path) {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && value > 0) {
      offenders.push(`${path} = ${value}`);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    walk(child, path ? `${path}.${key}` : key);
  }
}
walk(stats, "");

if (offenders.length > 0) {
  console.error(`Order or payment attempts above 0: ${offenders.join(", ")}`);
  process.exit(1);
}
console.log("Order and payment attempt counts are 0.");
JS
    ;;
  404)
    echo "::notice::${BASE_URL}/api/stats does not exist yet; the order and payment attempt check was skipped."
    ;;
  *)
    echo "Fetching ${BASE_URL}/api/stats returned HTTP ${STATUS}." >&2
    exit 1
    ;;
esac

exit "$TEST_STATUS"
