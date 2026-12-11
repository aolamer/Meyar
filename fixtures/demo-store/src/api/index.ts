import { deleteCart, getCart, postCart } from "./cart.js";
import { getCheckout } from "./checkout.js";
import { type ApiContext, ApiError, sendJson } from "./common.js";
import { getDeliveryEstimate } from "./delivery-estimate.js";
import { getStats, postOrders, postPayment } from "./orders.js";
import { getProduct, getProducts } from "./products.js";
import { getSwitches } from "./switches.js";
import { postValidateAddress, postValidateMobile } from "./validate.js";

export type { ApiContext } from "./common.js";

type Handler = (context: ApiContext) => unknown | Promise<unknown>;
type Methods = Partial<Record<string, Handler>>;

const ROUTES = new Map<string, Methods>([
  ["/api/switches", { GET: getSwitches }],
  ["/api/products", { GET: getProducts }],
  ["/api/cart", { GET: getCart, POST: postCart, DELETE: deleteCart }],
  ["/api/checkout", { GET: getCheckout }],
  ["/api/delivery-estimate", { GET: getDeliveryEstimate }],
  ["/api/validate/mobile", { POST: postValidateMobile }],
  ["/api/validate/address", { POST: postValidateAddress }],
  ["/api/orders", { POST: postOrders }],
  ["/api/payment", { POST: postPayment }],
  ["/api/stats", { GET: getStats }],
]);

const PRODUCT_PATH = /^\/api\/product\/([^/]+)$/;

function methodsFor(path: string): Methods | undefined {
  const slug = PRODUCT_PATH.exec(path)?.[1];
  if (slug !== undefined) {
    return { GET: () => getProduct(slug) };
  }
  return ROUTES.get(path);
}

/** Answers every request under /api/. Unknown paths give 404; a wrong method gives 405. */
export async function handleApi(context: ApiContext): Promise<void> {
  const { response } = context;
  try {
    const methods = methodsFor(context.path);
    if (methods === undefined) {
      throw new ApiError(404, "not_found");
    }
    const handler = methods[context.method];
    if (handler === undefined) {
      throw new ApiError(405, "method_not_allowed", Object.keys(methods).join(", "));
    }
    sendJson(response, 200, await handler(context));
  } catch (error) {
    if (error instanceof ApiError) {
      sendJson(response, error.status, { error: error.code }, error.allow);
      return;
    }
    console.error("The demo store could not handle an API request:", error);
    sendJson(response, 500, { error: "server_error" });
  }
}
