import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectProject, environmentOf } from "../src/config/detect.js";
import {
  buildConfig,
  interview,
  MAX_QUESTIONS,
  QUESTIONS,
  renderConfig,
} from "../src/config/init.js";
import { androidOf, iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { TEST_ORDER_DAYS, testOrderConfirmation } from "../src/config/watch.js";
import { FileError } from "../src/files.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-config-"));
  created.push(dir);
  return dir;
}
function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

const BASE = `version: 1
mode: builder
countries: [SA]
`;

describe("meyar.config.yaml", () => {
  it("reads a minimal config and turns it into a profile", () => {
    const file = write(scratch(), "meyar.config.yaml", BASE);
    const profile = profileOf(loadConfig(file));
    expect(profile.countries).toEqual(["SA"]);
    expect(profile.mode).toBe("builder");
    expect(profile.stage).toBeNull();
    expect(profile.scope).toBeNull();
  });

  it("reads every answer the interview records", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}target: { url: "http://localhost:3000", environment: local }
project: { business_type: store, customer_type: b2c }
languages: [ar, en]
payment_methods: [mada, apple-pay]
stage: pre_launch
flags: [vat_registered]
scope: [checkout, payments]
`,
    );
    const profile = profileOf(loadConfig(file));
    expect(profile).toMatchObject({
      customerType: "b2c",
      businessType: "store",
      languages: ["ar", "en"],
      paymentMethods: ["mada", "apple-pay"],
      stage: "pre_launch",
      flags: ["vat_registered"],
      environment: "local",
      scope: ["checkout", "payments"],
    });
  });

  it("refuses an unknown field, a bad country and a bad flag, naming the line", () => {
    const dir = scratch();
    const unknown = write(dir, "a.yaml", `${BASE}secret: 1\n`);
    expect(() => loadConfig(unknown)).toThrow(FileError);
    const country = write(dir, "b.yaml", "version: 1\nmode: builder\ncountries: [Saudi]\n");
    expect(() => loadConfig(country)).toThrow(/two-letter country/u);
    const flag = write(dir, "c.yaml", `${BASE}flags: [Vat Registered]\n`);
    try {
      loadConfig(flag);
      throw new Error("loaded");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
    expect(() => loadConfig(path.join(dir, "missing.yaml"))).toThrow(/cannot be read/u);
  });

  it("keeps research and monitor as recorded modes", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      "version: 1\nmode: research\ncountries: [SA]\n",
    );
    expect(profileOf(loadConfig(file)).mode).toBe("research");
  });

  it("audit mode on a store that is not local needs its address and a permission date", () => {
    const dir = scratch();
    const noUrl = write(dir, "a.yaml", "version: 1\nmode: audit\ncountries: [SA]\n");
    expect(() => loadConfig(noUrl)).toThrow(/needs target\.url/u);
    const noPermission = write(
      dir,
      "b.yaml",
      'version: 1\nmode: audit\ncountries: [SA]\ntarget: { url: "https://shop.example.sa" }\n',
    );
    expect(() => loadConfig(noPermission)).toThrow(/permission\.confirmed/u);
    const ok = write(
      dir,
      "c.yaml",
      'version: 1\nmode: audit\ncountries: [SA]\ntarget: { url: "https://shop.example.sa" }\npermission: { confirmed: 2026-12-06 }\n',
    );
    expect(() => loadConfig(ok)).not.toThrow();
    const local = write(
      dir,
      "d.yaml",
      'version: 1\nmode: audit\ncountries: [SA]\ntarget: { url: "http://localhost:3000", environment: local }\n',
    );
    expect(() => loadConfig(local)).not.toThrow();
  });
});

describe("what init learns from a project", () => {
  function project(): string {
    const dir = scratch();
    write(
      dir,
      "package.json",
      JSON.stringify({
        dependencies: { next: "15.0.0", moyasar: "1.0.0" },
        scripts: { dev: "next dev -p 4010" },
      }),
    );
    write(dir, "src/pay.ts", 'export const methods = ["mada", "apple pay"]; // price in SAR\n');
    write(
      dir,
      "src/home.html",
      '<html lang="ar" dir="rtl"><body>مرحبا بكم في متجرنا</body></html>',
    );
    write(dir, "locales/en.json", "{}");
    write(dir, "src/vat.ts", 'export const vat = "300000000000003";\n');
    // A secret file must never be opened, whatever it holds.
    write(dir, ".env", "STRIPE_KEY=sk_live_x\nNOTE=tabby and tamara and AED\n");
    write(dir, "node_modules/x/index.js", "tabby AED");
    return dir;
  }

  it("finds the framework, port, language, country, payment methods and gateway", () => {
    const found = detectProject(project());
    expect(found.framework).toBe("Next.js");
    expect(found.devUrl).toBe("http://localhost:4010");
    expect(found.languages).toEqual(["ar", "en"]);
    expect(found.countries).toEqual(["SA"]);
    expect(found.paymentMethods).toEqual(["apple-pay", "mada"]);
    expect(found.gateways).toEqual(["moyasar"]);
    expect(found.vatNumberFound).toBe(true);
  });

  it("never opens a .env file or node_modules, and keeps labels, not file content", () => {
    const found = detectProject(project());
    expect(found.countries).not.toContain("AE");
    expect(found.paymentMethods).not.toContain("tabby");
    const text = JSON.stringify(found.evidence);
    expect(text).not.toContain("sk_live");
    expect(text).not.toContain("300000000000003");
  });

  it("returns empty answers for an empty folder", () => {
    const found = detectProject(scratch());
    expect(found).toMatchObject({ framework: null, devUrl: null, filesScanned: 0 });
    expect(found.languages).toEqual([]);
  });

  it("tells a local address, a preview and the live site apart", () => {
    expect(environmentOf("http://localhost:3000")).toBe("local");
    expect(environmentOf("http://127.0.0.1:8080/x")).toBe("local");
    expect(environmentOf("https://shop-git-fix.vercel.app")).toBe("preview");
    expect(environmentOf("https://staging.shop.sa")).toBe("preview");
    expect(environmentOf("https://shop.sa")).toBe("production");
    expect(environmentOf("not an address")).toBe("production");
  });

  it("does not take a public name for this machine because it starts with 127.", () => {
    expect(environmentOf("http://127.evil.example/")).toBe("production");
    expect(environmentOf("http://127.0.0.1.evil.example/")).toBe("production");
    expect(environmentOf("http://127.0.0.1/")).toBe("local");
    expect(environmentOf("http://[::1]:3000/")).toBe("local");
    expect(environmentOf("http://app.localhost/")).toBe("local");
  });
});

describe("the init interview", () => {
  const nothing = detectProject(scratch());

  it("asks eight questions at most", () => {
    expect(QUESTIONS.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });

  it("takes the defaults without asking when there is nobody to ask", async () => {
    const answers = await interview(nothing, {}, null);
    expect(answers).toMatchObject({
      mode: "builder",
      url: null,
      countries: ["SA"],
      customerType: "b2c",
      languages: ["ar", "en"],
      paymentMethods: [],
      stage: "pre_launch",
      vatRegistered: false,
      permissionConfirmed: false,
    });
  });

  it("never asks about what was given", async () => {
    const asked: string[] = [];
    const answers = await interview(
      nothing,
      { mode: "builder", countries: ["AE"], stage: "live" },
      async (prompt) => {
        asked.push(prompt);
        return prompt.startsWith("What should a plain") ? "all" : "";
      },
    );
    // Scope is asked too, after the eight questions: one more than the questions of QUESTIONS.
    expect(asked).toHaveLength(QUESTIONS.length - 3 + 1);
    expect(answers).toMatchObject({ countries: ["AE"], stage: "live" });
  });

  it("asks again on a wrong answer and stops after three", async () => {
    let calls = 0;
    const retry = await interview(nothing, {}, async (prompt) => {
      if (prompt.startsWith("Which mode")) {
        calls += 1;
        return calls < 3 ? "wizard" : "audit";
      }
      if (prompt.startsWith("What should a plain")) return "all";
      return prompt.includes("Do you own") ? "yes" : "";
    });
    expect(retry.mode).toBe("audit");
    await expect(
      interview(nothing, {}, async (prompt) => (prompt.startsWith("Which mode") ? "wizard" : "")),
    ).rejects.toThrow(/mode:/u);
  });

  it("uses what was detected as the default", async () => {
    const dir = scratch();
    write(dir, "package.json", JSON.stringify({ dependencies: { vite: "1" } }));
    write(dir, "a.ts", "const m = 'mada'; const c = 'SAR';");
    const answers = await interview(detectProject(dir), {}, null);
    expect(answers.url).toBe("http://localhost:5173/");
    expect(answers.paymentMethods).toEqual(["mada"]);
  });

  it("audit mode asks for the permission, and no config is written without it", async () => {
    const refused = await interview(
      nothing,
      { mode: "audit", url: "https://shop.sa/" },
      async (prompt) =>
        prompt.startsWith("What should a plain")
          ? "all"
          : prompt.includes("Do you own")
            ? "no"
            : "",
    );
    expect(refused.permissionConfirmed).toBe(false);
    expect(() => buildConfig(refused, "2026-12-06")).toThrow(/confirmation/u);
    const allowed = await interview(
      nothing,
      { mode: "audit", url: "https://shop.sa/" },
      async (prompt) =>
        prompt.startsWith("What should a plain")
          ? "all"
          : prompt.includes("Do you own")
            ? "yes"
            : "",
    );
    expect(buildConfig(allowed, "2026-12-06").permission).toEqual({ confirmed: "2026-12-06" });
  });
});

describe("the config init writes", () => {
  it("loads again as the same profile, with what was detected as comments", async () => {
    const dir = scratch();
    write(dir, "package.json", JSON.stringify({ dependencies: { next: "1" } }));
    write(dir, "a.ts", "const m = 'mada'; const c = 'SAR';");
    const detected = detectProject(dir);
    const answers = await interview(detected, { vatRegistered: true }, null);
    const config = buildConfig(answers, "2026-12-06");
    const text = renderConfig(config, detected);
    expect(text).toMatch(/^# Meyar project profile/u);
    expect(text).toMatch(/# {3}framework: package\.json: next/u);
    const file = write(scratch(), "meyar.config.yaml", text);
    const profile = profileOf(loadConfig(file));
    expect(profile.flags).toEqual(["vat_registered"]);
    expect(profile.environment).toBe("local");
    expect(profile.paymentMethods).toEqual(["mada"]);
  });

  it("says that monitor is coming soon and that research runs with its own command", () => {
    const config = buildConfig(
      {
        mode: "research",
        url: null,
        countries: ["SA"],
        customerType: "b2c",
        languages: ["ar"],
        paymentMethods: [],
        stage: "prototype",
        vatRegistered: false,
        permissionConfirmed: false,
      },
      "2026-12-06",
    );
    expect(renderConfig(config, null)).toMatch(/meyar research <address>/u);
    expect(renderConfig(config, null)).not.toMatch(/coming soon: it is recorded/u);
    expect(renderConfig({ ...config, mode: "monitor" }, null)).toMatch(
      /monitor mode is coming soon/u,
    );
  });
});

describe("meyar.config.yaml: the android block", () => {
  const ANDROID = `android:
  app: dev.meyar.demo.store
  backend:
    url: http://10.0.2.2:4100
    confirmed_not_production: 2026-12-06
`;

  it("reads the android block, with signed_in false by default", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${ANDROID}`);
    const config = loadConfig(file);
    expect(config.android).toEqual({
      app: "dev.meyar.demo.store",
      backend: { url: "http://10.0.2.2:4100", confirmed_not_production: "2026-12-06" },
      signed_in: false,
    });
    expect(androidOf(config)).toEqual(config.android);
  });

  it("reads signed_in and an emulator serial when they are given", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}${ANDROID}  signed_in: true\n  serial: emulator-5554\n`,
    );
    const config = loadConfig(file);
    expect(config.android).toMatchObject({ signed_in: true, serial: "emulator-5554" });
  });

  it("a config without android stays valid, and androidOf says so", () => {
    const config = loadConfig(write(scratch(), "meyar.config.yaml", BASE));
    expect(config.android).toBeUndefined();
    expect(androidOf(config)).toBeNull();
  });

  it("a web run ignores the block: the profile is the same with or without it", () => {
    const dir = scratch();
    const plain = profileOf(loadConfig(write(dir, "a.yaml", BASE)));
    const withBlock = profileOf(loadConfig(write(dir, "b.yaml", `${BASE}${ANDROID}`)));
    expect(withBlock).toEqual(plain);
  });

  it("refuses a phone's serial, and says only emulators are used", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${ANDROID}  serial: R58M123ABC\n`);
    expect(() => loadConfig(file)).toThrow(/only emulators are used/u);
    try {
      loadConfig(file);
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
  });

  it("names an unknown key inside the block, with its line", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${ANDROID}  sneaky: 1\n`);
    try {
      loadConfig(file);
      throw new Error("loaded");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).message).toMatch(/sneaky/u);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
  });

  it("refuses an application id that is not dotted, and a backend that is not http", () => {
    const dir = scratch();
    const app = write(
      dir,
      "a.yaml",
      `${BASE}android:\n  app: demo\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n`,
    );
    expect(() => loadConfig(app)).toThrow(/application id/u);
    const scheme = write(
      dir,
      "b.yaml",
      `${BASE}android:\n  app: dev.meyar.demo.store\n  backend:\n    url: ftp://10.0.2.2\n    confirmed_not_production: 2026-12-06\n`,
    );
    expect(() => loadConfig(scheme)).toThrow(/http or https/u);
  });

  it("reads a backend with no confirmation date: the run names what is missing, not the schema", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}android:\n  app: dev.meyar.demo.store\n  backend:\n    url: http://10.0.2.2:4100\n`,
    );
    expect(loadConfig(file).android).toEqual({
      app: "dev.meyar.demo.store",
      backend: { url: "http://10.0.2.2:4100" },
      signed_in: false,
    });
  });
});

describe("the ios block", () => {
  const IOS = `ios:
  app: dev.meyar.demo.store
  backend:
    url: http://127.0.0.1:4100
    confirmed_not_production: 2026-12-07
`;

  it("reads the ios block, with signed_in false by default", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${IOS}  url_schemes: [meyardemo]\n`);
    const config = loadConfig(file);
    expect(config.ios).toEqual({
      app: "dev.meyar.demo.store",
      backend: { url: "http://127.0.0.1:4100", confirmed_not_production: "2026-12-07" },
      signed_in: false,
      url_schemes: ["meyardemo"],
    });
    expect(iosOf(config)).toEqual(config.ios);
  });

  it("reads signed_in, a Simulator udid and an empty url_schemes list when they are given", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}${IOS}  signed_in: true\n  udid: 5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6\n  url_schemes: []\n`,
    );
    const config = loadConfig(file);
    expect(config.ios).toMatchObject({
      signed_in: true,
      udid: "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6",
      url_schemes: [],
    });
  });

  it("a config without ios stays valid, and iosOf says so", () => {
    const config = loadConfig(write(scratch(), "meyar.config.yaml", BASE));
    expect(config.ios).toBeUndefined();
    expect(iosOf(config)).toBeNull();
  });

  it("a web or Android run ignores the block: the profile is the same with or without it", () => {
    const dir = scratch();
    const plain = profileOf(loadConfig(write(dir, "a.yaml", BASE)));
    const withBlock = profileOf(loadConfig(write(dir, "b.yaml", `${BASE}${IOS}`)));
    expect(withBlock).toEqual(plain);
  });

  it("a config with both blocks loads, and each accessor returns its own block", () => {
    const both = `android:
  app: dev.meyar.demo.store
  backend:
    url: http://10.0.2.2:4100
${IOS}`;
    const config = loadConfig(write(scratch(), "meyar.config.yaml", `${BASE}${both}`));
    expect(androidOf(config)?.app).toBe("dev.meyar.demo.store");
    expect(iosOf(config)?.app).toBe("dev.meyar.demo.store");
  });

  it("refuses a bundle identifier that is not dotted", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}ios:\n  app: demo\n  backend:\n    url: http://127.0.0.1:4100\n    confirmed_not_production: 2026-12-07\n`,
    );
    expect(() => loadConfig(file)).toThrow(/bundle identifier/u);
  });

  it("the backend behaves exactly as android's", () => {
    const dir = scratch();
    const block = (platform: string, url: string, date?: string) =>
      `${platform}:\n  app: dev.meyar.demo.store\n  backend:\n    url: ${url}\n${
        date === undefined ? "" : `    confirmed_not_production: ${date}\n`
      }`;
    expect(() =>
      loadConfig(write(dir, "a.yaml", `${BASE}${block("ios", "ftp://10.0.2.2", "2026-12-07")}`)),
    ).toThrow(/http or https/u);
    expect(() =>
      loadConfig(
        write(dir, "b.yaml", `${BASE}${block("android", "ftp://10.0.2.2", "2026-12-06")}`),
      ),
    ).toThrow(/http or https/u);
    expect(() =>
      loadConfig(
        write(dir, "c.yaml", `${BASE}${block("ios", "http://127.0.0.1:4100", "tomorrow")}`),
      ),
    ).toThrow(/a date such as/u);
    expect(
      loadConfig(write(dir, "d.yaml", `${BASE}${block("ios", "http://127.0.0.1:4100")}`)).ios
        ?.backend,
    ).toEqual({ url: "http://127.0.0.1:4100" });
  });

  it("refuses a physical device's identifier, and says only Simulators are used", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}${IOS}  udid: 00008110-001A11401A3C401E\n`,
    );
    expect(() => loadConfig(file)).toThrow(
      /only Simulators are used, never a physical iPhone or iPad/u,
    );
    try {
      loadConfig(file);
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
  });

  it("names an unknown key inside the block, with its line", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${IOS}  sneaky: 1\n`);
    try {
      loadConfig(file);
      throw new Error("loaded");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).message).toMatch(/sneaky/u);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
  });

  it("takes url_schemes of zero to ten entries, and refuses an eleventh", () => {
    const dir = scratch();
    expect(() =>
      loadConfig(
        write(dir, "a.yaml", `${BASE}${IOS}  url_schemes: [s1, s2, s3, s4, s5, s6, s7, s8, s9]\n`),
      ),
    ).not.toThrow();
    expect(() =>
      loadConfig(
        write(
          dir,
          "b.yaml",
          `${BASE}${IOS}  url_schemes: [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11]\n`,
        ),
      ),
    ).toThrow(FileError);
  });

  it("refuses a capital in a scheme", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${IOS}  url_schemes: [MeyarDemo]\n`);
    expect(() => loadConfig(file)).toThrow(/lowercase/u);
  });

  it("refuses a scheme the Simulator handles itself, even though the app may register it", () => {
    const file = write(scratch(), "meyar.config.yaml", `${BASE}${IOS}  url_schemes: [http]\n`);
    expect(() => loadConfig(file)).toThrow(/handles itself/u);
  });

  it("refuses a scheme listed twice", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}${IOS}  url_schemes: [meyardemo, meyardemo]\n`,
    );
    expect(() => loadConfig(file)).toThrow(/each scheme once/u);
  });
});

describe("meyar.config.yaml: the watch block", () => {
  it("reads the confirmed test-order date when it is given", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}stage: pre_launch\nwatch: { confirmed_test_orders: 2026-12-06 }\n`,
    );
    expect(loadConfig(file).watch?.confirmed_test_orders).toBe("2026-12-06");
  });

  it("refuses a date that is not a real calendar day, and a date in another form", () => {
    const dir = scratch();
    const feb = write(dir, "a.yaml", `${BASE}watch: { confirmed_test_orders: 2026-02-30 }\n`);
    expect(() => loadConfig(feb)).toThrow(/real date/u);
    const form = write(dir, "b.yaml", `${BASE}watch: { confirmed_test_orders: 06/12/2026 }\n`);
    expect(() => loadConfig(form)).toThrow(/real date/u);
  });

  it("refuses an unknown key inside the block, naming its line", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}watch: { confirmed_test_orders: 2026-12-06, card: 1 }\n`,
    );
    expect(() => loadConfig(file)).toThrow(FileError);
  });

  it("refuses the block on a live stage, and says why", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}stage: live\nwatch: { confirmed_test_orders: 2026-12-06 }\n`,
    );
    expect(() => loadConfig(file)).toThrow(/watch: .*live/u);
  });

  it("refuses the block in audit mode, and in research mode", () => {
    const dir = scratch();
    const audit = write(
      dir,
      "a.yaml",
      `version: 1\nmode: audit\ncountries: [SA]\ntarget: { url: "http://localhost:3000", environment: local }\nwatch: { confirmed_test_orders: 2026-12-06 }\n`,
    );
    expect(() => loadConfig(audit)).toThrow(/watch: .*audit/u);
    const research = write(
      dir,
      "b.yaml",
      `version: 1\nmode: research\ncountries: [SA]\nwatch: { confirmed_test_orders: 2026-12-06 }\n`,
    );
    expect(() => loadConfig(research)).toThrow(/watch: .*research/u);
  });

  it("does not check today's date: an old date still loads, so every other command goes on", () => {
    const file = write(
      scratch(),
      "meyar.config.yaml",
      `${BASE}watch: { confirmed_test_orders: 2020-01-01 }\n`,
    );
    expect(() => profileOf(loadConfig(file))).not.toThrow();
  });
});

describe("testOrderConfirmation", () => {
  const dated = (date: string) => ({
    mode: "builder" as const,
    watch: { confirmed_test_orders: date },
  });
  const today = "2026-12-13";

  it("is missing when the profile has no watch block", () => {
    expect(testOrderConfirmation({ mode: "builder" }, today)).toEqual({ state: "missing" });
    // On a live store or in an audit, adding a confirmation would not help, so it is not what is said.
    expect(testOrderConfirmation({ mode: "builder", stage: "live" }, today)).toEqual({
      state: "refused",
      reason: "live",
    });
    expect(testOrderConfirmation({ mode: "audit" }, today)).toMatchObject({ state: "refused" });
  });

  it("is confirmed with its date and the days it has been, today included", () => {
    expect(testOrderConfirmation(dated("2026-12-06"), today)).toEqual({
      state: "confirmed",
      date: "2026-12-06",
      days: 7,
    });
    expect(testOrderConfirmation(dated(today), today)).toMatchObject({
      state: "confirmed",
      days: 0,
    });
  });

  it("is in the future for a date after today", () => {
    expect(testOrderConfirmation(dated("2026-12-14"), today)).toEqual({
      state: "future",
      date: "2026-12-14",
    });
  });

  it("is refused on a live stage, in audit mode and in research mode", () => {
    expect(testOrderConfirmation({ ...dated("2026-12-06"), stage: "live" }, today)).toEqual({
      state: "refused",
      reason: "live",
    });
    expect(testOrderConfirmation({ ...dated("2026-12-06"), mode: "audit" }, today)).toEqual({
      state: "refused",
      reason: "audit",
    });
    expect(testOrderConfirmation({ ...dated("2026-12-06"), mode: "research" }, today)).toEqual({
      state: "refused",
      reason: "research",
    });
  });

  it("counts calendar days at the edge: 89 and 90 are confirmed, 91 is expired", () => {
    expect(TEST_ORDER_DAYS).toBe(90);
    expect(testOrderConfirmation(dated("2026-09-15"), today)).toMatchObject({
      state: "confirmed",
      days: 89,
    });
    expect(testOrderConfirmation(dated("2026-09-14"), today)).toMatchObject({
      state: "confirmed",
      days: 90,
    });
    expect(testOrderConfirmation(dated("2026-09-13"), today)).toEqual({
      state: "expired",
      date: "2026-09-13",
    });
  });

  it("counts across a change of month and of year", () => {
    expect(testOrderConfirmation(dated("2026-10-04"), "2027-01-02")).toMatchObject({
      state: "confirmed",
      days: 90,
    });
    expect(testOrderConfirmation(dated("2026-10-03"), "2027-01-02")).toMatchObject({
      state: "expired",
    });
  });

  it("counts across a leap day", () => {
    expect(testOrderConfirmation(dated("2027-12-02"), "2028-03-01")).toMatchObject({
      state: "confirmed",
      days: 90,
    });
    expect(testOrderConfirmation(dated("2027-12-01"), "2028-03-01")).toMatchObject({
      state: "expired",
    });
  });
});
