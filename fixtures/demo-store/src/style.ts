export const SITE_CSS = `@font-face {
  font-family: "Tajawal";
  font-style: normal;
  font-weight: 400;
  font-display: block;
  src: url("/assets/fonts/Tajawal-Regular.ttf") format("truetype");
}

@font-face {
  font-family: "Tajawal";
  font-style: normal;
  font-weight: 700;
  font-display: block;
  src: url("/assets/fonts/Tajawal-Bold.ttf") format("truetype");
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: "Tajawal", sans-serif;
  font-size: 1rem;
  line-height: 1.7;
  color: #1f1a17;
  background: #faf7f2;
  overflow-wrap: anywhere;
}

h1 {
  font-size: 1.75rem;
  line-height: 1.3;
  margin: 0.5rem 0 1rem;
}

h2 {
  font-size: 1.3rem;
  line-height: 1.4;
  margin: 0.5rem 0;
}

p {
  margin: 0.5rem 0;
}

a {
  color: #5a2e14;
}

img {
  display: block;
  max-width: 100%;
  height: auto;
}

fieldset {
  border: 0;
  margin: 0;
  padding: 0;
}

legend {
  font-weight: 700;
  margin-bottom: 0.5rem;
}

.site-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  padding: 0.75rem 1rem;
  background: #3b2216;
  color: #fff;
}

.site-header a {
  color: #fff;
  text-decoration: none;
}

.brand {
  font-size: 1.25rem;
  font-weight: 700;
}

.main-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}

.content {
  max-width: 1100px;
  margin: 0 auto;
  padding: 1rem;
}

.product-grid,
.category-list,
.cart-lines {
  display: grid;
  gap: 1rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.product-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
}

.category-list {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
}

.card,
.cart-line {
  background: #fff;
  border: 1px solid #e4d9c8;
  border-radius: 0.5rem;
  padding: 1rem;
}

.product-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.product-card h2 {
  font-size: 1.1rem;
  margin: 0.5rem 0 0;
}

.price {
  font-weight: 700;
  margin: 0;
}

.stock {
  color: #2e6b3a;
  margin: 0;
}

.button,
button {
  display: inline-block;
  min-height: 44px;
  padding: 0.6rem 1.1rem;
  border: 0;
  border-radius: 0.4rem;
  background: #5a2e14;
  color: #fff;
  font: inherit;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}

button.secondary {
  background: #7a6a5a;
}

.cookie-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  padding: 0.75rem 1rem;
  background: #efe6d6;
  border-bottom: 1px solid #d8c9ae;
}

.cookie-banner p {
  margin: 0;
}

.cookie-banner form {
  margin: 0;
}

.cart-form,
.add-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

.cart-line {
  display: grid;
  gap: 0.75rem;
}

.line-total {
  font-weight: 700;
  margin: 0;
}

select,
input {
  font: inherit;
  max-width: 100%;
  min-height: 44px;
  padding: 0.4rem 0.6rem;
  border: 1px solid #bba88a;
  border-radius: 0.4rem;
  background: #fff;
}

.checkout-layout {
  display: grid;
  gap: 1.5rem;
}

.order-summary,
.address-section,
.payment-section {
  min-width: 0;
}

.summary {
  margin: 0;
}

.summary-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid #ece4d6;
}

.summary-row dt,
.summary-row dd {
  margin: 0;
}

.summary-row dd {
  font-weight: 700;
}

.form-grid {
  display: grid;
  gap: 0.75rem;
}

.field {
  display: grid;
  gap: 0.3rem;
}

.field input {
  width: 100%;
}

.form-errors {
  margin: 0.75rem 0;
  padding: 0.75rem 1rem;
  border: 2px solid #b3261e;
  border-radius: 0.4rem;
  background: #fdecea;
}

.form-errors ul {
  margin: 0;
  padding-inline-start: 1.25rem;
}

.payment-option {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.5rem;
  padding: 0.6rem 0.8rem;
  border: 1px solid #bba88a;
  border-radius: 0.4rem;
  background: #fff;
}

.payment-option input {
  min-height: auto;
  margin: 0;
}

.product {
  display: grid;
  gap: 1.5rem;
}

.product-photo {
  width: 100%;
  max-width: 320px;
}

.search-form {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.5rem;
}

.search-form label {
  width: 100%;
}

.site-footer {
  margin-top: 2rem;
  padding: 1rem;
  background: #3b2216;
  color: #f5efe6;
}

.site-footer a {
  color: #fff;
  margin-inline-end: 1rem;
}

.sort-options {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  margin-block: 0.5rem;
}

.accepted-payments {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.accepted-payments li {
  border: 1px solid #d8c8b4;
  border-radius: 0.25rem;
  padding: 0.25rem 0.6rem;
}

/* Planted bugs: a strip wider than the screen, and a line cut off by a box too small for it. */
.promo-strip {
  width: 720px;
  white-space: nowrap;
}

.tagline {
  width: 9rem;
  overflow: hidden;
  white-space: nowrap;
}

/* Planted bugs of the cart, as classes on its list: a price drawn over its name, and every column on one cell on a phone. */
.cart-bug-overlap .cart-line > div {
  position: relative;
}

.cart-bug-overlap .cart-line .price {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
}

@media (max-width: 599px) {
  .cart-bug-narrow-break .cart-line > * {
    grid-row: 1;
    grid-column: 1;
  }
}

@media (min-width: 600px) {
  .form-grid {
    grid-template-columns: 1fr 1fr;
  }

  .cart-line {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}

@media (min-width: 700px) {
  .product {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: start;
  }
}

@media (min-width: 900px) {
  .checkout-layout {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    align-items: start;
  }
}
`;
