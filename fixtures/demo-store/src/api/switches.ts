import type { ApiContext } from "./common.js";

export function getSwitches(context: ApiContext): unknown {
  const { bugs, traps, variants } = context.switches;
  return { bugs: [...bugs], traps: [...traps], variants: [...variants] };
}
