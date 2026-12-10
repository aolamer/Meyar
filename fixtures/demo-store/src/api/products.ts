import { findProduct, PRODUCTS, type Product, sortProducts } from "../catalogue.js";
import { type ApiContext, ApiError } from "./common.js";

function summary(product: Product): unknown {
  return {
    slug: product.slug,
    name: product.name,
    category: product.categorySlug,
    priceHalalas: product.priceHalalas,
  };
}

export function getProducts(context: ApiContext): unknown {
  const ordered = sortProducts(
    PRODUCTS,
    context.url.searchParams.get("sort"),
    context.switches.bugs,
  );
  return { products: ordered.map(summary) };
}

export function getProduct(slug: string): unknown {
  const product = findProduct(slug);
  if (product === undefined) {
    throw new ApiError(404, "not_found");
  }
  return {
    slug: product.slug,
    name: product.name,
    category: product.categorySlug,
    description: product.description,
    priceHalalas: product.priceHalalas,
  };
}
