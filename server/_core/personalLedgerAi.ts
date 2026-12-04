import {
  applySellItem,
  applyUnsellItem,
  computePersonalLedgerSummary,
  findLedgerItemFuzzy,
  makeLedgerId,
  normalizeLedgerText,
  type PersonalLedgerItem,
  type PersonalLedgerState,
  type PersonalLedgerSummary,
} from "@shared/personalLedger";
import { getGeminiApiKeyInfo } from "./aiProductStudio";

const LEDGER_AI_MODELS = [
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-2.0-flash",
] as const;

export type PersonalLedgerAiAction =
  | { type: "sell_item"; itemId?: string; itemName?: string; qty?: number; unitPrice?: number; note?: string }
  | { type: "unsell_item"; itemId?: string; itemName?: string; qty?: number }
  | { type: "add_item"; name: string; category?: string; qtyPurchased?: number; buyPrice: number; sellPrice: number; notes?: string }
  | {
      type: "update_item";
      itemId?: string;
      itemName?: string;
      name?: string;
      category?: string;
      qtyPurchased?: number;
      buyPrice?: number;
      sellPrice?: number;
      notes?: string;
    }
  | { type: "delete_item"; itemId?: string; itemName?: string }
  | { type: "set_capital"; amount: number }
  | { type: "add_capital"; amount: number; note?: string }
  | { type: "withdraw_capital"; amount: number; note?: string }
  | { type: "add_expense"; title: string; amount: number; note?: string };

function fmtEgp(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")} ج.م`;
}

function tryExtractJson(rawText: string): Record<string, unknown> | null {
  if (!rawText) return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function applyPersonalLedgerActions(
  initialState: PersonalLedgerState,
  actions: PersonalLedgerAiAction[]
): {
  state: PersonalLedgerState;
  appliedSummary: string[];
  warnings: string[];
} {
  let state = initialState;
  const appliedSummary: string[] = [];
  const warnings: string[] = [];
  const nowIso = new Date().toISOString();

  for (const act of actions) {
    if (!act || typeof act !== "object" || !act.type) continue;

    switch (act.type) {
      case "sell_item": {
        const lookup = act.itemId || act.itemName || "";
        const target = findLedgerItemFuzzy(state.items, lookup);
        if (!target) {
          warnings.push(`لم أجد صنفاً باسم «${lookup}» في الدفتر.`);
          break;
        }
        const reqQty = Math.max(1, Math.round(Number(act.qty ?? 1) || 1));
        const customPrice =
          act.unitPrice !== undefined && Number.isFinite(Number(act.unitPrice)) && Number(act.unitPrice) >= 0
            ? Number(act.unitPrice)
            : undefined;
        const res = applySellItem(state, target.id, reqQty, customPrice, act.note);
        if (res.soldQty <= 0) {
          warnings.push(`الصنف «${target.name}» تم بيعه بالكامل بالفعل (المتبقي 0).`);
          break;
        }
        state = res.state;
        const remainingNow = (res.item?.qtyPurchased ?? 0) - (res.item?.qtySold ?? 0);
        appliedSummary.push(
          `تم تسجيل بيع ${res.soldQty} × ${target.name} بإجمالي ${fmtEgp(res.revenueAdded)} (المتبقي: ${remainingNow})`
        );
        break;
      }

      case "unsell_item": {
        const lookup = act.itemId || act.itemName || "";
        const target = findLedgerItemFuzzy(state.items, lookup);
        if (!target) {
          warnings.push(`لم أجد صنفاً باسم «${lookup}» للتراجع عن بيعه.`);
          break;
        }
        const reqQty = Math.max(1, Math.round(Number(act.qty ?? 1) || 1));
        const res = applyUnsellItem(state, target.id, reqQty);
        if (res.undoneQty <= 0) {
          warnings.push(`لا توجد مبيعات مسجلة لـ «${target.name}» للتراجع عنها.`);
          break;
        }
        state = res.state;
        appliedSummary.push(`تم التراجع عن بيع ${res.undoneQty} × ${target.name}`);
        break;
      }

      case "add_item": {
        const name = String(act.name ?? "").trim().slice(0, 140);
        if (!name) break;
        const qtyPurchased = Math.max(1, Math.round(Number(act.qtyPurchased ?? 1) || 1));
        const buyPrice = Math.max(0, Number(act.buyPrice ?? 0) || 0);
        const sellPrice = Math.max(0, Number(act.sellPrice ?? 0) || 0);
        const existing = findLedgerItemFuzzy(state.items, name);
        if (existing && normalizeLedgerText(existing.name) === normalizeLedgerText(name)) {
          const updated: PersonalLedgerItem = {
            ...existing,
            qtyPurchased: existing.qtyPurchased + qtyPurchased,
            buyPrice: buyPrice > 0 ? buyPrice : existing.buyPrice,
            sellPrice: sellPrice > 0 ? sellPrice : existing.sellPrice,
            updatedAt: nowIso,
          };
          state = {
            ...state,
            items: state.items.map((it) => (it.id === existing.id ? updated : it)),
            transactions: [
              {
                id: makeLedgerId("purch"),
                type: "purchase" as const,
                itemId: existing.id,
                title: `شراء إضافي +${qtyPurchased} × ${existing.name}`,
                qty: qtyPurchased,
                unitPrice: updated.buyPrice,
                amount: qtyPurchased * updated.buyPrice,
                createdAt: nowIso,
              },
              ...state.transactions,
            ].slice(0, 500),
            updatedAt: nowIso,
          };
          appliedSummary.push(`تم زيادة كمية «${existing.name}» بمقدار +${qtyPurchased} (الإجمالي ${updated.qtyPurchased})`);
        } else {
          const newItem: PersonalLedgerItem = {
            id: makeLedgerId("item"),
            name,
            category: String(act.category ?? "مكملات").trim().slice(0, 60) || "مكملات",
            qtyPurchased,
            buyPrice,
            sellPrice,
            qtySold: 0,
            actualRevenue: 0,
            notes: act.notes ? String(act.notes).slice(0, 300) : undefined,
            updatedAt: nowIso,
          };
          state = {
            ...state,
            items: [newItem, ...state.items],
            transactions: [
              {
                id: makeLedgerId("purch"),
                type: "purchase" as const,
                itemId: newItem.id,
                title: `شراء صنف جديد: ${qtyPurchased} × ${name}`,
                qty: qtyPurchased,
                unitPrice: buyPrice,
                amount: qtyPurchased * buyPrice,
                createdAt: nowIso,
              },
              ...state.transactions,
            ].slice(0, 500),
            updatedAt: nowIso,
          };
          appliedSummary.push(
            `تمت إضافة «${name}» (${qtyPurchased} قطعة × شراء ${fmtEgp(buyPrice)} / بيع ${fmtEgp(sellPrice)})`
          );
        }
        break;
      }

      case "update_item": {
        const lookup = act.itemId || act.itemName || "";
        const target = findLedgerItemFuzzy(state.items, lookup);
        if (!target) {
          warnings.push(`لم أجد صنفاً باسم «${lookup}» لتعديله.`);
          break;
        }
        const nextQty =
          act.qtyPurchased !== undefined && Number.isFinite(Number(act.qtyPurchased))
            ? Math.max(target.qtySold, Math.round(Number(act.qtyPurchased)))
            : target.qtyPurchased;
        const nextBuy =
          act.buyPrice !== undefined && Number.isFinite(Number(act.buyPrice)) && Number(act.buyPrice) >= 0
            ? Number(act.buyPrice)
            : target.buyPrice;
        const nextSell =
          act.sellPrice !== undefined && Number.isFinite(Number(act.sellPrice)) && Number(act.sellPrice) >= 0
            ? Number(act.sellPrice)
            : target.sellPrice;
        const updated: PersonalLedgerItem = {
          ...target,
          name: act.name && act.name.trim() ? act.name.trim().slice(0, 140) : target.name,
          category: act.category && act.category.trim() ? act.category.trim().slice(0, 60) : target.category,
          qtyPurchased: nextQty,
          buyPrice: nextBuy,
          sellPrice: nextSell,
          notes: act.notes !== undefined ? String(act.notes).slice(0, 300) : target.notes,
          updatedAt: nowIso,
        };
        state = {
          ...state,
          items: state.items.map((it) => (it.id === target.id ? updated : it)),
          updatedAt: nowIso,
        };
        appliedSummary.push(
          `تم تعديل «${updated.name}» (الكمية: ${updated.qtyPurchased} | شراء: ${fmtEgp(updated.buyPrice)} | بيع: ${fmtEgp(updated.sellPrice)})`
        );
        break;
      }

      case "delete_item": {
        const lookup = act.itemId || act.itemName || "";
        const target = findLedgerItemFuzzy(state.items, lookup);
        if (!target) {
          warnings.push(`لم أجد صنفاً باسم «${lookup}» لحذفه.`);
          break;
        }
        state = {
          ...state,
          items: state.items.filter((it) => it.id !== target.id),
          updatedAt: nowIso,
        };
        appliedSummary.push(`تم حذف الصنف «${target.name}» من الدفتر`);
        break;
      }

      case "set_capital": {
        const amount = Math.max(0, Number(act.amount ?? 0) || 0);
        state = {
          ...state,
          startingCapital: amount,
          updatedAt: nowIso,
        };
        appliedSummary.push(`تم ضبط رأس المال الأولي إلى ${fmtEgp(amount)}`);
        break;
      }

      case "add_capital": {
        const amount = Math.max(0, Number(act.amount ?? 0) || 0);
        if (amount <= 0) break;
        state = {
          ...state,
          transactions: [
            {
              id: makeLedgerId("cap"),
              type: "capital_add" as const,
              title: act.note ? `إضافة رأس مال: ${act.note}` : "إضافة رأس مال",
              amount,
              note: act.note,
              createdAt: nowIso,
            },
            ...state.transactions,
          ].slice(0, 500),
          updatedAt: nowIso,
        };
        appliedSummary.push(`تمت إضافة ${fmtEgp(amount)} إلى رأس المال`);
        break;
      }

      case "withdraw_capital": {
        const amount = Math.max(0, Number(act.amount ?? 0) || 0);
        if (amount <= 0) break;
        state = {
          ...state,
          transactions: [
            {
              id: makeLedgerId("wd"),
              type: "capital_withdraw" as const,
              title: act.note ? `سحب شخصي: ${act.note}` : "سحب من الكاش / رأس المال",
              amount,
              note: act.note,
              createdAt: nowIso,
            },
            ...state.transactions,
          ].slice(0, 500),
          updatedAt: nowIso,
        };
        appliedSummary.push(`تم تسجيل سحب بقيمة ${fmtEgp(amount)}`);
        break;
      }

      case "add_expense": {
        const amount = Math.max(0, Number(act.amount ?? 0) || 0);
        if (amount <= 0) break;
        const title = String(act.title ?? "مصروف").trim().slice(0, 140) || "مصروف";
        state = {
          ...state,
          transactions: [
            {
              id: makeLedgerId("exp"),
              type: "expense" as const,
              title,
              amount,
              note: act.note,
              createdAt: nowIso,
            },
            ...state.transactions,
          ].slice(0, 500),
          updatedAt: nowIso,
        };
        appliedSummary.push(`تم تسجيل مصروف «${title}» بقيمة ${fmtEgp(amount)}`);
        break;
      }
    }
  }

  return { state, appliedSummary, warnings };
}

function buildCompactStatusReply(summary: PersonalLedgerSummary, extraLines: string[] = []): string {
  const lines: string[] = [...extraLines];
  if (lines.length > 0) lines.push("");
  lines.push(`📊 **ملخص الدفتر الشخصي الآن:**`);
  lines.push(`• رأس المال الفعلي: **${fmtEgp(summary.effectiveCapital)}**`);
  lines.push(`• إجمالي المشتريات (${summary.totalPurchasedUnits} قطعة): **${fmtEgp(summary.totalPurchaseCost)}**`);
  lines.push(
    `• المتبقي من رأس المال بعد الشراء: **${
      summary.capitalRemainingAfterPurchases < 0
        ? `${fmtEgp(summary.capitalRemainingAfterPurchases)} (زيادة شراء عن رأس المال)`
        : fmtEgp(summary.capitalRemainingAfterPurchases)
    }**`
  );
  lines.push(
    `• المبيعات المحصّلة حتى الآن (${summary.totalSoldUnits} قطعة): **${fmtEgp(summary.collectedSalesRevenue)}** | الكاش في إيدك الآن: **${fmtEgp(summary.cashOnHand)}**`
  );
  lines.push(
    `• لو بعت كل البضاعة: إجمالي البيع **${fmtEgp(summary.totalRevenueIfAllSold)}** | صافي الربح **+${fmtEgp(summary.totalNetProfitIfAllSold)}** (${summary.expectedRoiPct}%) | الكاش النهائي **${fmtEgp(summary.totalCashIfAllSold)}**`
  );
  return lines.join("\n");
}

/**
 * Deterministic Arabic/English fallback parser so fast commands work reliably
 * even if Gemini is unavailable or rate-limited.
 */
export function parseLocalPersonalLedgerCommand(
  message: string,
  state: PersonalLedgerState
): { actions: PersonalLedgerAiAction[]; reply: string } {
  const normalized = normalizeLedgerText(message);
  const actions: PersonalLedgerAiAction[] = [];

  // 1. Set capital: "راس مالي 15000" / "راس المال 10000"
  const setCapMatch = normalized.match(/(?:راس\s*مالي|راس\s*المال)\s*(?:بقي|هو|=|علي)?\s*(\d+(?:\.\d+)?)/);
  if (setCapMatch && !/زود|اضف|ضيف|فاضل|متبقي|كام/.test(normalized)) {
    const amount = Number(setCapMatch[1]);
    if (Number.isFinite(amount) && amount >= 0) {
      actions.push({ type: "set_capital", amount });
    }
  }

  // 2. Add capital: "زود راس المال 2000"
  const addCapMatch = normalized.match(/(?:زود|ضيف|اضف)\s*(?:راس\s*المال|راس\s*مالي|كاش)\s*(?:ب)?\s*(\d+(?:\.\d+)?)/);
  if (addCapMatch) {
    const amount = Number(addCapMatch[1]);
    if (Number.isFinite(amount) && amount > 0) {
      actions.push({ type: "add_capital", amount });
    }
  }

  // 3. Withdraw: "سحبت 500 ..."
  const wdMatch = normalized.match(/(?:سحبت|اسحب)\s*(\d+(?:\.\d+)?)\s*(.*)?/);
  if (wdMatch) {
    const amount = Number(wdMatch[1]);
    if (Number.isFinite(amount) && amount > 0) {
      actions.push({ type: "withdraw_capital", amount, note: (wdMatch[2] || "").trim().slice(0, 80) || undefined });
    }
  }

  // 4. Expense: "صرفت 150 شحن"
  const expMatch = normalized.match(/(?:صرفت|مصروف|مصاريف)\s*(\d+(?:\.\d+)?)\s*(.*)?/);
  if (expMatch) {
    const amount = Number(expMatch[1]);
    if (Number.isFinite(amount) && amount > 0) {
      const title = (expMatch[2] || "مصروف").replace(/جنيه|جم/g, "").trim() || "مصروف";
      actions.push({ type: "add_expense", title, amount });
    }
  }

  // 5. Undo sale: "تراجع بيع ..." / "رجعت ..."
  if (/^(?:تراجع|رجعت|الغي\s*بيع)/.test(normalized)) {
    const cleaned = normalized.replace(/^(?:تراجع(?:\s*عن)?\s*بيع|رجعت|الغي\s*بيع)\s*/, "");
    const qtyMatch = cleaned.match(/^(\d+)\s+(.*)$/);
    const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
    const itemQuery = qtyMatch ? qtyMatch[2] : cleaned;
    const matched = findLedgerItemFuzzy(state.items, itemQuery);
    if (matched) {
      actions.push({ type: "unsell_item", itemId: matched.id, itemName: matched.name, qty });
    }
  }

  // 6. Sale command: "بعت 1 دوريان 60" / "بيعت شنطة جيم ب 800" / "بعت 2 كرياتين ماخ و 1 شيكر"
  if (actions.length === 0 && /(?:^|\s)(?:بعت|بيعت|بيع|اخصم)(?:\s|$)/.test(normalized) && !/لو\s*بعت|لما\s*ابيع|هبيع/.test(normalized)) {
    const body = normalized.replace(/^.*?(?:بعت|بيعت|بيع|اخصم)\s+/, "");
    const parts = body.split(/\s+و\s+|\s*,\s*|\s*،\s*/).filter(Boolean);
    for (const part of parts) {
      let segment = part.trim();
      let unitPrice: number | undefined;

      const priceMatch = segment.match(/(?:\s+ب\s*|\s+علي\s*|\s+بسعر\s*)(\d+(?:\.\d+)?)\s*(?:جنيه|جم|للواحد)?$/);
      if (priceMatch) {
        unitPrice = Number(priceMatch[1]);
        segment = segment.slice(0, priceMatch.index).trim();
      }

      let qty = 1;
      const leadingQty = segment.match(/^(\d+)\s+(.+)$/);
      if (leadingQty) {
        qty = Math.max(1, Number(leadingQty[1]));
        segment = leadingQty[2].trim();
      } else if (/^اتنين\s+/.test(segment)) {
        qty = 2;
        segment = segment.replace(/^اتنين\s+/, "");
      } else if (/^تلاته\s+/.test(segment)) {
        qty = 3;
        segment = segment.replace(/^تلاته\s+/, "");
      }

      const matched = findLedgerItemFuzzy(state.items, segment);
      if (matched) {
        actions.push({
          type: "sell_item",
          itemId: matched.id,
          itemName: matched.name,
          qty,
          unitPrice,
        });
      }
    }
  }

  // Build informative fallback reply
  const applied = applyPersonalLedgerActions(state, actions);
  const summary = computePersonalLedgerSummary(applied.state);

  const extraLines: string[] = [];
  if (applied.appliedSummary.length > 0) {
    extraLines.push(...applied.appliedSummary.map((s) => `✅ ${s}`));
  }
  if (applied.warnings.length > 0) {
    extraLines.push(...applied.warnings.map((w) => `⚠️ ${w}`));
  }

  if (/اكتر\s*(?:منتج|صنف).*(?:بيكسب|ربح)|اعلي\s*ربح/.test(normalized) && applied.state.items.length > 0) {
    const ranked = [...applied.state.items]
      .map((it) => ({
        name: it.name,
        unitProfit: it.sellPrice - it.buyPrice,
        totalProfit: (it.sellPrice - it.buyPrice) * it.qtyPurchased,
        remaining: Math.max(0, it.qtyPurchased - it.qtySold),
      }))
      .sort((a, b) => b.totalProfit - a.totalProfit)
      .slice(0, 5);
    extraLines.push("🏆 **أعلى 5 أصناف في إجمالي الربح:**");
    ranked.forEach((r, idx) => {
      extraLines.push(
        `${idx + 1}. **${r.name}** — ربح القطعة ${fmtEgp(r.unitProfit)} | إجمالي ربح الكمية ${fmtEgp(r.totalProfit)} (المتبقي: ${r.remaining})`
      );
    });
  }

  return {
    actions,
    reply: buildCompactStatusReply(summary, extraLines),
  };
}

function buildLedgerSystemPrompt(state: PersonalLedgerState, summary: PersonalLedgerSummary): string {
  const itemsList = state.items
    .map((it, idx) => {
      const rem = Math.max(0, it.qtyPurchased - it.qtySold);
      const unitProfit = it.sellPrice - it.buyPrice;
      return `${idx + 1}. [id=${it.id}] ${it.name} (${it.category}) | شراء=${it.qtyPurchased} × ${it.buyPrice} ج.م | سعر البيع=${it.sellPrice} ج.م | ربح القطعة=${unitProfit} | مباع=${it.qtySold} | متبقي=${rem} | محصّل=${it.actualRevenue} ج.م`;
    })
    .join("\n");

  return `أنت المحاسب الشخصي الذكي لصاحب متجر مكملات في مصر داخل "الدفتر الشخصي المنفصل" (لا علاقة له بالمتجر العام).
تتحدث بالعامية المصرية المهذبة والواضحة جداً، وتستخدم الأرقام الدقيقة فقط.

### الحالة المالية الحالية للدفتر:
- رأس المال الأولي: ${summary.startingCapital} ج.م
- رأس المال الفعلي (بعد الإضافات والمسحوبات): ${summary.effectiveCapital} ج.م
- إجمالي تكلفة المشتريات (${summary.totalPurchasedUnits} قطعة / ${summary.itemCount} صنف): ${summary.totalPurchaseCost} ج.م
- المتبقي من رأس المال بعد الشراء: ${summary.capitalRemainingAfterPurchases} ج.م
- المبيعات المحصّلة حتى الآن (${summary.totalSoldUnits} قطعة): ${summary.collectedSalesRevenue} ج.م
- المصاريف المسجلة: ${summary.totalExpenses} ج.م
- الكاش المتاح في اليد الآن: ${summary.cashOnHand} ج.م
- صافي الربح المحقق فعلياً حتى الآن: ${summary.realizedNetProfit} ج.م
- قيمة البضاعة المتبقية (${summary.totalRemainingUnits} قطعة): تكلفة ${summary.remainingStockCost} ج.م | بيع متوقع ${summary.remainingExpectedRevenue} ج.م
- لو بعت كل البضاعة: إجمالي البيع = ${summary.totalRevenueIfAllSold} ج.م | صافي الربح = ${summary.totalNetProfitIfAllSold} ج.م (${summary.expectedRoiPct}%) | إجمالي الكاش النهائي = ${summary.totalCashIfAllSold} ج.م

### قائمة الأصناف الحالية في الدفتر:
${itemsList || "(الدفتر فارغ حالياً)"}

### قواعد صارمة للاستجابة:
أعد كائن JSON فقط بدون أي نص خارجه بهذا الهيكل:
{
  "reply": "ردك المختصر والواضح بالمصري (اشرح ما نفذته أو أجب على سؤاله بدقة)",
  "actions": [ ... ]
}

أنواع الإجراءات المسموحة داخل "actions" (استخدمها فقط إذا طلب المستخدم تسجيل/تعديل/بيع/شراء/حذف/مصروف/رأس مال، وإلا اجعلها [] ):
1. { "type": "sell_item", "itemId": "exact_id_from_list", "itemName": "الاسم", "qty": 1, "unitPrice": 1250 }
   - ضع unitPrice فقط إذا ذكر المستخدم سعر بيع مختلف/مخصص، وإلا احذف الحقل ليُستخدم سعر البيع الافتراضي للصنف.
2. { "type": "unsell_item", "itemId": "exact_id", "itemName": "الاسم", "qty": 1 }
3. { "type": "add_item", "name": "اسم الصنف", "category": "مكملات|كرياتين|إكسسوارات|فيتامينات", "qtyPurchased": 1, "buyPrice": 500, "sellPrice": 750 }
4. { "type": "update_item", "itemId": "exact_id", "itemName": "الاسم", "name": "اسم جديد إن وجد", "qtyPurchased": 2, "buyPrice": 400, "sellPrice": 600 }
5. { "type": "delete_item", "itemId": "exact_id", "itemName": "الاسم" }
6. { "type": "set_capital", "amount": 10000 }
7. { "type": "add_capital", "amount": 2000, "note": "سبب" }
8. { "type": "withdraw_capital", "amount": 500, "note": "سبب" }
9. { "type": "add_expense", "title": "شحن / إعلانات", "amount": 150 }

مهم:
- لو قال المستخدم "بعت دوريان و 2 شيكر" نفّذ action لكل صنف داخل المصفوفة.
- لو سأل فقط ("فاضل كام؟" / "لو بعت كل حاجة هكسب كام؟") أعد actions: [] واجب بالأرقام الدقيقة.`;
}

async function callGeminiPersonalLedger(
  message: string,
  state: PersonalLedgerState,
  summary: PersonalLedgerSummary
): Promise<{ reply: string; actions: PersonalLedgerAiAction[] } | null> {
  const { apiKey } = await getGeminiApiKeyInfo();
  if (!apiKey) return null;

  const systemInstruction = buildLedgerSystemPrompt(state, summary);
  const recentHistory = state.chatHistory.slice(-8).map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.content.slice(0, 1200) }],
  }));

  const body = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [
      ...recentHistory,
      { role: "user", parts: [{ text: message }] },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
    },
  };

  for (const model of LEDGER_AI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 16_000);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      if (!response.ok) {
        if (response.status === 404 || response.status === 429 || response.status >= 500) {
          continue;
        }
        return null;
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = (data.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("\n")
        .trim();

      const parsed = tryExtractJson(rawText);
      if (!parsed) continue;

      const reply = String(parsed.reply ?? "").trim();
      const rawActions = Array.isArray(parsed.actions)
        ? (parsed.actions as PersonalLedgerAiAction[])
        : [];
      if (reply || rawActions.length > 0) {
        return { reply, actions: rawActions };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function runPersonalLedgerChat(
  message: string,
  currentState: PersonalLedgerState
): Promise<{
  state: PersonalLedgerState;
  summary: PersonalLedgerSummary;
  reply: string;
  appliedSummary: string[];
}> {
  const trimmed = message.trim().slice(0, 4000);
  const nowIso = new Date().toISOString();
  const currentSummary = computePersonalLedgerSummary(currentState);

  const aiResult = await callGeminiPersonalLedger(trimmed, currentState, currentSummary);

  let nextState = currentState;
  let appliedSummary: string[] = [];
  let replyText = "";

  if (aiResult) {
    const applied = applyPersonalLedgerActions(currentState, aiResult.actions);
    nextState = applied.state;
    appliedSummary = applied.appliedSummary;
    const nextSummary = computePersonalLedgerSummary(nextState);

    const parts: string[] = [];
    if (aiResult.reply) parts.push(aiResult.reply);
    if (applied.warnings.length > 0) {
      parts.push(applied.warnings.map((w) => `⚠️ ${w}`).join("\n"));
    }
    if (applied.appliedSummary.length > 0) {
      parts.push(
        `\n💰 **تحديث فوري:** الكاش في إيدك الآن **${fmtEgp(nextSummary.cashOnHand)}** | المبيعات المحصّلة **${fmtEgp(nextSummary.collectedSalesRevenue)}** | المتبقي من البضاعة **${nextSummary.totalRemainingUnits} قطعة** (بيع متوقع ${fmtEgp(nextSummary.remainingExpectedRevenue)})`
      );
    }
    replyText = parts.join("\n").trim() || buildCompactStatusReply(nextSummary);
  } else {
    const local = parseLocalPersonalLedgerCommand(trimmed, currentState);
    const applied = applyPersonalLedgerActions(currentState, local.actions);
    nextState = applied.state;
    appliedSummary = applied.appliedSummary;
    replyText = local.reply;
  }

  const userMsg = {
    id: makeLedgerId("usr"),
    role: "user" as const,
    content: trimmed,
    createdAt: nowIso,
  };
  const assistantMsg = {
    id: makeLedgerId("ast"),
    role: "assistant" as const,
    content: replyText,
    appliedSummary: appliedSummary.length > 0 ? appliedSummary : undefined,
    createdAt: new Date().toISOString(),
  };

  nextState = {
    ...nextState,
    chatHistory: [...nextState.chatHistory, userMsg, assistantMsg].slice(-60),
    updatedAt: assistantMsg.createdAt,
  };

  return {
    state: nextState,
    summary: computePersonalLedgerSummary(nextState),
    reply: replyText,
    appliedSummary,
  };
}
