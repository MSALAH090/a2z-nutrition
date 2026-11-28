import { describe, expect, it } from "vitest";
import {
  computeAccountingAnalytics,
  computeWeightedAverageCost,
  parseLocalDate,
} from "@shared/accountingMath";

describe("CPA-Grade Accounting & Inventory Math", () => {
  const now = new Date(2026, 10, 25, 14, 0, 0); // 2026-11-25 14:00 local

  const products = [
    {
      id: 1,
      name: "Whey Protein 2kg",
      brand: "ON",
      category: "بروتين",
      imageUrl: "/p1.jpg",
      price: 2000,
      stock: 5,
    },
    {
      id: 2,
      name: "Creatine 300g",
      brand: "SOLE",
      category: "كرياتين",
      imageUrl: "/p2.jpg",
      price: 1000,
      stock: 10,
    },
  ];

  const accounting = {
    openingCapital: 10_000,
    inventory: {
      "1": { stock: 5, costPrice: 1400 }, // 5 * 1400 = 7,000 cost, 10,000 retail
      "2": { stock: 10, costPrice: 600 }, // 10 * 600 = 6,000 cost, 10,000 retail
    },
    expenses: [
      { id: "e1", title: "إعلانات", amount: 500, date: "2026-11-25" },
    ],
  };

  it("excludes courier shipping from profit, multiplies pack COGS/units, and deducts coupons & expenses accurately", () => {
    const orders = [
      // Order 1 (delivered today): 1x "باك 3 عبوات • شوكولاتة" of Creatine (3 units! packPrice = 2700),
      // coupon 10% (-270 => productRevenue = 2430), shipping = 85 => total = 2515.
      // True COGS = 3 units * 600 = 1800. True Gross Profit = 2430 - 1800 = 630 (NOT 2515 - 600 = 1915!)
      {
        id: 101,
        status: "delivered",
        total: 2515,
        subtotal: 2700,
        shippingCost: 85,
        discountAmount: 270,
        couponCode: "VIP10",
        shippingName: "أحمد",
        shippingCity: "أسوان",
        paymentMethod: "cod",
        createdAt: now,
        items: [
          {
            id: 1,
            productId: 2,
            quantity: 1,
            size: "باك 3 عبوات • شوكولاتة",
            price: 2700,
            productName: "Creatine 300g",
            imageUrl: "/p2.jpg",
          },
        ],
      },
      // Order 2 (pending today): 1x Whey single tub (2000), shipping 50 => total 2050. COGS = 1400, Gross = 600
      {
        id: 102,
        status: "pending",
        total: 2050,
        subtotal: 2000,
        shippingCost: 50,
        discountAmount: 0,
        couponCode: null,
        shippingName: "محمد",
        shippingCity: "القاهرة",
        paymentMethod: "cod",
        createdAt: now,
        items: [
          {
            id: 2,
            productId: 1,
            quantity: 1,
            size: "عبوة واحدة",
            price: 2000,
            productName: "Whey Protein 2kg",
            imageUrl: "/p1.jpg",
          },
        ],
      },
      // Order 3 (cancelled): must be completely excluded!
      {
        id: 103,
        status: "cancelled",
        total: 2050,
        subtotal: 2000,
        shippingCost: 50,
        discountAmount: 0,
        couponCode: null,
        shippingName: "ملغي",
        shippingCity: "القاهرة",
        paymentMethod: "cod",
        createdAt: now,
        items: [
          {
            id: 3,
            productId: 1,
            quantity: 1,
            size: "عبوة واحدة",
            price: 2000,
            productName: "Whey Protein 2kg",
            imageUrl: "/p1.jpg",
          },
        ],
      },
    ];

    const allActive = computeAccountingAnalytics({
      products,
      orders,
      accounting,
      deliveredOnly: false,
      now,
    });

    // Units = 3 (pack) + 1 (single) = 4 physical bottles
    expect(allActive.total.units).toBe(4);
    expect(allActive.total.orders).toBe(2);
    // Product revenue = 2430 + 2000 = 4430 (shipping 85+50=135 kept separate!)
    expect(allActive.total.productRevenue).toBe(4430);
    expect(allActive.total.shippingCollected).toBe(135);
    expect(allActive.total.cogs).toBe(1800 + 1400); // 3200
    expect(allActive.total.grossProfit).toBe(4430 - 3200); // 1230
    expect(allActive.total.expenses).toBe(500);
    expect(allActive.total.netProfit).toBe(1230 - 500); // 730
    expect(allActive.daily.netProfit).toBe(730);

    // Inventory & Equity valuation (no double COGS deduction):
    // Inventory cost = 7000 + 6000 = 13000; Retail = 20000; Expected profit = 7000
    // Cash balance = 10000 opening + 4430 productRevenue - 500 expenses = 13930
    // Total Equity = 13930 cash + 13000 inventory = 26930
    // (Matches Initial Equity [10000 cash + 16200 initial stock] + 730 netProfit = 26930!)
    expect(allActive.inventoryCostCapital).toBe(13_000);
    expect(allActive.inventoryRetailValue).toBe(20_000);
    expect(allActive.expectedInventoryProfit).toBe(7_000);
    expect(allActive.cashBalance).toBe(13_930);
    expect(allActive.totalBusinessCapital).toBe(26_930);

    // Realized (delivered only) separates cash-in-hand vs pending pipeline + in-transit inventory
    const realized = computeAccountingAnalytics({
      products,
      orders,
      accounting,
      deliveredOnly: true,
      now,
    });
    expect(realized.total.orders).toBe(1);
    expect(realized.total.productRevenue).toBe(2430);
    expect(realized.total.cogs).toBe(1800);
    expect(realized.total.netProfit).toBe(630 - 500); // 130
    expect(realized.pipeline.orders).toBe(1);
    expect(realized.pipeline.profit).toBe(600);
    expect(realized.inventoryInTransitCost).toBe(1400);
    // Initial Equity (26,200) + realized netProfit (130) = 26,330
    expect(realized.totalBusinessCapital).toBe(26_330);
  });

  it("deducts courier shipping subsidy on Free-Shipping orders and preserves historical item unitCost", () => {
    const updatedAccounting = {
      openingCapital: 5_000,
      inventory: {
        // Later supplier cost increased to 950, should NOT rewrite historical order #201!
        "2": { stock: 9, costPrice: 950 },
      },
      expenses: [],
    };
    const freeShipOrders = [
      {
        id: 201,
        status: "delivered",
        total: 1000,
        subtotal: 1000,
        shippingCost: 0, // Free shipping for customer
        actualCourierCost: 85, // Store paid 85 EGP to Upper Egypt courier
        discountAmount: 0,
        couponCode: null,
        shippingName: "سارة",
        shippingCity: "أسيوط",
        paymentMethod: "instapay",
        createdAt: now,
        items: [
          {
            id: 10,
            productId: 2,
            quantity: 1,
            size: "عبوة واحدة",
            price: 1000,
            unitCost: 600, // Historical cost snapshot at time of sale
            unitsPerPack: 1,
            productName: "Creatine 300g",
            imageUrl: "/p2.jpg",
          },
        ],
      },
    ];

    const res = computeAccountingAnalytics({
      products,
      orders: freeShipOrders,
      accounting: updatedAccounting,
      deliveredOnly: false,
      shippingZoneFees: { cairoGiza: 50, deltaCanal: 65, upperRedSea: 85 },
      now,
    });

    // Historical unitCost (600) used instead of new supplier cost (950)
    expect(res.total.cogs).toBe(600);
    expect(res.total.grossProfit).toBe(400);
    // Free-shipping courier fee (85) deducted from net profit & cash
    expect(res.total.shippingSubsidy).toBe(85);
    expect(res.total.netProfit).toBe(400 - 85); // 315
    expect(res.cashBalance).toBe(5_000 + 1_000 - 85); // 5915
  });

  it("reflects true losses honestly in Net Equity instead of clamping to zero", () => {
    const lossAccounting = {
      openingCapital: 10_000,
      inventory: { "1": { stock: 5, costPrice: 1400 } },
      expenses: [{ id: "big", title: "حملة إعلانية", amount: 3000, date: "2026-11-25" }],
    };
    const res = computeAccountingAnalytics({
      products: [products[0]],
      orders: [],
      accounting: lossAccounting,
      now,
    });
    expect(res.total.netProfit).toBe(-3000);
    // 10000 + 7000 - 3000 = 14000 (not 17000!)
    expect(res.totalBusinessCapital).toBe(14_000);
  });

  it("parses ISO YYYY-MM-DD dates in local time without shifting days", () => {
    const d = parseLocalDate("2026-11-25");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(10);
    expect(d.getDate()).toBe(25);
  });

  it("computes Weighted Average Cost (WAC) across shipments and deducts courier loss on returned orders", () => {
    // Old stock: 10 units at 1000 EGP + new shipment: 10 units at 1400 EGP -> 1200 EGP WAC
    expect(computeWeightedAverageCost(10, 1000, 10, 1400)).toBe(1200);
    // Empty old stock uses new cost directly
    expect(computeWeightedAverageCost(0, 1000, 5, 1350)).toBe(1350);

    const withReturn = computeAccountingAnalytics({
      products,
      orders: [
        {
          id: 301,
          status: "returned",
          total: 2050,
          subtotal: 2000,
          shippingCost: 50,
          actualCourierCost: 85, // Store lost 85 EGP courier fee on refused/returned parcel
          discountAmount: 0,
          couponCode: null,
          shippingName: "راجع",
          shippingCity: "أسيوط",
          paymentMethod: "cod",
          createdAt: now,
          items: [
            {
              id: 30,
              productId: 1,
              quantity: 1,
              size: "عبوة واحدة",
              price: 2000,
              unitCost: 1400,
              unitsPerPack: 1,
              productName: "Whey Protein 2kg",
              imageUrl: "/p1.jpg",
            },
          ],
        },
      ],
      accounting: {
        openingCapital: 10_000,
        inventory: { "1": { stock: 5, costPrice: 1400 } },
        expenses: [],
      },
      now,
    });

    expect(withReturn.total.productRevenue).toBe(0);
    expect(withReturn.total.cogs).toBe(0);
    expect(withReturn.returnedOrdersCount).toBe(1);
    expect(withReturn.totalReturnCourierLoss).toBe(85);
    expect(withReturn.total.shippingSubsidy).toBe(85);
    expect(withReturn.total.netProfit).toBe(-85);
    expect(withReturn.cashBalance).toBe(10_000 - 85);
  });

  it("excludes pre-reset legacy orders when accounting.resetAt is set and starts P&L clean from scratch", () => {
    const resetIso = "2026-11-26T00:00:00.000Z";
    const beforeResetOrder = {
      id: 401,
      status: "delivered",
      total: 2000,
      subtotal: 2000,
      shippingCost: 0,
      discountAmount: 0,
      couponCode: null,
      shippingName: "طلب تجريبي قديم",
      shippingCity: "القاهرة",
      paymentMethod: "cod",
      createdAt: "2026-11-25T10:00:00.000Z",
      items: [
        {
          id: 41,
          productId: 1,
          quantity: 1,
          size: "عبوة واحدة",
          price: 2000,
          unitCost: 1300,
          unitsPerPack: 1,
          productName: "Whey Protein 2kg",
          imageUrl: "/p1.jpg",
        },
      ],
    };
    const afterResetOrder = {
      ...beforeResetOrder,
      id: 402,
      shippingName: "أول طلب بعد التصفير",
      createdAt: "2026-11-27T12:00:00.000Z",
    };

    const res = computeAccountingAnalytics({
      products: [products[0]],
      orders: [beforeResetOrder, afterResetOrder],
      accounting: {
        openingCapital: 0,
        inventory: { "1": { stock: 10, costPrice: 1300 } },
        expenses: [],
        resetAt: resetIso,
      },
      now: new Date("2026-11-27T15:00:00.000Z"),
    });

    expect(res.total.orders).toBe(1);
    expect(res.total.productRevenue).toBe(2000);
    expect(res.total.cogs).toBe(1300);
    expect(res.total.netProfit).toBe(700);
    expect(res.inventoryCostCapital).toBe(13_000);
    expect(res.inventoryRetailValue).toBe(20_000);
  });

  it("tracks added products and stock increases on top of capital baseline (e.g. 20 -> 21 products)", () => {
    const res = computeAccountingAnalytics({
      products: [
        products[0],
        products[1],
        {
          id: 3,
          name: "New Product #21",
          brand: "SOLE",
          category: "كرياتين",
          imageUrl: "/p3.jpg",
          price: 1500,
          stock: 8,
        },
      ],
      orders: [],
      accounting: {
        openingCapital: 0,
        inventory: {
          "1": { stock: 10, costPrice: 1300 },
          "2": { stock: 5, costPrice: 650 },
          "3": { stock: 8, costPrice: 1000 },
        },
        expenses: [],
        capitalBaseline: {
          productsCount: 2,
          totalUnits: 15,
          inventoryCostValue: 16_250,
          addedProductsCount: 1,
          addedUnitsCount: 8,
          addedStockCapital: 8_000,
          startedAt: "2026-11-28T00:00:00.000Z",
        },
      },
      now,
    });

    expect(res.inventoryCostCapital).toBe(24_250); // 16,250 + 8,000
    expect(res.totalBusinessCapital).toBe(24_250);
    expect(res.capitalGrowth.productsDelta).toBe(1);
    expect(res.capitalGrowth.addedProductsCount).toBe(1);
    expect(res.capitalGrowth.addedUnitsCount).toBe(8);
    expect(res.capitalGrowth.addedStockCapital).toBe(8_000);
    expect(res.capitalGrowth.inventoryCapitalDelta).toBe(8_000);
  });
});
