import { describe, expect, it } from "vitest";
import {
  applyAdjustPurchasedQty,
  applySellItem,
  applyUnsellItem,
  computePersonalLedgerSummary,
  createInitialUserPersonalLedger,
  findLedgerItemFuzzy,
} from "../shared/personalLedger";
import {
  applyPersonalLedgerActions,
  parseLocalPersonalLedgerCommand,
} from "./_core/personalLedgerAi";

describe("Personal Capital & Stock Ledger (Isolated)", () => {
  it("computes exact totals for the user's 10,000 EGP capital & 17 initial items (27 units)", () => {
    const ledger = createInitialUserPersonalLedger("2026-12-04T00:00:00.000Z");
    const summary = computePersonalLedgerSummary(ledger);

    expect(summary.startingCapital).toBe(10000);
    expect(summary.effectiveCapital).toBe(10000);
    expect(summary.itemCount).toBe(17);
    expect(summary.totalPurchasedUnits).toBe(27);
    expect(summary.totalSoldUnits).toBe(0);
    expect(summary.totalRemainingUnits).toBe(27);

    // Exact sum of all 17 items purchase costs
    expect(summary.totalPurchaseCost).toBe(10155);
    // Remaining capital after purchases = 10,000 - 10,155 = -155 EGP
    expect(summary.capitalRemainingAfterPurchases).toBe(-155);
    expect(summary.cashOnHand).toBe(-155);

    // Exact sum if all 27 units sold at target prices
    expect(summary.totalRevenueIfAllSold).toBe(15375);
    expect(summary.totalNetProfitIfAllSold).toBe(5220);
    expect(summary.totalCashIfAllSold).toBe(15220);
    expect(summary.expectedRoiPct).toBe(51.4);
  });

  it("handles 1-tap default sale, custom-price sale, undo sale, and purchased qty adjustments", () => {
    let ledger = createInitialUserPersonalLedger();

    // 1. Sell 1 Dorian 60 at default price (1250 EGP, cost 900 -> +350 realized profit)
    const sale1 = applySellItem(ledger, "seed_dorian_60", 1);
    expect(sale1.soldQty).toBe(1);
    expect(sale1.revenueAdded).toBe(1250);
    ledger = sale1.state;

    let sum = computePersonalLedgerSummary(ledger);
    expect(sum.totalSoldUnits).toBe(1);
    expect(sum.totalRemainingUnits).toBe(26);
    expect(sum.collectedSalesRevenue).toBe(1250);
    expect(sum.realizedNetProfit).toBe(350);
    expect(sum.cashOnHand).toBe(1095); // -155 + 1250

    // 2. Sell 1 Gym Bag at custom price 800 instead of 850 (cost 450 -> +350 profit)
    const sale2 = applySellItem(ledger, "seed_gym_bag", 1, 800, "خصم خاص");
    expect(sale2.revenueAdded).toBe(800);
    ledger = sale2.state;

    sum = computePersonalLedgerSummary(ledger);
    expect(sum.collectedSalesRevenue).toBe(2050);
    expect(sum.realizedNetProfit).toBe(700);
    // Expected total revenue drops by 50 EGP because Gym Bag sold at 800 instead of 850
    expect(sum.totalRevenueIfAllSold).toBe(15325);
    expect(sum.totalNetProfitIfAllSold).toBe(5170);

    // 3. Undo the Gym Bag sale -> restores exact 800 revenue and 1 remaining unit
    const undo = applyUnsellItem(ledger, "seed_gym_bag", 1);
    expect(undo.undoneQty).toBe(1);
    ledger = undo.state;
    sum = computePersonalLedgerSummary(ledger);
    expect(sum.collectedSalesRevenue).toBe(1250);
    expect(sum.totalRevenueIfAllSold).toBe(15375);

    // 4. Increase Shaker purchased qty by +1 (cost +90, sell +150)
    ledger = applyAdjustPurchasedQty(ledger, "seed_shaker", 1);
    sum = computePersonalLedgerSummary(ledger);
    expect(sum.totalPurchasedUnits).toBe(28);
    expect(sum.totalPurchaseCost).toBe(10245);
    expect(sum.totalRevenueIfAllSold).toBe(15525);
  });

  it("matches Arabic product names accurately (distinguishing 30 vs 60 servings)", () => {
    const ledger = createInitialUserPersonalLedger();
    expect(findLedgerItemFuzzy(ledger.items, "دوريان 60")?.id).toBe("seed_dorian_60");
    expect(findLedgerItemFuzzy(ledger.items, "ريد ريكس 30")?.id).toBe("seed_redrex_30");
    expect(findLedgerItemFuzzy(ledger.items, "ريد ريكس 60")?.id).toBe("seed_redrex_60");
    expect(findLedgerItemFuzzy(ledger.items, "كرياتين ماخ")?.id).toBe("seed_creatine_max");
    expect(findLedgerItemFuzzy(ledger.items, "شنطة جيم")?.id).toBe("seed_gym_bag");
  });

  it("parses and executes Egyptian Arabic local fallback chat commands accurately", () => {
    const ledger = createInitialUserPersonalLedger();

    // Multi-item sale with custom price
    const parsed = parseLocalPersonalLedgerCommand("بعت 2 كرياتين ماخ و 1 شيكر ب 140", ledger);
    expect(parsed.actions).toHaveLength(2);

    const applied = applyPersonalLedgerActions(ledger, parsed.actions);
    expect(applied.appliedSummary).toHaveLength(2);
    const sum = computePersonalLedgerSummary(applied.state);
    // 2 * 650 + 1 * 140 = 1440 EGP collected
    expect(sum.collectedSalesRevenue).toBe(1440);
    expect(sum.totalSoldUnits).toBe(3);

    // Expense command
    const expParsed = parseLocalPersonalLedgerCommand("صرفت 150 شحن", applied.state);
    const expApplied = applyPersonalLedgerActions(applied.state, expParsed.actions);
    const sum2 = computePersonalLedgerSummary(expApplied.state);
    expect(sum2.totalExpenses).toBe(150);
    expect(sum2.cashOnHand).toBe(-155 + 1440 - 150);
  });
});
