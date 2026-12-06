import type { MissionSteps } from "../../../packages/checks/src/agent/scripted-navigator.js";

const PRODUCT_NAME = "تمر سكري - 1 كيلو";
const VAT_LABEL = "ضريبة القيمة المضافة (15%) مشمولة";

/**
 * Scripted shopping for the demo store, mission by mission. The same steps work with the wrong-vat
 * bug. Amounts are found by the label in front of them, so no amount is written here. The header
 * and footer repeat some link names of the page body, which comes first: nth 0 is that body link.
 */
export const SHOP_STEPS: MissionSteps = {
  recon: [
    {
      kind: "click",
      elementRole: "link",
      name: "التمور",
      nth: 0,
      intent: "open the dates category",
    },
    {
      kind: "click",
      elementRole: "link",
      name: PRODUCT_NAME,
      nth: 0,
      intent: "open the product page",
    },
  ],
  product: [
    {
      kind: "click",
      elementRole: "button",
      name: "أضف إلى السلة",
      intent: "add the product to the cart",
    },
  ],
  checkout: [
    {
      kind: "click",
      elementRole: "link",
      name: "إتمام الشراء",
      nth: 0,
      intent: "go to the checkout",
    },
    {
      kind: "report",
      reportKind: "amounts",
      targets: [
        { role: "line_item", elementRole: "definition", afterText: `${PRODUCT_NAME} × 1` },
        { role: "shipping", elementRole: "definition", afterText: "الشحن" },
        { role: "vat", elementRole: "definition", afterText: VAT_LABEL },
        { role: "total", elementRole: "definition", afterText: "الإجمالي" },
      ],
    },
  ],
};
