import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAdminContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 1,
    openId: "admin-user",
    email: "admin@example.com",
    name: "Admin User",
    loginMethod: "manus",
    role: "admin",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

function createRegularContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 2,
    openId: "regular-user",
    email: "user@example.com",
    name: "Regular User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

describe("admin router", () => {
  it("admin.orders returns orders list for admin user", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    // Database may be empty but should not throw
    const result = await caller.admin.orders();
    expect(Array.isArray(result)).toBe(true);
  });

  it("regular user cannot access admin.orders", async () => {
    const ctx = createRegularContext();
    const caller = appRouter.createCaller(ctx);

    await expect(caller.admin.orders()).rejects.toThrow();
  });

  it("admin.updateOrderStatus validates status input", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    // Should not throw validation error for valid status
    // (May fail due to DB not having the order, but input validation should pass)
    try {
      await caller.admin.updateOrderStatus({ orderId: 999, status: "confirmed" });
    } catch (err: any) {
      // If error is not a validation error, it's a DB error which is fine
      expect(err.message).not.toContain("Zod");
    }
  });

  it("regular user cannot update order status", async () => {
    const ctx = createRegularContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.admin.updateOrderStatus({ orderId: 1, status: "shipped" })
    ).rejects.toThrow();
  });
});
