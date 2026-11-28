import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createPublicContext(): TrpcContext {
  return {
    user: undefined,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("coupons router", () => {
  it("rejects an unknown coupon without exposing discount data", async () => {
    const caller = appRouter.createCaller(createPublicContext());
    const result = await caller.coupons.validate({ code: "DOES-NOT-EXIST" });

    expect(result).toEqual({ valid: false, discountPercent: 0 });
  });

  it("returns nutrition fields on product details", async () => {
    const caller = appRouter.createCaller(createPublicContext());
    const result = await caller.products.bySlug({ slug: "gold-standard-whey-2kg" });

    expect(result).toBeDefined();
    expect(result).toHaveProperty("nutritionFacts");
    expect(result).toHaveProperty("ingredients");
  });
});
