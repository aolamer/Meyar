const CONTROL_OR_SPACE = /[\s\p{Cc}]/u;

/** An address the engine may open: a path of the store itself, never an address of another site. */
export function isStorePath(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !value.includes("://") &&
    !CONTROL_OR_SPACE.test(value)
  );
}
