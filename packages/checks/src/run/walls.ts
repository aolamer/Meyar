import type { Page } from "playwright";

/** What stands between the shopper and the page. `system` is Android only: a permission request or an update prompt. */
export type Wall = "login" | "otp" | "bot" | "system";

/** Runs inside the page: must stay self-contained. Reads only. */
function readWall(): Wall | null {
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  const some = (selector: string): boolean =>
    [...document.querySelectorAll(selector)].some(visible);
  // biome-ignore lint/performance/useDomNodeTextContent: the rendered text is what a shopper reads
  const text = (document.body?.innerText ?? "").slice(0, 20000).toLowerCase();

  const bot =
    some(
      ".g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='recaptcha'], iframe[src*='hcaptcha'], iframe[src*='turnstile']",
    ) ||
    /لست روبوت|تحقق من أنك|verify you are human|are you a robot|captcha|just a moment/u.test(text);
  if (bot) return "bot";
  const otp =
    some("input[autocomplete='one-time-code']") ||
    /رمز التحقق|كلمة مرور لمرة واحدة|one-time (?:code|password)|verification code/u.test(text);
  if (otp) return "otp";
  if (some("input[type='password']")) return "login";
  return null;
}

/**
 * Whether the page in front of the shopper is a wall: a login, a one-time code or a bot check.
 * Meyar never tries to get past one; the rules that needed the page say so and stop there.
 */
export async function detectWall(page: Page): Promise<Wall | null> {
  try {
    return await page.evaluate(readWall);
  } catch {
    return null;
  }
}
