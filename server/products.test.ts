import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createPublicContext(): TrpcContext {
  return {
    user: undefined,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("products router", () => {
  it("returns all products when called with no filters", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.all();

    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThanOrEqual(8);
  });

  it("filters products by brand", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({ brands: ["Optimum Nutrition"] });

    expect(Array.isArray(result)).toBe(true);
    result.forEach((p) => {
      expect(p.brand).toBe("Optimum Nutrition");
    });
  });

  it("filters products by category", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({ categories: ["بروتين"] });

    expect(Array.isArray(result)).toBe(true);
    result.forEach((p) => {
      expect(p.category).toBe("بروتين");
    });
  });

  it("filters products by price range", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({
      minPrice: 1000,
      maxPrice: 1200,
    });

    expect(Array.isArray(result)).toBe(true);
    result.forEach((p) => {
      expect(p.price).toBeGreaterThanOrEqual(1000);
      expect(p.price).toBeLessThanOrEqual(1200);
    });
  });

  it("returns a product by slug", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.bySlug({ slug: "gold-standard-whey-2kg" });

    expect(result).toBeDefined();
    expect(result!.slug).toBe("gold-standard-whey-2kg");
    expect(result!.name).toBe("Gold Standard Whey 2kg");
  });

  it("returns undefined for non-existent slug", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.bySlug({ slug: "non-existent" });

    expect(result).toBeUndefined();
  });

  it("returns best sellers", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.bestSellers();

    expect(Array.isArray(result)).toBe(true);
    result.forEach((p) => {
      expect(p.isBestSeller).toBe(1);
    });
  });

  it("returns new arrivals", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.newArrivals();

    expect(Array.isArray(result)).toBe(true);
    result.forEach((p) => {
      expect(p.isNew).toBe(1);
    });
  });

  it("searches products by name", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({ search: "Whey" });

    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThan(0);
  });

  it("sorts products by price ascending", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({ sort: "price-asc" });

    expect(Array.isArray(result)).toBe(true);
    for (let i = 1; i < result.length; i++) {
      expect(result[i]!.price).toBeGreaterThanOrEqual(result[i - 1]!.price);
    }
  });

  it("sorts products by rating descending", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.products.list({ sort: "rating" });

    expect(Array.isArray(result)).toBe(true);
    for (let i = 1; i < result.length; i++) {
      expect(result[i]!.rating).toBeLessThanOrEqual(result[i - 1]!.rating);
    }
  });
});
