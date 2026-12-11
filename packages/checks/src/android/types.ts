/**
 * What the Android layer shares: the one `Adb` interface and the plain data it returns. No behaviour lives here, so
 * every module of `android/` and every test can depend on it without depending on each other.
 * The contract is `specs/003-android-app-testing/contracts/surface-and-adb.md`; the recorded formats are in
 * `specs/003-android-app-testing/spike.md` and `fixtures/demo-app/recorded/`.
 */

/** One line of `adb devices -l`. */
export interface DeviceLine {
  /** `emulator-5554`, `192.168.1.9:5555`, or the literal `(no serial number)`. */
  readonly serial: string;
  /** `device`, `offline`, `unauthorized`, ... exactly as adb prints it. */
  readonly state: string;
  /** `product:`, `model:`, `device:`, `transport_id:` ... as key and value. */
  readonly fields: Readonly<Record<string, string>>;
}

/** The answer of `am start -W`. `Status: ok` is a start; an `Error:` line is not. */
export type StartResult =
  | { readonly ok: true; readonly activity: string | null }
  | { readonly ok: false; readonly reason: string };

/** The device properties Meyar may read, and nothing else. */
export const ALLOWED_PROPERTIES = [
  "ro.build.version.release",
  "ro.build.version.sdk",
  "persist.sys.locale",
  "ro.product.locale",
  "ro.boot.qemu",
  "ro.kernel.qemu",
] as const;
export type AllowedProperty = (typeof ALLOWED_PROPERTIES)[number];

/** The settings Meyar may read, and nothing else. Every one is a `settings get`. */
export const ALLOWED_SETTINGS = [
  { namespace: "system", name: "font_scale" },
  { namespace: "global", name: "window_animation_scale" },
  { namespace: "global", name: "transition_animation_scale" },
  { namespace: "global", name: "animator_duration_scale" },
] as const;
export type AllowedSetting = (typeof ALLOWED_SETTINGS)[number]["name"];

/** What the emulator says of its dark theme: on, off, or following the time of day. Meyar reads it and never sets it. */
export type NightMode = "yes" | "no" | "auto";

/** Link schemes a deep link may never use, whatever the pattern says. */
export const REFUSED_SCHEMES = [
  "intent",
  "javascript",
  "file",
  "content",
  "data",
  "tel",
  "sms",
  "mailto",
] as const;

/** What went wrong with an adb call, as a code and no device text. */
export type AdbErrorKind =
  | "adb_missing" // the program could not be started
  | "timeout" // the call was killed
  | "failed" // a non-zero exit where none is expected
  | "not_settled" // the dump reported that the screen has no idle state
  | "unreadable" // the dump had no XML, or a null root
  | "refused"; // the module refused the argument before any process started

export class AdbError extends Error {
  readonly kind: AdbErrorKind;
  constructor(kind: AdbErrorKind, message: string) {
    super(message);
    this.name = "AdbError";
    this.kind = kind;
  }
}

/**
 * The only sink: every operation the driver may ask of a device. There is no raw shell string, no install, no
 * `settings put`, no Enter key. The real one is `adb.ts`; the fake of the tests is `tests/support/fake-adb.ts`.
 */
export interface Adb {
  devices(): Promise<DeviceLine[]>;
  /** `exec-out uiautomator dump /dev/tty`, with the trailing success line removed: XML only. */
  dump(): Promise<string>;
  /** `exec-out screencap -p`: the PNG. */
  screenshot(): Promise<Uint8Array>;
  tap(x: number, y: number): Promise<void>;
  /** `input text`: `/^[0-9+]{1,20}$/` or it throws before any process starts. */
  typeDigits(text: string): Promise<void>;
  /** `KEYCODE_MOVE_END` then `KEYCODE_DEL` x (length + 2). */
  clearField(length: number): Promise<void>;
  /** `KEYCODE_TAB`: leaves a field. Never Enter, never D-pad centre. */
  tab(): Promise<void>;
  back(): Promise<void>;
  swipe(x1: number, y1: number, x2: number, y2: number): Promise<void>;
  /** `am start -W -a android.intent.action.VIEW -d URI PKG`: validated, and the package is always named. */
  openDeepLink(uri: string, pkg: string): Promise<StartResult>;
  /** `am force-stop PKG`. */
  stopApp(pkg: string): Promise<void>;
  /** `pidof PKG`: true when a process exists, false on exit 1, null when it cannot be read. */
  processRunning(pkg: string): Promise<boolean | null>;
  property(name: AllowedProperty): Promise<string | null>;
  /** `wm size`: the physical size. */
  displaySize(): Promise<{ readonly width: number; readonly height: number } | null>;
  setting(namespace: "system" | "global", name: AllowedSetting): Promise<string | null>;
  /** `cmd uimode night` with no argument, which only reads: the dark theme is yes, no, or auto; null when it cannot be read. */
  nightMode(): Promise<NightMode | null>;
  /** `dumpsys window displays`, as text. */
  windows(): Promise<string>;
  /** `dumpsys package PKG`, as text. */
  packageInfo(pkg: string): Promise<string>;
  /** `pm list packages`, matched on the whole `package:<pkg>` line. */
  installed(pkg: string): Promise<boolean>;
  /** `getprop` of one debug property (research 12): `""` when it is not set, null when it cannot be read. */
  debugProperty(name: DebugProperty): Promise<string | null>;
  /**
   * `setprop` of one debug property. The analytics property takes the package, `.none.` or `""`; a tag takes letters
   * only (at most 16), which covers `VERBOSE` and any earlier value. `""` is sent as `''` so the device sets it empty.
   */
  setDebugProperty(name: DebugProperty, value: string): Promise<void>;
  /** `logcat -c`: empties the log buffer. */
  clearLog(): Promise<void>;
  /**
   * `logcat -v epoch --pid <pid> -s FA FA-SVC` for the app's process, where the pid is read with `pidof`. Each line is
   * passed to `onLine`. Null when the app has no process. The stream ends when the process does, or on `stop()`.
   */
  logStream(pkg: string, onLine: (line: string) => void): Promise<LogStream | null>;
}

/** A running `logcat` stream: `ended` resolves when it closes; `stop()` kills it and waits for that. */
export interface LogStream {
  readonly ended: Promise<void>;
  stop(): Promise<void>;
}

/** The three debug properties of the app's analytics log (research 12). Meyar reads them and sets them, and no other. */
export const DEBUG_PROPERTIES = [
  "debug.firebase.analytics.app",
  "log.tag.FA",
  "log.tag.FA-SVC",
] as const;
export type DebugProperty = (typeof DEBUG_PROPERTIES)[number];

/** A rectangle in screen pixels, as the dump's `bounds="[l,t][r,b]"`. */
export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** One `<node>` of a dump. Every attribute is read as text, so nothing the app wrote is ever interpreted. */
export interface ScreenNode {
  /** Position in the dump: the logical order. */
  readonly order: number;
  readonly depth: number;
  /** `order` of the parent node, or null for the root. */
  readonly parent: number | null;
  /** `order` of each child, in dump order. */
  readonly children: readonly number[];
  readonly text: string;
  readonly resourceId: string;
  readonly className: string;
  readonly package: string;
  readonly contentDesc: string;
  readonly hint: string;
  readonly checkable: boolean;
  readonly checked: boolean;
  readonly clickable: boolean;
  readonly enabled: boolean;
  readonly focusable: boolean;
  readonly focused: boolean;
  readonly scrollable: boolean;
  readonly longClickable: boolean;
  readonly password: boolean;
  readonly selected: boolean;
  readonly bounds: Bounds;
  readonly drawingOrder: number;
}

/** The nodes of one dump. Immutable: everything resolved from it names its `id`. */
export interface Snapshot {
  readonly id: number;
  /** `Date.now()` when the dump was taken. */
  readonly takenAt: number;
  /** The package of the dump's root window, or null when the dump is empty. */
  readonly activePackage: string | null;
  readonly nodes: readonly ScreenNode[];
  /**
   * The `order` of each node that kept changing while the screen was read: a banner that turns over, a ticker. Absent
   * when the screen held still. A value is read only from nodes that are not in it (`moving.ts`).
   */
  readonly moving?: ReadonlySet<number>;
  /** With `moving`: the other dumps of the check, oldest first, so that what left the screen can be told. */
  readonly earlier?: readonly Snapshot[];
}

/** The focused window and focused app of `dumpsys window displays`, each a package name or null. */
export interface Foreground {
  readonly package: string | null;
  readonly focusedApp: string | null;
}
