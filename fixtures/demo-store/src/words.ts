import type { Category, Product } from "./catalogue.js";
import { formatSar } from "./money.js";
import type { VariantId } from "./switches.js";

/**
 * The store's two languages (T065). Arabic is the store's own, and the default. English is on only under the
 * `lists` variant, and only for a shopper who chose it with the language control (`/lang`).
 */
export type Lang = "ar" | "en";

export const LANG_COOKIE = "lang";

/**
 * Every word the English side changes, in one table: [Arabic, English]. The Arabic is what the pages said before
 * T065, so with the variant off nothing moves. A word the table does not hold is an error at build time.
 */
const WORDS = {
  brand: ["متجر النور", "Al Noor Store"],
  footerText: ["متجر النور. جميع الحقوق محفوظة.", "Al Noor Store. All rights reserved."],
  home: ["الرئيسية", "Home"],
  search: ["البحث", "Search"],
  headerSearch: ["بحث", "Search"],
  searchAction: ["بحث", "Search"],
  cart: ["السلة", "Cart"],
  checkout: ["إتمام الشراء", "Checkout"],
  returnsPolicy: ["سياسة الاسترجاع والاستبدال", "Returns and exchanges"],
  mainMenu: ["القائمة الرئيسية", "Main menu"],
  footerMenu: ["روابط التذييل", "Footer links"],
  langToEnglish: ["English", "English"],
  langToArabic: ["العربية", "العربية"],
  welcome: ["مرحبًا بكم في متجر النور", "Welcome to Al Noor Store"],
  intro: [
    "قهوة عربية وتمور مختارة، بأسعار شاملة ضريبة القيمة المضافة.",
    "Arabic coffee and selected dates, with prices that include VAT.",
  ],
  categories: ["الأقسام", "Categories"],
  selected: ["منتجات مختارة", "Selected products"],
  findProduct: ["ابحث عن منتج", "Find a product"],
  offers: ["العروض", "Offers"],
  bannerRamadan: ["تمور رمضان بأسعار مخفضة", "Ramadan dates at lower prices"],
  bannerCoffeeWeek: ["أسبوع القهوة العربية", "Arabic coffee week"],
  otherCategories: ["أقسام أخرى", "Other categories"],
  pricesIncludeVat: ["الأسعار شاملة ضريبة القيمة المضافة.", "Prices include VAT."],
  sortMenu: ["ترتيب المنتجات", "Sort products"],
  sortLowHigh: ["السعر: من الأقل إلى الأعلى", "Price: low to high"],
  sortHighLow: ["السعر: من الأعلى إلى الأقل", "Price: high to low"],
  filterMenu: ["تصفية المنتجات", "Filter products"],
  price: ["السعر", "Price"],
  filter: ["تصفية", "Filter"],
  priceAll: ["كل الأسعار", "All prices"],
  priceUnder50: ["أقل من 50 ريالًا", "Under 50 SAR"],
  priceFrom50: ["50 ريالًا فأكثر", "50 SAR and over"],
  varietyAll: ["كل المنتجات", "All products"],
  varietySized: ["بأحجام مختلفة", "In several sizes"],
  inStock: ["متوفر في المخزون", "In stock"],
  addToCart: ["أضف إلى السلة", "Add to cart"],
  breadcrumb: ["مسار التصفح", "Breadcrumb"],
  size: ["الحجم", "Size"],
  quantity: ["الكمية", "Quantity"],
  increase: ["زيادة الكمية", "Increase quantity"],
  decrease: ["إنقاص الكمية", "Decrease quantity"],
  saveForLater: ["احفظ للاحقًا", "Save for later"],
  youMayAlsoLike: ["قد يعجبك أيضًا", "You may also like"],
  noResultsFor: ["لا توجد نتائج لـ", "No results for"],
  update: ["تحديث", "Update"],
  remove: ["إزالة", "Remove"],
  emptyCart: ["سلتك فارغة.", "Your cart is empty."],
  keepShopping: ["متابعة التسوق", "Keep shopping"],
  discountCode: ["كود الخصم", "Discount code"],
  apply: ["تطبيق", "Apply"],
  invalidCode: ["الكود غير صالح", "The code is not valid."],
  orderSummary: ["ملخص الطلب", "Order summary"],
  shipping: ["الشحن", "Shipping"],
  discount: ["الخصم", "Discount"],
  vatIncluded: ["ضريبة القيمة المضافة (15%) مشمولة", "VAT (15%) included"],
  total: ["الإجمالي", "Total"],
  emptyCheckout: [
    "سلتك فارغة. أضف منتجًا قبل إتمام الشراء.",
    "Your cart is empty. Add a product before checkout.",
  ],
  deliveryAddress: ["عنوان التوصيل", "Delivery address"],
  acceptedPayments: ["طرق الدفع المقبولة", "Accepted payment methods"],
  continueButton: ["متابعة", "Continue"],
  fieldFullName: ["الاسم الكامل", "Full name"],
  fieldBuildingNumber: ["رقم المبنى", "Building number"],
  fieldStreet: ["اسم الشارع", "Street name"],
  fieldDistrict: ["الحي", "District"],
  fieldCity: ["المدينة", "City"],
  fieldPostalCode: ["الرمز البريدي", "Postal code"],
  fieldAdditionalNumber: ["الرقم الإضافي", "Additional number"],
  fieldMobile: ["رقم الجوال", "Mobile number"],
} as const;

export type WordKey = keyof typeof WORDS;

export function word(lang: Lang, key: WordKey): string {
  return WORDS[key][lang === "en" ? 1 : 0];
}

const PRODUCT_NAMES_EN: Readonly<Record<string, string>> = {
  "arabic-coffee": "Roasted Arabic coffee - 500 g",
  "cardamom-coffee": "Ground cardamom coffee - 250 g",
  "coffee-pot": "Copper coffee pot",
  "dates-sukkari": "Sukkari dates - 1 kg",
  "dates-medjool": "Medjool dates - 500 g",
  "dates-khalas": "Khalas dates - 2 kg",
};

const CATEGORY_NAMES_EN: Readonly<Record<string, string>> = {
  coffee: "Coffee",
  dates: "Dates",
};

const SIZES_EN: Readonly<Record<string, string>> = {
  صغيرة: "Small",
  متوسطة: "Medium",
  كبيرة: "Large",
};

/** A product's name in the language. The made-up products of `many-products` are named by their number. */
export function productName(product: Product, lang: Lang): string {
  if (lang === "ar") {
    return product.name;
  }
  const known = PRODUCT_NAMES_EN[product.slug];
  if (known !== undefined) {
    return known;
  }
  const number = /^p-(\d+)$/.exec(product.slug)?.[1];
  return number === undefined ? product.name : `Specialty coffee no. ${number}`;
}

/** A category's name in the language. The made-up categories of `category-heavy` are numbered. */
export function categoryName(category: Category, lang: Lang): string {
  if (lang === "ar") {
    return category.name;
  }
  const known = CATEGORY_NAMES_EN[category.slug];
  if (known !== undefined) {
    return known;
  }
  const number = /^heavy-(\d+)$/.exec(category.slug)?.[1];
  return number === undefined ? category.name : `Section ${number}`;
}

/** A size as shown. The value sent in a form stays the catalogue's own word, so only the label changes. */
export function sizeLabel(size: string, lang: Lang): string {
  return lang === "en" ? (SIZES_EN[size] ?? size) : size;
}

/** A price in the language: the store's format in Arabic, and "SAR" in English. */
export function priceText(halalas: number, lang: Lang): string {
  if (lang === "ar") {
    return formatSar(halalas);
  }
  const riyals = Math.floor(halalas / 100);
  return `${riyals}.${String(halalas % 100).padStart(2, "0")} SAR`;
}

/** The language a request is in: English only under the `lists` variant, and only when the shopper chose it. */
export function readLang(raw: string | undefined, variants: readonly VariantId[]): Lang {
  return raw === "en" && variants.includes("lists") ? "en" : "ar";
}
