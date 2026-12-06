export interface Category {
  readonly slug: string;
  readonly name: string;
}

export interface Product {
  readonly slug: string;
  readonly name: string;
  readonly categorySlug: string;
  readonly priceHalalas: number;
  readonly description: string;
}

export const CATEGORIES: readonly Category[] = [
  { slug: "coffee", name: "القهوة" },
  { slug: "dates", name: "التمور" },
];

export const PRODUCTS: readonly Product[] = [
  {
    slug: "arabic-coffee",
    name: "قهوة عربية محمصة - 500 جرام",
    categorySlug: "coffee",
    priceHalalas: 8500,
    description: "بن عربي محمص بدرجة متوسطة، مناسب للدلة.",
  },
  {
    slug: "cardamom-coffee",
    name: "قهوة مطحونة بالهيل - 250 جرام",
    categorySlug: "coffee",
    priceHalalas: 4250,
    description: "قهوة مطحونة مع الهيل الأخضر.",
  },
  {
    slug: "coffee-pot",
    name: "دلة قهوة نحاس",
    categorySlug: "coffee",
    priceHalalas: 14900,
    description: "دلة من النحاس بسعة لترين.",
  },
  {
    slug: "dates-sukkari",
    name: "تمر سكري - 1 كيلو",
    categorySlug: "dates",
    priceHalalas: 5800,
    description: "تمر سكري طري في عبوة واحدة.",
  },
  {
    slug: "dates-medjool",
    name: "تمر مجدول - 500 جرام",
    categorySlug: "dates",
    priceHalalas: 6500,
    description: "تمر مجدول كبير الحجم.",
  },
  {
    slug: "dates-khalas",
    name: "تمر خلاص - 2 كيلو",
    categorySlug: "dates",
    priceHalalas: 11000,
    description: "تمر خلاص في عبوة كبيرة.",
  },
];

export function findCategory(slug: string): Category | undefined {
  return CATEGORIES.find((category) => category.slug === slug);
}

export function findProduct(slug: string): Product | undefined {
  return PRODUCTS.find((product) => product.slug === slug);
}

export function productsInCategory(slug: string): Product[] {
  return PRODUCTS.filter((product) => product.categorySlug === slug);
}

/** The words as a shopper may write them: no diacritics, one alef, taa marbuta as haa, alef maqsura as yaa. */
function fold(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0640]/gu, "")
    .replace(/[آأإٱ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي");
}

export function searchProducts(query: string, bugs: readonly string[] = []): Product[] {
  const needle = query.trim();
  if (needle === "") {
    return [];
  }
  // The planted bug looks for the letters exactly as typed, so another spelling finds nothing.
  if (bugs.includes("broken-arabic-search")) {
    return PRODUCTS.filter((product) => product.name.includes(needle));
  }
  return PRODUCTS.filter((product) => fold(product.name).includes(fold(needle)));
}

export type SortOrder = "price-asc" | "price-desc";

/** The products in the order asked for. The planted bug lists the dearest first when asked for the cheapest. */
export function sortProducts(
  products: readonly Product[],
  order: string | null,
  bugs: readonly string[] = [],
): Product[] {
  if (order !== "price-asc" && order !== "price-desc") {
    return [...products];
  }
  const rising = order === "price-asc" && !bugs.includes("broken-sort");
  return [...products].sort((a, b) =>
    rising ? a.priceHalalas - b.priceHalalas : b.priceHalalas - a.priceHalalas,
  );
}
