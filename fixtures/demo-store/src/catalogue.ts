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

export function searchProducts(query: string): Product[] {
  const needle = query.trim();
  if (needle === "") {
    return [];
  }
  return PRODUCTS.filter((product) => product.name.includes(needle));
}
