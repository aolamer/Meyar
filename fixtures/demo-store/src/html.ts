const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/**
 * A value as a JavaScript string literal for a script the store writes. JSON leaves `<` as it is, so a value holding
 * `</script>` would end the script early; the angle brackets and the two line separators go out as \u escapes.
 */
export function scriptString(value: string): string {
  return JSON.stringify(value).replace(
    /[<>\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export interface PageContent {
  readonly title: string;
  readonly body: string;
}
