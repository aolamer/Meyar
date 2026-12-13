import type { VariantId } from "./switches.js";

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
  /** Optional asset basename when a generated product reuses an existing image. */
  readonly imageSlug?: string;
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

/** Number of extra deterministic coffee products exposed under the `many-products` variant. */
export const MANY_PRODUCTS_COUNT = 500;

const EXTRA_COFFEE_PRODUCTS: readonly Product[] = Array.from(
  { length: MANY_PRODUCTS_COUNT },
  (_, index): Product => {
    const n = index + 1;
    return {
      slug: `p-${n}`,
      name: `قهوة مختصة رقم ${n}`,
      categorySlug: "coffee",
      priceHalalas: 3500 + (n % 20) * 250,
      description: `بن قهوة مختصة محمص طازج رقم ${n}.`,
      imageSlug: "arabic-coffee",
    };
  },
);

const EXTRA_COFFEE_BY_SLUG: ReadonlyMap<string, Product> = new Map(
  EXTRA_COFFEE_PRODUCTS.map((product) => [product.slug, product]),
);

/** Number of made-up categories the `category-heavy` variant adds (spec 010, T039). */
export const CATEGORY_HEAVY_COUNT = 40;

/** The made-up categories of `category-heavy`: each is a working page that shows one of the store's products. */
export const HEAVY_CATEGORIES: readonly Category[] = Array.from(
  { length: CATEGORY_HEAVY_COUNT },
  (_, index) => ({ slug: `heavy-${index + 1}`, name: `قسم ${index + 1}` }),
);

export function findCategory(
  slug: string,
  variants: readonly VariantId[] = [],
): Category | undefined {
  const base = CATEGORIES.find((category) => category.slug === slug);
  if (base !== undefined || !variants.includes("category-heavy")) {
    return base;
  }
  return HEAVY_CATEGORIES.find((category) => category.slug === slug);
}

/** Finds a product by slug, including the 500 extra coffee products when `many-products` is on. */
export function findProduct(
  slug: string,
  variants: readonly VariantId[] = [],
): Product | undefined {
  const base = PRODUCTS.find((product) => product.slug === slug);
  if (base !== undefined) {
    return base;
  }
  return variants.includes("many-products") ? EXTRA_COFFEE_BY_SLUG.get(slug) : undefined;
}

/** Lists products in a category, adding `p-1` … `p-500` to coffee under `many-products`. */
export function productsInCategory(slug: string, variants: readonly VariantId[] = []): Product[] {
  const base = PRODUCTS.filter((product) => product.categorySlug === slug);
  if (slug === "coffee" && variants.includes("many-products")) {
    return [...base, ...EXTRA_COFFEE_PRODUCTS];
  }
  const heavy = HEAVY_CATEGORIES.findIndex((category) => category.slug === slug);
  if (heavy >= 0 && variants.includes("category-heavy")) {
    const product = PRODUCTS[heavy % PRODUCTS.length];
    return product === undefined ? [] : [product];
  }
  return base;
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
