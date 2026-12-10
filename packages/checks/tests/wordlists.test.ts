import { describe, expect, it } from "vitest";
import {
  isAddToCart,
  isContinueSubmit,
  isProceedToCheckout,
  normalizeLabel,
  type RefusedCategory,
  refusedWording,
} from "../src/safety/wordlists.js";

const presentationForms = (...codePoints: number[]): string =>
  String.fromCharCode(...codePoints).normalize("NFKC");

function categories(label: string): Set<RefusedCategory> {
  return new Set(refusedWording(label));
}

describe("normalizeLabel", () => {
  it("lower cases Latin text", () => {
    expect(normalizeLabel("Pay NOW")).toBe("pay now");
    expect(normalizeLabel("PLACE Your ORDER")).toBe("place your order");
  });

  it("turns Arabic presentation forms into plain letters", () => {
    expect(presentationForms(0xfea9, 0xfed1, 0xfec9)).toBe("دفع");
    expect(normalizeLabel(presentationForms(0xfea9, 0xfed1, 0xfec9))).toBe("دفع");
    expect(
      normalizeLabel(
        `${presentationForms(0xfe83, 0xfed9, 0xfeaa)} ${presentationForms(0xfe8d, 0xfedd, 0xfec1, 0xfedd, 0xfe8f)}`,
      ),
    ).toBe("اكد الطلب");
  });

  it("removes diacritics and tatweel", () => {
    expect(normalizeLabel("أَكِّدُ الْطَلَبَ")).toBe("اكد الطلب");
    expect(normalizeLabel("اــــكــــد الطلب")).toBe("اكد الطلب");
    expect(normalizeLabel("متابَعـــة")).toBe("متابعه");
  });

  it("unifies alef forms, taa marbuta and alef maqsura", () => {
    expect(normalizeLabel("أ إ آ ٱ ا")).toBe("ا ا ا ا ا");
    expect(normalizeLabel("السلة")).toBe("السله");
    expect(normalizeLabel("إلى")).toBe("الي");
    expect(normalizeLabel("التالى")).toBe("التالي");
  });

  it("removes zero-width characters, soft hyphens and direction marks", () => {
    expect(normalizeLabel("أك\u200dد ال\u200cطلب")).toBe("اكد الطلب");
    expect(normalizeLabel("pay\u00ad now")).toBe("pay now");
    expect(normalizeLabel("\u200fأكد الطلب\u200e")).toBe("اكد الطلب");
    expect(normalizeLabel("\u202bمتابعة\u202c")).toBe("متابعه");
  });

  it("collapses runs of white space", () => {
    expect(normalizeLabel("place   your \t order")).toBe("place your order");
    expect(normalizeLabel("pay\u00a0now")).toBe("pay now");
    expect(normalizeLabel("  متابعة  ")).toBe("متابعه");
  });
});

describe("refusedWording", () => {
  it("refuses order wording in both languages", () => {
    for (const label of [
      "تأكيد الطلب",
      "أكد الطلب",
      "اطلب الآن",
      "إرسال الطلب",
      "تنفيذ الطلب",
      "Place Order",
      "PLACE YOUR ORDER",
      "place the order",
      "submit order",
      "Confirm Order",
      "complete order",
      "Order now",
      "complete purchase",
      "أَكِّد الطلب",
      "اُرسل الطلب",
    ]) {
      expect(categories(label), label).toContain("order");
    }
  });

  it("refuses pay wording in both languages", () => {
    for (const label of [
      "ادفع",
      "ادفع الآن",
      "ادفعي الآن",
      "ادفعوا",
      "الدفع الآن",
      "تأكيد الدفع",
      "إتمام الدفع",
      "Pay",
      "pay now",
      "PAY NOW",
      "Confirm Payment",
    ]) {
      expect(categories(label), label).toContain("pay");
    }
  });

  it("does not treat the bare noun الدفع as pay wording", () => {
    for (const label of [
      "الدفع",
      "طرق الدفع",
      "سياسة الدفع والاسترجاع",
      "payment methods",
      "Payment",
    ]) {
      expect(categories(label), label).not.toContain("pay");
    }
  });

  it("refuses buy-now wording in both languages", () => {
    for (const label of [
      "اشتر الآن",
      "اشتري الآن",
      "شراء الآن",
      "buy now",
      "Buy It Now",
      "buy with",
      "اشتري ا\u200dلآن",
    ]) {
      expect(categories(label), label).toContain("buy-now");
    }
  });

  it("does not treat every mention of buying as buy-now wording", () => {
    for (const label of ["الشراء", "سياسة الشراء", "buyer's guide", "my purchases"]) {
      expect(categories(label), label).not.toContain("buy-now");
    }
  });

  it("refuses express wallet buttons", () => {
    for (const label of [
      "Apple Pay",
      "apple pay",
      "آبل باي",
      "أبل باي",
      "Google Pay",
      "Samsung Pay",
      "STC Pay",
      "stc pay",
      "PayPal",
      "Shop Pay",
      "جوجل باي",
      "سامسونج باي",
      "Buy with Apple Pay",
    ]) {
      expect(categories(label), label).toContain("express-wallet");
    }
  });

  it("refuses instalment provider buttons", () => {
    for (const label of ["Tabby", "tamara", "تابي", "تمارا", "Pay with Tabby", "قسّمها مع تمارا"]) {
      expect(categories(label), label).toContain("instalment");
    }
  });

  it("matches whole words only", () => {
    expect(categories("ادفعت")).not.toContain("pay");
    expect(categories("orders")).not.toContain("order");
    expect(categories("buyer's guide")).not.toContain("buy-now");
    expect(categories("paywall")).not.toContain("pay");
    expect(categories("الطلبات")).not.toContain("order");
    expect(categories("")).toEqual(new Set());
    expect(categories("   ")).toEqual(new Set());
  });

  it("finds a refused phrase inside a longer label", () => {
    expect(categories("تسوق الآن وأكد الطلب")).toContain("order");
    expect(categories("سداد الطلبية")).not.toContain("pay");
    expect(categories("أضف للسلة واشتري الآن")).toContain("buy-now");
    expect(categories("التوصيل والدفع")).not.toContain("pay");
  });
});

describe("isProceedToCheckout", () => {
  it("accepts the cart wording in both languages", () => {
    for (const label of [
      "إتمام الشراء",
      "إتمام الطلب",
      "متابعة الشراء",
      "الانتقال للدفع",
      "المتابعة للدفع",
      "متابعة الدفع",
      "checkout",
      "Check Out",
      "CHECKOUT",
      "Proceed to Checkout",
      "اًتمام الشراء",
      "انتقل للدفع",
    ]) {
      expect(isProceedToCheckout(label), label).toBe(true);
    }
  });

  it("accepts the wording inside a longer label", () => {
    expect(isProceedToCheckout("إتمام الشراء ومتابعة الطلب")).toBe(true);
  });

  it("refuses when the label also carries order, pay or buy wording", () => {
    for (const label of [
      "إتمام الشراء وادفع الآن",
      "checkout and pay",
      "ادفع",
      "تأكيد الطلب",
      "اشتري الآن",
    ]) {
      expect(isProceedToCheckout(label), label).toBe(false);
    }
  });

  it("rejects unrelated labels", () => {
    for (const label of ["", "أضف للسلة", "تابعنا", "cart", "الدفع"]) {
      expect(isProceedToCheckout(label), label).toBe(false);
    }
  });
});

describe("isContinueSubmit", () => {
  it("accepts exactly the continue and next labels", () => {
    for (const label of [
      "متابعة",
      "استمرار",
      "استمر",
      "التالي",
      "التالى",
      "continue",
      "NEXT",
      "Continue",
    ]) {
      expect(isContinueSubmit(label), label).toBe(true);
    }
  });

  it("accepts a continue label followed by a step name", () => {
    for (const label of [
      "متابعة للشحن",
      "متابعة للدفع",
      "متابعة الدفع",
      "continue to shipping",
      "continue to payment",
      "next: shipping",
    ]) {
      expect(isContinueSubmit(label), label).toBe(true);
    }
  });

  it("refuses continue wording with anything else attached", () => {
    for (const label of [
      "المتابعة",
      "متابعة الطلب",
      "متابعة الآن",
      "متابعة الشراء",
      "التالي: العنوان",
      "اضف للسلة ثم متابعة",
      "استمرار الشراء والمتابعة",
    ]) {
      expect(isContinueSubmit(label), label).toBe(false);
    }
  });

  it("refuses any label that carries order, pay or buy wording", () => {
    for (const label of ["متابعة ثم ادفع", "continue and place order", "next then pay"]) {
      expect(isContinueSubmit(label), label).toBe(false);
    }
  });
});

describe("isAddToCart", () => {
  it("accepts the add-to-cart wording in both languages", () => {
    for (const label of [
      "أضف للسلة",
      "أضف إلى السلة",
      "إضافة للسلة",
      "إضافة إلى السلة",
      "أضف للعربة",
      "Add to Cart",
      "ADD TO BAG",
      "أَضِف للسلة",
    ]) {
      expect(isAddToCart(label), label).toBe(true);
    }
  });

  it("refuses when the label also carries order, pay or buy wording", () => {
    for (const label of ["أضف للسلة وادفع الآن", "add to cart and buy now"]) {
      expect(isAddToCart(label), label).toBe(false);
    }
  });

  it("rejects unrelated labels", () => {
    for (const label of ["", "أضف للمفضلة", "cart", "السلة", "المفضلة"]) {
      expect(isAddToCart(label), label).toBe(false);
    }
  });
});

describe("wording that must not slip past", () => {
  it("refuses the order spoken to the buyer", () => {
    for (const label of [
      "تأكيد طلبك",
      "أكد طلبك",
      "أكمل الطلب",
      "إكمال طلبك",
      "إنهاء الطلب",
      "إرسال طلبك",
      "اعتماد الطلب",
      "تأكيد الشراء",
      "place my order",
      "Confirm your order",
      "complete my order",
    ]) {
      expect(refusedWording(label), label).toContain("order");
    }
  });

  it("refuses more ways to say pay and buy", () => {
    for (const label of [
      "دفع الآن",
      "سدد الآن",
      "إكمال الدفع",
      "complete payment",
      "make payment",
    ]) {
      expect(refusedWording(label), label).toContain("pay");
    }
    for (const label of ["شراء فوري", "purchase now"]) {
      expect(refusedWording(label), label).toContain("buy-now");
    }
  });

  it("sees through attached prepositions", () => {
    for (const label of ["اضغط لتأكيد الطلب", "قم بإرسال الطلب", "ولتأكيد طلبك"]) {
      expect(refusedWording(label), label).toContain("order");
    }
  });

  it("sees through punctuation, symbols and unusual invisible characters", () => {
    for (const label of [
      "Place-Order",
      "place_order",
      "تأكيد-الطلب",
      "place\u200Border",
      "تأكيد\u200Bالطلب",
      "pl\u2063ace order",
      "تأ\u061Cكيد الطلب",
      "تأكيد الط\u06DCلب",
      "pla\u034Fce order",
      "pláce order",
    ]) {
      expect(refusedWording(label), JSON.stringify(label)).toContain("order");
    }
  });

  it("accepts continue wording with an arrow or chevron", () => {
    for (const label of ["متابعة ←", "Continue →", "التالي »", "Next >"]) {
      expect(isContinueSubmit(label), label).toBe(true);
    }
    for (const label of ["Continue & pay", "Next (place order)", "continue\u200Bpay"]) {
      expect(isContinueSubmit(label), JSON.stringify(label)).toBe(false);
    }
  });
});
