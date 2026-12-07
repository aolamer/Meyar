/**
 * A strict reader for what a model answers. JSON.parse alone keeps the last of two equal keys, accepts any depth and any
 * size; an answer that does that is hostile or broken, so it is refused here before anything else looks at it.
 */

/** The longest answer text read; a longer one is `unreadable`. */
export const MAX_ANSWER_CHARS = 256 * 1024;
/** The deepest nesting of arrays and objects accepted; the review shape needs 4. */
export const MAX_DEPTH = 8;

export type ModelJson = { readonly ok: true; readonly json: unknown } | { readonly ok: false };

/** Parses the answer text, removing one surrounding code fence, and refuses duplicate keys, deep nesting and huge text. */
export function parseModelJson(text: string): ModelJson {
  if (text.length > MAX_ANSWER_CHARS) return { ok: false };
  const body = unfence(text.trim());
  const reader = new Reader(body);
  try {
    const json = reader.value(0);
    reader.end();
    return { ok: true, json };
  } catch {
    return { ok: false };
  }
}

/** A single ```json fence around the whole answer is removed; anything else is left for the parser to refuse. */
function unfence(text: string): string {
  const match = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/u.exec(text);
  return match?.[1]?.trim() ?? text;
}

class Reader {
  private at = 0;

  constructor(private readonly source: string) {}

  /** Fails unless only whitespace is left. */
  end(): void {
    this.space();
    if (this.at !== this.source.length) throw new Error("trailing text");
  }

  value(depth: number): unknown {
    if (depth > MAX_DEPTH) throw new Error("too deep");
    this.space();
    const c = this.source[this.at];
    if (c === "{") return this.object(depth);
    if (c === "[") return this.array(depth);
    if (c === '"') return this.string();
    return this.scalar();
  }

  private object(depth: number): Record<string, unknown> {
    this.at += 1;
    const out = Object.create(null) as Record<string, unknown>;
    this.space();
    if (this.source[this.at] === "}") {
      this.at += 1;
      return out;
    }
    for (;;) {
      this.space();
      if (this.source[this.at] !== '"') throw new Error("key expected");
      const key = this.string();
      if (Object.hasOwn(out, key)) throw new Error("duplicate key");
      this.space();
      this.expect(":");
      out[key] = this.value(depth + 1);
      this.space();
      if (this.source[this.at] === ",") {
        this.at += 1;
        continue;
      }
      this.expect("}");
      return out;
    }
  }

  private array(depth: number): unknown[] {
    this.at += 1;
    const out: unknown[] = [];
    this.space();
    if (this.source[this.at] === "]") {
      this.at += 1;
      return out;
    }
    for (;;) {
      out.push(this.value(depth + 1));
      this.space();
      if (this.source[this.at] === ",") {
        this.at += 1;
        continue;
      }
      this.expect("]");
      return out;
    }
  }

  /** A string literal, read with JSON.parse on exactly its own characters so escapes follow the standard. */
  private string(): string {
    const start = this.at;
    this.at += 1;
    while (this.at < this.source.length) {
      const c = this.source[this.at];
      if (c === "\\") this.at += 2;
      else if (c === '"') {
        this.at += 1;
        const parsed: unknown = JSON.parse(this.source.slice(start, this.at));
        if (typeof parsed !== "string") throw new Error("not a string");
        return parsed;
      } else this.at += 1;
    }
    throw new Error("unterminated string");
  }

  private scalar(): unknown {
    const rest = this.source.slice(this.at);
    const match = /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(rest);
    if (match === null) throw new Error("value expected");
    this.at += match[0].length;
    return JSON.parse(match[0]) as unknown;
  }

  private expect(char: string): void {
    if (this.source[this.at] !== char) throw new Error(`${char} expected`);
    this.at += 1;
  }

  private space(): void {
    while (this.at < this.source.length && /[ \t\r\n]/u.test(this.source[this.at] ?? ""))
      this.at += 1;
  }
}
