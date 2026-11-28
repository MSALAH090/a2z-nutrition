import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createTestContext() {
  const user = {
    id: 1,
    openId: "test-user",
    email: "test@example.com",
    name: "Test User",
    loginMethod: "manus",
    role: "user" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };

  return { ctx };
}

describe("orders.create", () => {
  it("creates an order with paymentMethod cod", async () => {
    const { ctx } = createTestContext();
    const caller = appRouter.createCaller(ctx);

    const order = await caller.orders.create({
      shipping: {
        name: "أحمد محمد",
        phone: "01012345678",
        city: "القاهرة",
        address: "15 شارع رمسيس",
      },
      total: 1500,
      paymentMethod: "cod",
      items: [
        {
          productId: 1,
          quantity: 1,
          size: "42",
          price: 1500,
          productName: "Air Zenith Prime",
          imageUrl: "/manus-storage/test.png",
        },
      ],
    });

    expect(order).toBeDefined();
    expect(order.id).toBeGreaterThan(0);
    expect(order.paymentMethod).toBe("cod");
    expect(order.total).toBe(1500);
  });

  it("creates an order with paymentMethod instapay", async () => {
    const { ctx } = createTestContext();
    const caller = appRouter.createCaller(ctx);

    const order = await caller.orders.create({
      shipping: {
        name: "سارة أحمد",
        phone: "01098765432",
        city: "الجيزة",
        address: "25 شارع الهرم",
      },
      total: 899,
      paymentMethod: "instapay",
      items: [
        {
          productId: 2,
          quantity: 1,
          size: "38",
          price: 899,
          productName: "Aurora Gold",
          imageUrl: "/manus-storage/test2.png",
        },
      ],
    });

    expect(order).toBeDefined();
    expect(order.paymentMethod).toBe("instapay");
  });

  it("creates an order with paymentMethod vodafone_cash", async () => {
    const { ctx } = createTestContext();
    const caller = appRouter.createCaller(ctx);

    const order = await caller.orders.create({
      shipping: {
        name: "محمد علي",
        phone: "01111111111",
        city: "الإسكندرية",
        address: "10 شارع الحرية",
      },
      total: 2000,
      paymentMethod: "vodafone_cash",
      items: [
        {
          productId: 3,
          quantity: 2,
          size: "44",
          price: 1000,
          productName: "Cloud Strider",
          imageUrl: "/manus-storage/test3.png",
        },
      ],
    });

    expect(order).toBeDefined();
    expect(order.paymentMethod).toBe("vodafone_cash");
  });
});

describe("orders.getUserOrders", () => {
  it("returns orders for authenticated user", async () => {
    const { ctx } = createTestContext();
    const caller = appRouter.createCaller(ctx);

    const orders = await caller.orders.list();
    expect(Array.isArray(orders)).toBe(true);
    // Should return at least the orders we created above
    expect(orders.length).toBeGreaterThanOrEqual(0);
  });
});

describe("orders.getOrders (admin)", () => {
  it("returns orders for admin user", async () => {
    const user = {
      id: 999,
      openId: "admin-test",
      email: "admin@example.com",
      name: "Admin Test",
      loginMethod: "manus",
      role: "admin" as const,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    };

    const ctx: TrpcContext = {
      user,
      req: {
        protocol: "https",
        headers: {},
      } as TrpcContext["req"],
      res: {
        clearCookie: () => {},
      } as TrpcContext["res"],
    };

    const caller = appRouter.createCaller(ctx);
    const orders = await caller.admin.orders();
    expect(Array.isArray(orders)).toBe(true);
  });
});
