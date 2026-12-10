import {
  appRoot,
  centreOf,
  type El,
  graphOf,
  type IosGraph,
  type IosScreen,
  type IosTransition,
  screenOf,
} from "./ios-screens.js";

/**
 * The demo store's screens for the eleven iOS rules, built in memory as helper snapshots (`ios-screens.ts`). They carry
 * the identifiers of `specs/005-ios-app-testing/contracts/demo-app.md` section 3 and the money of the Android rules
 * screens: 58.00 of goods, 25.00 of shipping, VAT 10.83 and total 83.00. A variant changes what one planted bug changes
 * (section 4) and nothing else. Frames are in points on a 390 by 844 screen.
 */

/** The four error fields of the checkout form; each has its own error screen, as on Android. */
export type ContactField = "mobile" | "building" | "postal" | "additional";

/** One value the checkout form is typed: whether the store's own validation accepts it. */
export interface TypedValue {
  readonly text: string;
  readonly field: ContactField;
  readonly accepted: boolean;
}

/** The screens of one run: the clean demo app with the bug switches of one variant applied. */
export interface RuleScreenOptions {
  /** The VAT row's amount; `null` removes the row. */
  readonly vat?: string | null;
  readonly total?: string;
  /** The text of the payment method the checkout lists as accepted (mada when it is not changed). */
  readonly mada?: string;
  /** The home screen with the list laid out left to right. */
  readonly homeLtr?: boolean;
  /** The sorted list with the cheapest product not first. */
  readonly sortedBroken?: boolean;
  /** The values the checkout form is typed, in the order the engine types them. */
  readonly typed: readonly TypedValue[];
}

export const CLEAN_VAT = "10.83 ر.س";
export const CLEAN_TOTAL = "83.00 ر.س";
export const CLEAN_MADA = "مدى";

/** The store's products on the home list, in the order the clean list shows them (price descending). */
const PRODUCTS: readonly (readonly [name: string, price: string])[] = [
  ["تمر سكري - 1 كيلو", "58.00 ر.س"],
  ["تمر مجدول - 500 جرام", "45.00 ر.س"],
  ["تمر عجوة - 500 جرام", "30.00 ر.س"],
];
const SORTED_CLEAN: readonly number[] = [2, 1, 0];
const SORTED_BROKEN: readonly number[] = [1, 2, 0];

/** The error node of each field and the screen that shows it. */
export const ERROR_NODE: Readonly<Record<ContactField, string>> = {
  mobile: "field_mobile_error",
  building: "field_building_number_error",
  postal: "field_postal_code_error",
  additional: "field_additional_number_error",
};
export const ERROR_SCREEN: Readonly<Record<ContactField, string>> = {
  mobile: "checkout_error_mobile",
  building: "checkout_error_building",
  postal: "checkout_error_postal",
  additional: "checkout_error_additional",
};

/** The form's fields, top to bottom: the identifier and the top of each. The four with an error are checked. */
const FIELDS: readonly (readonly [id: string, top: number, label: string])[] = [
  ["field_mobile", 380, "رقم الجوال"],
  ["field_building_number", 430, "رقم المبنى"],
  ["field_street", 480, "الشارع"],
  ["field_district", 530, "الحي"],
  ["field_city", 580, "المدينة"],
  ["field_postal_code", 630, "الرمز البريدي"],
  ["field_additional_number", 680, "الرقم الإضافي"],
];

/** The field each contact value is typed into, by the identifier of the field on the checkout screen. */
const FIELD_ID: Readonly<Record<ContactField, string>> = {
  mobile: "field_mobile",
  building: "field_building_number",
  postal: "field_postal_code",
  additional: "field_additional_number",
};

/** A staticText with its label (the text the reader takes). */
function text(identifier: string, label: string, frame: El["frame"]): El {
  return { type: "staticText", identifier, label, frame };
}

function button(identifier: string, label: string, frame: El["frame"]): El {
  return { type: "button", identifier, label, frame };
}

function container(identifier: string, frame: El["frame"], children: readonly El[]): El {
  return { type: "other", identifier, frame, children };
}

/** A product row: its name and its price side by side. Right to left puts the name on the right of the price. */
function productRow(order: number, name: string, price: string, ltr: boolean): El {
  const top = 238 + order * 80;
  const nameAt: El["frame"] = ltr ? [24, top + 16, 146, 32] : [222, top + 16, 146, 32];
  const priceAt: El["frame"] = ltr ? [222, top + 16, 146, 32] : [24, top + 16, 146, 32];
  return container(
    `product_row_${order + 1}`,
    [24, top, 342, 64],
    [text("", name, nameAt), text("product_price", price, priceAt)],
  );
}

function productList(order: readonly number[], ltr: boolean): El {
  return container(
    "home_list",
    [24, 230, 342, 240],
    order.map((index, place) => {
      const product = PRODUCTS[index];
      if (product === undefined) throw new Error(`there is no product ${index}`);
      return productRow(place, product[0], product[1], ltr);
    }),
  );
}

/** A label and its value on one line of the order summary, the label on the right of the value. */
function summaryRow(label: string, id: string, value: string, top: number): El[] {
  return [text("", label, [40, top, 200, 24]), text(id, value, [250, top, 100, 24])];
}

function home(ltr: boolean): El {
  return appRoot(
    text("home_title", "الرئيسية", [24, 60, 342, 32]),
    button("sort_price_asc", "السعر: من الأقل إلى الأعلى", [24, 110, 342, 44]),
    button("sort_price_desc", "السعر: من الأعلى إلى الأقل", [24, 166, 342, 44]),
    productList([0, 1, 2], ltr),
    // The button the demo app has under the list: the map tells the home page by it (runner.ts, the page check).
    button("btn_open_cart", "", [24, 480, 342, 44]),
  );
}

function sorted(broken: boolean): El {
  return appRoot(
    text("home_title", "الرئيسية", [24, 60, 342, 32]),
    productList(broken ? SORTED_BROKEN : SORTED_CLEAN, false),
  );
}

function product(): El {
  return appRoot(
    text("product_name", "تمر سكري - 1 كيلو", [24, 120, 342, 32]),
    text("", "تمر سكري طري في عبوة واحدة.", [24, 160, 342, 24]),
    text("", "السعر", [24, 470, 342, 24]),
    text("product_price", "58.00 ر.س", [24, 520, 342, 40]),
    button("add_to_cart", "أضف إلى السلة", [24, 600, 342, 44]),
  );
}

function cart(): El {
  return appRoot(
    text("cart_title", "السلة", [24, 60, 342, 32]),
    container(
      "cart_line_1",
      [24, 120, 342, 40],
      [
        text("", "تمر سكري - 1 كيلو × 1", [24, 128, 210, 24]),
        text("cart_line_price_1", "58.00 ر.س", [240, 128, 126, 24]),
      ],
    ),
    button("btn_checkout", "إتمام الشراء", [24, 760, 342, 44]),
  );
}

/** The checkout screen. An error screen is this screen with one error node placed under its field. */
function checkout(options: RuleScreenOptions, errorOf?: ContactField): El {
  const vat = options.vat === undefined ? CLEAN_VAT : options.vat;
  const rows: El[] = [
    ...summaryRow("تمر سكري - 1 كيلو × 1", "summary_items_value", "58.00 ر.س", 110),
    ...summaryRow("الشحن", "summary_shipping_value", "25.00 ر.س", 140),
    ...(vat === null
      ? []
      : summaryRow("ضريبة القيمة المضافة (15%) مشمولة", "summary_vat_value", vat, 170)),
    ...summaryRow("الإجمالي", "summary_total_value", options.total ?? CLEAN_TOTAL, 220),
  ];
  // Every field has the focus in the snapshot: the engine taps a field that has none, and a static snapshot never gains it.
  // A field is named by the text drawn just before it (its label, as the form shows it), which the element guards read.
  const fields: El[] = FIELDS.flatMap(([id, top, label]) => [
    text("", label, [24, top - 22, 342, 18]),
    {
      type: "textField",
      identifier: id,
      label,
      frame: [24, top, 342, 36],
      focused: true,
      value: null,
    },
  ]);
  const errorNode: El[] = [];
  if (errorOf !== undefined) {
    const top = FIELDS.find(([id]) => id === FIELD_ID[errorOf])?.[1];
    if (top === undefined) throw new Error(`the form has no ${errorOf} field`);
    errorNode.push(text(ERROR_NODE[errorOf], "خطأ", [200, top + 38, 150, 16]));
  }
  return appRoot(
    text("checkout_title", "الدفع", [24, 60, 342, 32]),
    container("order_summary", [24, 100, 342, 180], rows),
    container(
      "accepted_payments",
      [24, 290, 342, 56],
      [
        text("", "طرق الدفع المقبولة", [24, 290, 342, 24]),
        text("", options.mada ?? CLEAN_MADA, [24, 320, 342, 24]),
      ],
    ),
    ...fields,
    ...errorNode,
  );
}

/** Every checkout screen types the same way: a value is accepted in place, or it shows its field's error. */
function typeTransitions(typed: readonly TypedValue[]): IosTransition[] {
  return typed.map((value) => ({
    on: "type",
    text: value.text,
    to: value.accepted ? "checkout" : ERROR_SCREEN[value.field],
  }));
}

/** The app's own links: the home and the demo product, which every screen can open. */
const LINKS: readonly IosTransition[] = [
  { on: "link", url: "meyardemo://home", to: "home" },
  { on: "link", url: "meyardemo://product/dates-sukkari", to: "product" },
];

/** The centre of a button, where a tap on it lands. */
function tapTo(element: El, to: string): IosTransition {
  const { x, y } = centreOf(element.frame);
  return { on: "tap", x, y, to };
}

/** The graph of the rules' screens: every screen the four approved journeys reach, with the variant applied. */
export function ruleScreenGraph(options: RuleScreenOptions): IosGraph {
  const homeTree = home(options.homeLtr === true);
  const productTree = product();
  const cartTree = cart();
  const screens: Record<string, IosScreen> = {
    home: screenOf(homeTree, {
      transitions: [tapTo(findElement(homeTree, "sort_price_asc"), "sorted"), ...LINKS],
    }),
    product: screenOf(productTree, {
      transitions: [tapTo(findElement(productTree, "add_to_cart"), "cart"), ...LINKS],
    }),
    cart: screenOf(cartTree, {
      transitions: [tapTo(findElement(cartTree, "btn_checkout"), "checkout"), ...LINKS],
    }),
    sorted: screenOf(sorted(options.sortedBroken === true), { transitions: [...LINKS] }),
  };
  const checkoutTransitions = [...typeTransitions(options.typed), ...LINKS];
  screens.checkout = screenOf(checkout(options), { transitions: checkoutTransitions });
  for (const field of Object.keys(ERROR_SCREEN) as ContactField[]) {
    screens[ERROR_SCREEN[field]] = screenOf(checkout(options, field), {
      transitions: checkoutTransitions,
    });
  }
  return graphOf("home", screens);
}

function findElement(root: El, identifier: string): El {
  const stack: El[] = [root];
  while (stack.length > 0) {
    const element = stack.pop();
    if (element === undefined) break;
    if (element.identifier === identifier) return element;
    stack.push(...(element.children ?? []));
  }
  throw new Error(`the screen has no ${identifier}`);
}
