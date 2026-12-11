import { findProduct } from "../catalogue.js";
import { type ApiContext, ApiError } from "./common.js";

/**
 * The delivery estimate the product page shows after it loads (spec 008). The answer is the same for
 * every product: the page's script reads `days`, and the call bugs break exactly that answer.
 */
export function getDeliveryEstimate(context: ApiContext): unknown {
  const { bugs } = context.switches;
  if (bugs.includes("call-500")) {
    throw new ApiError(500, "server_error");
  }
  const slug = context.url.searchParams.get("product");
  if (slug === null || slug === "") {
    throw new ApiError(400, "bad_request");
  }
  if (findProduct(slug) === undefined) {
    throw new ApiError(404, "not_found");
  }
  if (bugs.includes("call-bad-shape")) {
    return { city: "الرياض" };
  }
  return { days: 3, city: "الرياض" };
}
