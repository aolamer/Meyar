/**
 * The small language of a rule's `expect` and `within` values. It is parsed and evaluated here:
 * nothing from a pack is ever passed to `eval` or `Function`, so a contributed pack cannot run code.
 *
 *   number     12  0.15  .5
 *   name       checkout.total  rate          (letters, digits, `_`, and `.` between parts)
 *   operators  + - * /  unary -  ( )
 *   functions  round(x, digits)  abs(x)  min(a, b, ...)  max(a, b, ...)
 */

export class ExpressionError extends Error {
  /** 0-based offset in the expression text where the problem was found. */
  readonly offset: number;

  constructor(message: string, offset: number) {
    super(message);
    this.name = "ExpressionError";
    this.offset = offset;
  }
}

export type Expr =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "name"; readonly name: string; readonly offset: number }
  | { readonly kind: "neg"; readonly operand: Expr }
  | {
      readonly kind: "binary";
      readonly op: "+" | "-" | "*" | "/";
      readonly left: Expr;
      readonly right: Expr;
    }
  | {
      readonly kind: "call";
      readonly fn: string;
      readonly args: readonly Expr[];
      readonly offset: number;
    };

type Token =
  | { readonly type: "number"; readonly value: number; readonly offset: number }
  | { readonly type: "name"; readonly value: string; readonly offset: number }
  | { readonly type: "punct"; readonly value: string; readonly offset: number }
  | { readonly type: "end"; readonly offset: number };

const FUNCTIONS: Readonly<Record<string, { min: number; max: number }>> = {
  round: { min: 1, max: 2 },
  abs: { min: 1, max: 1 },
  min: { min: 1, max: 8 },
  max: { min: 1, max: 8 },
};

const MAX_LENGTH = 300;
const MAX_DEPTH = 24;

function tokenize(text: string): Token[] {
  if (text.length > MAX_LENGTH) {
    throw new ExpressionError(`The expression is longer than ${MAX_LENGTH} characters`, MAX_LENGTH);
  }
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)/u.exec(text.slice(index));
    if (number !== null) {
      tokens.push({ type: "number", value: Number(number[0]), offset: index });
      index += number[0].length;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/u.exec(text.slice(index));
    if (name !== null) {
      tokens.push({ type: "name", value: name[0], offset: index });
      index += name[0].length;
      continue;
    }
    if ("+-*/(),".includes(char)) {
      tokens.push({ type: "punct", value: char, offset: index });
      index += 1;
      continue;
    }
    throw new ExpressionError(`Unexpected character "${char}"`, index);
  }
  tokens.push({ type: "end", offset: text.length });
  return tokens;
}

class Parser {
  readonly #tokens: readonly Token[];
  #position = 0;
  #depth = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  parse(): Expr {
    const result = this.#sum();
    const next = this.#peek();
    if (next.type !== "end") {
      throw new ExpressionError("Unexpected text after the expression", next.offset);
    }
    return result;
  }

  #peek(): Token {
    return this.#tokens[this.#position] as Token;
  }

  #take(): Token {
    const token = this.#peek();
    this.#position += 1;
    return token;
  }

  #isPunct(value: string): boolean {
    const token = this.#peek();
    return token.type === "punct" && token.value === value;
  }

  #sum(): Expr {
    let left = this.#product();
    while (this.#isPunct("+") || this.#isPunct("-")) {
      const op = (this.#take() as { value: "+" | "-" }).value;
      left = { kind: "binary", op, left, right: this.#product() };
    }
    return left;
  }

  #product(): Expr {
    let left = this.#unary();
    while (this.#isPunct("*") || this.#isPunct("/")) {
      const op = (this.#take() as { value: "*" | "/" }).value;
      left = { kind: "binary", op, left, right: this.#unary() };
    }
    return left;
  }

  #unary(): Expr {
    if (this.#isPunct("-")) {
      this.#take();
      return { kind: "neg", operand: this.#unary() };
    }
    return this.#primary();
  }

  #primary(): Expr {
    const token = this.#take();
    if (token.type === "number") return { kind: "number", value: token.value };
    if (token.type === "name") {
      if (this.#isPunct("(")) return this.#call(token);
      return { kind: "name", name: token.value, offset: token.offset };
    }
    if (token.type === "punct" && token.value === "(") {
      this.#depth += 1;
      if (this.#depth > MAX_DEPTH)
        throw new ExpressionError("Brackets nest too deeply", token.offset);
      const inner = this.#sum();
      this.#expect(")");
      this.#depth -= 1;
      return inner;
    }
    throw new ExpressionError(
      token.type === "end"
        ? "The expression ends too soon"
        : "A number, a name or a bracket was expected",
      token.offset,
    );
  }

  #call(nameToken: { value: string; offset: number }): Expr {
    const rule = FUNCTIONS[nameToken.value];
    if (rule === undefined) {
      throw new ExpressionError(
        `Unknown function "${nameToken.value}". Known functions: ${Object.keys(FUNCTIONS).join(", ")}`,
        nameToken.offset,
      );
    }
    this.#expect("(");
    this.#depth += 1;
    if (this.#depth > MAX_DEPTH)
      throw new ExpressionError("Brackets nest too deeply", nameToken.offset);
    const args: Expr[] = [this.#sum()];
    while (this.#isPunct(",")) {
      this.#take();
      args.push(this.#sum());
    }
    this.#expect(")");
    this.#depth -= 1;
    if (args.length < rule.min || args.length > rule.max) {
      throw new ExpressionError(
        `${nameToken.value}() takes ${rule.min === rule.max ? rule.min : `${rule.min} to ${rule.max}`} argument(s)`,
        nameToken.offset,
      );
    }
    return { kind: "call", fn: nameToken.value, args, offset: nameToken.offset };
  }

  #expect(value: string): void {
    const token = this.#take();
    if (token.type !== "punct" || token.value !== value) {
      throw new ExpressionError(`"${value}" was expected`, token.offset);
    }
  }
}

export function parseExpression(text: string): Expr {
  return new Parser(tokenize(text)).parse();
}

/** The names an expression reads, each once, in order of first use. */
export function namesIn(expr: Expr): string[] {
  const found: string[] = [];
  const visit = (node: Expr): void => {
    switch (node.kind) {
      case "name":
        if (!found.includes(node.name)) found.push(node.name);
        return;
      case "neg":
        visit(node.operand);
        return;
      case "binary":
        visit(node.left);
        visit(node.right);
        return;
      case "call":
        for (const arg of node.args) visit(arg);
        return;
      case "number":
        return;
    }
  };
  visit(expr);
  return found;
}

export class EvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvaluationError";
  }
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}

/** Evaluates with the given values. A name without a value, a division by zero or a non-finite result throws. */
export function evaluateExpression(expr: Expr, values: ReadonlyMap<string, number>): number {
  const result = evaluateNode(expr, values);
  if (!Number.isFinite(result)) throw new EvaluationError("The result is not a finite number");
  return result;
}

function evaluateNode(node: Expr, values: ReadonlyMap<string, number>): number {
  switch (node.kind) {
    case "number":
      return node.value;
    case "name": {
      const value = values.get(node.name);
      if (value === undefined) throw new EvaluationError(`No value for ${node.name}`);
      return value;
    }
    case "neg":
      return -evaluateNode(node.operand, values);
    case "binary": {
      const left = evaluateNode(node.left, values);
      const right = evaluateNode(node.right, values);
      if (node.op === "+") return left + right;
      if (node.op === "-") return left - right;
      if (node.op === "*") return left * right;
      if (right === 0) throw new EvaluationError("Division by zero");
      return left / right;
    }
    case "call": {
      const args = node.args.map((arg) => evaluateNode(arg, values));
      if (node.fn === "abs") return Math.abs(args[0] as number);
      if (node.fn === "min") return Math.min(...args);
      if (node.fn === "max") return Math.max(...args);
      return roundTo(args[0] as number, args[1] ?? 0);
    }
  }
}
