import { FileError } from "../files.js";
import { ELEMENT_TYPES } from "../measure.js";
import { resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import type { PackCheckArgs } from "./args.js";
import type { Io } from "./io.js";

function summary(pack: LoadedPack) {
  const byType = Object.fromEntries(
    ELEMENT_TYPES.map((type) => [
      type,
      [...pack.elements.values()].filter((definition) => definition.type === type).length,
    ]).filter(([, count]) => (count as number) > 0),
  );
  return {
    valid: true as const,
    id: pack.id,
    version: pack.version,
    countries: pack.countries,
    currency: pack.currency,
    elements: {
      total: pack.elements.size,
      byType,
      // What a map must hold: each element's id, its type and the words it must carry.
      list: [...pack.elements.entries()].map(([id, definition]) => ({
        id,
        type: definition.type,
        labelAny: definition.label_any ?? null,
        labelNone: definition.label_none ?? null,
        many: definition.many === true,
        roles: definition.roles ?? null,
      })),
    },
    rules: pack.rules.map((rule) => ({
      id: rule.id,
      severity: rule.severity,
      legal: rule.legal,
      measures: rule.measure.as,
    })),
    templates: pack.templates.map((template) => ({
      id: template.id,
      slots: template.slots,
      verbs: [...new Set(template.steps.map((step) => step.verb))],
    })),
    tracking:
      pack.tracking === undefined || pack.tracking === null
        ? null
        : {
            endpoints: pack.tracking.endpoints.length,
            identifying: pack.tracking.identifying.length,
          },
    exploreHints:
      pack.exploreHints === undefined || pack.exploreHints === null
        ? null
        : {
            pages: Object.keys(pack.exploreHints.pages).length,
            elements: pack.exploreHints.elements.size,
          },
  };
}

/**
 * Checks a pack's files and nothing else: no store, no browser, no map. An invalid pack is the finding
 * (exit 1) and names the file, the rule and the line; a pack that cannot be found is exit 2.
 */
export function packCheck(args: PackCheckArgs, io: Io): number {
  const dir = resolvePackReference(args.pack);
  let result: ReturnType<typeof summary>;
  try {
    result = summary(loadPack(dir));
  } catch (error) {
    if (!(error instanceof FileError)) throw error;
    io.out(
      args.json
        ? `${JSON.stringify({ valid: false, error: error.message }, null, 2)}\n`
        : `Invalid: ${error.message}\n`,
    );
    return 1;
  }
  if (args.json) {
    io.out(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  const types = Object.entries(result.elements.byType)
    .map(([type, count]) => `${type} ${count}`)
    .join(", ");
  const tracking =
    result.tracking === null
      ? null
      : `  tracking: ${result.tracking.endpoints} endpoints, ${result.tracking.identifying} identifying names`;
  const hints =
    result.exploreHints === null
      ? "  no explore hints"
      : `  explore hints: ${result.exploreHints.pages} page kinds, ${result.exploreHints.elements} elements`;
  io.out(
    [
      `Pack ${result.id} ${result.version} (${result.countries.join(", ")}; ${result.currency}) is valid.`,
      `  elements  ${result.elements.total}: ${types}`,
      `  rules     ${result.rules.length}`,
      ...result.rules.map(
        (rule) => `    ${rule.id}  ${rule.severity}${rule.legal ? "  legal" : ""}`,
      ),
      `  scenario templates  ${result.templates.length}`,
      ...result.templates.map((template) => `    ${template.id}  ${template.verbs.join(" → ")}`),
      ...(tracking === null ? [] : [tracking]),
      hints,
      "",
    ].join("\n"),
  );
  return 0;
}
