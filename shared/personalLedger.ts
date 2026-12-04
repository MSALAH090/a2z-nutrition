/**
 * Isolated Personal Capital & Stock Ledger (الدفتر الشخصي)
 * Completely independent from storefront products, orders, inventory, and official accounting.
 */

export type PersonalLedgerTxnType =
  | "sale"
  | "purchase"
  | "expense"
  | "capital_add"
  | "capital_withdraw"
  | "adjustment";

export interface PersonalLedgerItem {
  id: string;
  name: string;
  category: string;
  qtyPurchased: number;
  buyPrice: number;
  sellPrice: number;
  qtySold: number;
  /** Exact EGP collected from sales of this item (supports custom/discounted sale prices). */
  actualRevenue: number;
  notes?: string;
  updatedAt: string;
}

export interface PersonalLedgerTransaction {
  id: string;
  type: PersonalLedgerTxnType;
  itemId?: string | null;
  title: string;
  qty?: number;
  unitPrice?: number;
  amount: number;
  note?: string;
  createdAt: string;
}

export interface PersonalLedgerChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  appliedSummary?: string[];
  createdAt: string;
}

export interface PersonalLedgerState {
  version: number;
  startingCapital: number;
  items: PersonalLedgerItem[];
  transactions: PersonalLedgerTransaction[];
  chatHistory: PersonalLedgerChatMessage[];
  updatedAt: string;
}

export interface PersonalLedgerSummary {
  startingCapital: number;
  extraCapitalAdded: number;
  capitalWithdrawn: number;
  effectiveCapital: number;

  itemCount: number;
  totalPurchasedUnits: number;
  totalSoldUnits: number;
  totalRemainingUnits: number;
  sellThroughPct: number;

  totalPurchaseCost: number;
  /** effectiveCapital - totalPurchaseCost (negative means spent above capital). */
  capitalRemainingAfterPurchases: number;

  totalExpenses: number;
  collectedSalesRevenue: number;
  soldItemsCost: number;
  /** Realized profit from units actually sold so far minus operating expenses. */
  realizedNetProfit: number;
  /** Exact liquid cash currently in hand: effectiveCapital - totalPurchaseCost + collectedSalesRevenue - totalExpenses. */
  cashOnHand: number;

  remainingStockCost: number;
  remainingExpectedRevenue: number;
  remainingExpectedProfit: number;

  /** Total sales revenue if every purchased unit is sold (actual collected + remaining at target sellPrice). */
  totalRevenueIfAllSold: number;
  /** Total net profit if every unit is sold (totalRevenueIfAllSold - totalPurchaseCost - totalExpenses). */
  totalNetProfitIfAllSold: number;
  /** Total cash in hand once every unit is sold: effectiveCapital + totalNetProfitIfAllSold. */
  totalCashIfAllSold: number;
  expectedRoiPct: number;
}

export function makeLedgerId(prefix = "pl"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function safeInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num));
}

function safeMoney(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num * 100) / 100);
}

export function createInitialUserPersonalLedger(nowIso = new Date().toISOString()): PersonalLedgerState {
  const seedRows: Array<{
    id: string;
    name: string;
    category: string;
    qtyPurchased: number;
    buyPrice: number;
    sellPrice: number;
  }> = [
    { id: "seed_dorian_60", name: "دوريان 60 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 900, sellPrice: 1250 },
    { id: "seed_muscleseed_100", name: "ماصل سيد 100 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 700, sellPrice: 1000 },
    { id: "seed_muscleseed_30", name: "ماصل سيد 30 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 350, sellPrice: 450 },
    { id: "seed_organic_60", name: "أورجانيك نيشن 60 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 600, sellPrice: 700 },
    { id: "seed_organic_30", name: "أورجانيك نيشن 30 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 375, sellPrice: 475 },
    { id: "seed_redrex_60", name: "ريد ريكس 60 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 850, sellPrice: 1000 },
    { id: "seed_redrex_30", name: "ريد ريكس 30 جرعة", category: "مكملات", qtyPurchased: 1, buyPrice: 425, sellPrice: 550 },
    { id: "seed_creapower_60", name: "كريا باور 60 جرعة", category: "كرياتين", qtyPurchased: 1, buyPrice: 725, sellPrice: 900 },
    { id: "seed_creapower_30", name: "كريا باور 30 جرعة", category: "كرياتين", qtyPurchased: 1, buyPrice: 450, sellPrice: 550 },
    { id: "seed_straps_8", name: "شداد 8", category: "إكسسوارات", qtyPurchased: 2, buyPrice: 100, sellPrice: 150 },
    { id: "seed_wrist_wraps", name: "شداد ريست", category: "إكسسوارات", qtyPurchased: 2, buyPrice: 100, sellPrice: 150 },
    { id: "seed_elbow_wraps", name: "شداد كوع", category: "إكسسوارات", qtyPurchased: 2, buyPrice: 130, sellPrice: 200 },
    { id: "seed_shaker", name: "شيكر", category: "إكسسوارات", qtyPurchased: 3, buyPrice: 90, sellPrice: 150 },
    { id: "seed_keepgoing_60", name: "كرياتين كيب جونج 60 جرعة", category: "كرياتين", qtyPurchased: 2, buyPrice: 700, sellPrice: 1200 },
    { id: "seed_creatine_max", name: "كرياتين ماخ", category: "كرياتين", qtyPurchased: 4, buyPrice: 350, sellPrice: 650 },
    { id: "seed_gym_bag", name: "شنطة جيم", category: "إكسسوارات", qtyPurchased: 1, buyPrice: 450, sellPrice: 850 },
    { id: "seed_zinc", name: "زينك", category: "فيتامينات", qtyPurchased: 2, buyPrice: 300, sellPrice: 600 },
  ];

  const items: PersonalLedgerItem[] = seedRows.map((row) => ({
    ...row,
    qtySold: 0,
    actualRevenue: 0,
    updatedAt: nowIso,
  }));

  return {
    version: 1,
    startingCapital: 10000,
    items,
    transactions: [],
    chatHistory: [
      {
        id: "welcome_ledger",
        role: "assistant",
        content:
          "أهلاً بك في دفترك الشخصي المنفصل! تم تحميل رأس المال (10,000 ج.م) وكل الـ 17 صنف (27 قطعة) اللي اشتريتهم.\n\nتقدر تبيع وتزود وتنقص بالأزرار فوق فوراً، أو تكلمني هنا بالمصري (مثلاً: «بعت 1 دوريان 60» أو «بعت شنطة الجيم بـ 800» أو «صرفت 150 شحن» أو «لو بعت الكل هكسب كام؟»).",
        createdAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };
}

export function createEmptyPersonalLedger(startingCapital = 0, nowIso = new Date().toISOString()): PersonalLedgerState {
  return {
    version: 1,
    startingCapital: safeMoney(startingCapital, 0),
    items: [],
    transactions: [],
    chatHistory: [
      {
        id: makeLedgerId("msg"),
        role: "assistant",
        content: "تم تصفير الدفتر الشخصي. تقدر تبدأ بإضافة رأس المال والمنتجات بالأزرار أو عبر الشات.",
        createdAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };
}

export function sanitizePersonalLedgerState(raw: unknown): PersonalLedgerState {
  const nowIso = new Date().toISOString();
  if (!raw || typeof raw !== "object") {
    return createInitialUserPersonalLedger(nowIso);
  }
  const obj = raw as Record<string, unknown>;
  const startingCapital = safeMoney(obj.startingCapital, 0);

  const items: PersonalLedgerItem[] = Array.isArray(obj.items)
    ? obj.items
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"))
        .map((it) => {
          const qtyPurchased = safeInt(it.qtyPurchased, 0);
          const qtySold = Math.min(qtyPurchased, safeInt(it.qtySold, 0));
          const buyPrice = safeMoney(it.buyPrice, 0);
          const sellPrice = safeMoney(it.sellPrice, 0);
          const rawRev = it.actualRevenue;
          const actualRevenue =
            rawRev !== undefined && rawRev !== null
              ? safeMoney(rawRev, qtySold * sellPrice)
              : qtySold * sellPrice;
          return {
            id: typeof it.id === "string" && it.id.trim() ? it.id.trim().slice(0, 80) : makeLedgerId("item"),
            name: String(it.name ?? "").trim().slice(0, 140) || "منتج بدون اسم",
            category: String(it.category ?? "مكملات").trim().slice(0, 60) || "مكملات",
            qtyPurchased,
            buyPrice,
            sellPrice,
            qtySold,
            actualRevenue,
            notes: typeof it.notes === "string" && it.notes.trim() ? it.notes.trim().slice(0, 300) : undefined,
            updatedAt: typeof it.updatedAt === "string" && it.updatedAt ? it.updatedAt : nowIso,
          };
        })
        .slice(0, 500)
    : [];

  const validTypes = new Set<PersonalLedgerTxnType>([
    "sale",
    "purchase",
    "expense",
    "capital_add",
    "capital_withdraw",
    "adjustment",
  ]);

  const transactions: PersonalLedgerTransaction[] = Array.isArray(obj.transactions)
    ? obj.transactions
        .filter((tx): tx is Record<string, unknown> => Boolean(tx && typeof tx === "object"))
        .map((tx) => {
          const type = validTypes.has(tx.type as PersonalLedgerTxnType)
            ? (tx.type as PersonalLedgerTxnType)
            : "adjustment";
          return {
            id: typeof tx.id === "string" && tx.id.trim() ? tx.id.trim().slice(0, 80) : makeLedgerId("tx"),
            type,
            itemId: typeof tx.itemId === "string" && tx.itemId.trim() ? tx.itemId.trim().slice(0, 80) : null,
            title: String(tx.title ?? "").trim().slice(0, 180) || "حركة مالية",
            qty: tx.qty !== undefined ? safeInt(tx.qty, 0) : undefined,
            unitPrice: tx.unitPrice !== undefined ? safeMoney(tx.unitPrice, 0) : undefined,
            amount: safeMoney(tx.amount, 0),
            note: typeof tx.note === "string" && tx.note.trim() ? tx.note.trim().slice(0, 300) : undefined,
            createdAt: typeof tx.createdAt === "string" && tx.createdAt ? tx.createdAt : nowIso,
          };
        })
        .slice(0, 500)
    : [];

  const chatHistory: PersonalLedgerChatMessage[] = Array.isArray(obj.chatHistory)
    ? obj.chatHistory
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
        .map((m) => ({
          id: typeof m.id === "string" && m.id.trim() ? m.id.trim().slice(0, 80) : makeLedgerId("msg"),
          role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
          content: String(m.content ?? "").trim().slice(0, 4000),
          appliedSummary: Array.isArray(m.appliedSummary)
            ? m.appliedSummary.map((s) => String(s).slice(0, 200)).slice(0, 12)
            : undefined,
          createdAt: typeof m.createdAt === "string" && m.createdAt ? m.createdAt : nowIso,
        }))
        .filter((m) => m.content.length > 0)
        .slice(-60)
    : [];

  return {
    version: 1,
    startingCapital,
    items,
    transactions,
    chatHistory,
    updatedAt: typeof obj.updatedAt === "string" && obj.updatedAt ? obj.updatedAt : nowIso,
  };
}

export function computePersonalLedgerSummary(state: PersonalLedgerState): PersonalLedgerSummary {
  let extraCapitalAdded = 0;
  let capitalWithdrawn = 0;
  let totalExpenses = 0;

  for (const tx of state.transactions) {
    if (tx.type === "capital_add") extraCapitalAdded += tx.amount;
    else if (tx.type === "capital_withdraw") capitalWithdrawn += tx.amount;
    else if (tx.type === "expense") totalExpenses += tx.amount;
  }

  const effectiveCapital = state.startingCapital + extraCapitalAdded - capitalWithdrawn;

  let totalPurchasedUnits = 0;
  let totalSoldUnits = 0;
  let totalRemainingUnits = 0;
  let totalPurchaseCost = 0;
  let collectedSalesRevenue = 0;
  let soldItemsCost = 0;
  let remainingStockCost = 0;
  let remainingExpectedRevenue = 0;

  for (const item of state.items) {
    const qtyPurchased = Math.max(0, item.qtyPurchased);
    const qtySold = Math.min(qtyPurchased, Math.max(0, item.qtySold));
    const remaining = Math.max(0, qtyPurchased - qtySold);

    totalPurchasedUnits += qtyPurchased;
    totalSoldUnits += qtySold;
    totalRemainingUnits += remaining;

    totalPurchaseCost += qtyPurchased * item.buyPrice;
    collectedSalesRevenue += item.actualRevenue;
    soldItemsCost += qtySold * item.buyPrice;
    remainingStockCost += remaining * item.buyPrice;
    remainingExpectedRevenue += remaining * item.sellPrice;
  }

  const capitalRemainingAfterPurchases = effectiveCapital - totalPurchaseCost;
  const realizedNetProfit = collectedSalesRevenue - soldItemsCost - totalExpenses;
  const cashOnHand = effectiveCapital - totalPurchaseCost + collectedSalesRevenue - totalExpenses;
  const remainingExpectedProfit = remainingExpectedRevenue - remainingStockCost;

  const totalRevenueIfAllSold = collectedSalesRevenue + remainingExpectedRevenue;
  const totalNetProfitIfAllSold = totalRevenueIfAllSold - totalPurchaseCost - totalExpenses;
  const totalCashIfAllSold = effectiveCapital + totalNetProfitIfAllSold;

  const expectedRoiPct =
    totalPurchaseCost > 0 ? Math.round((totalNetProfitIfAllSold / totalPurchaseCost) * 1000) / 10 : 0;
  const sellThroughPct =
    totalPurchasedUnits > 0 ? Math.round((totalSoldUnits / totalPurchasedUnits) * 1000) / 10 : 0;

  return {
    startingCapital: state.startingCapital,
    extraCapitalAdded,
    capitalWithdrawn,
    effectiveCapital,
    itemCount: state.items.length,
    totalPurchasedUnits,
    totalSoldUnits,
    totalRemainingUnits,
    sellThroughPct,
    totalPurchaseCost,
    capitalRemainingAfterPurchases,
    totalExpenses,
    collectedSalesRevenue,
    soldItemsCost,
    realizedNetProfit,
    cashOnHand,
    remainingStockCost,
    remainingExpectedRevenue,
    remainingExpectedProfit,
    totalRevenueIfAllSold,
    totalNetProfitIfAllSold,
    totalCashIfAllSold,
    expectedRoiPct,
  };
}

/** Normalize Arabic/English text for forgiving fuzzy matching in chat & search. */
export function normalizeLedgerText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findLedgerItemFuzzy(
  items: PersonalLedgerItem[],
  query: string
): PersonalLedgerItem | null {
  const byId = items.find((it) => it.id === query);
  if (byId) return byId;

  const q = normalizeLedgerText(query);
  if (!q) return null;

  // 1. Exact normalized match
  const exact = items.find((it) => normalizeLedgerText(it.name) === q);
  if (exact) return exact;

  // 2. Direct substring match
  const contains = items.find((it) => {
    const n = normalizeLedgerText(it.name);
    return n.includes(q) || q.includes(n);
  });
  if (contains) return contains;

  // 3. Token overlap scoring (especially sensitive to numbers like 30 vs 60 vs 100)
  const qTokens = q.split(" ").filter((t) => t.length > 0);
  const qNumbers = qTokens.filter((t) => /^\d+$/.test(t));

  let best: { item: PersonalLedgerItem; score: number } | null = null;
  for (const item of items) {
    const n = normalizeLedgerText(item.name);
    const nTokens = n.split(" ");
    const nNumbers = nTokens.filter((t) => /^\d+$/.test(t));

    // Penalize explicit number mismatch (e.g. "30" vs "60")
    if (qNumbers.length > 0 && nNumbers.length > 0) {
      const numMatch = qNumbers.some((num) => nNumbers.includes(num));
      if (!numMatch) continue;
    }

    let score = 0;
    for (const qt of qTokens) {
      if (nTokens.includes(qt)) {
        score += /^\d+$/.test(qt) ? 3 : 2;
      } else if (qt.length >= 3 && n.includes(qt)) {
        score += 1.5;
      }
    }
    if (score >= 2 && (!best || score > best.score)) {
      best = { item, score };
    }
  }

  return best?.item ?? null;
}

export function applySellItem(
  state: PersonalLedgerState,
  itemId: string,
  qty = 1,
  customUnitPrice?: number,
  note?: string
): { state: PersonalLedgerState; soldQty: number; revenueAdded: number; item: PersonalLedgerItem | null } {
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx < 0) return { state, soldQty: 0, revenueAdded: 0, item: null };

  const target = state.items[idx];
  const remaining = Math.max(0, target.qtyPurchased - target.qtySold);
  const sellQty = Math.min(remaining, Math.max(1, Math.round(qty)));
  if (sellQty <= 0) {
    return { state, soldQty: 0, revenueAdded: 0, item: target };
  }

  const unitPrice =
    customUnitPrice !== undefined && Number.isFinite(customUnitPrice) && customUnitPrice >= 0
      ? Math.round(customUnitPrice * 100) / 100
      : target.sellPrice;
  const revenueAdded = Math.round(sellQty * unitPrice * 100) / 100;
  const nowIso = new Date().toISOString();

  const updatedItem: PersonalLedgerItem = {
    ...target,
    qtySold: target.qtySold + sellQty,
    actualRevenue: Math.round((target.actualRevenue + revenueAdded) * 100) / 100,
    updatedAt: nowIso,
  };

  const nextItems = state.items.slice();
  nextItems[idx] = updatedItem;

  const tx: PersonalLedgerTransaction = {
    id: makeLedgerId("sale"),
    type: "sale",
    itemId: target.id,
    title: `بيع ${sellQty} × ${target.name}`,
    qty: sellQty,
    unitPrice,
    amount: revenueAdded,
    note: note || (unitPrice !== target.sellPrice ? `سعر مخصص (بدلاً من ${target.sellPrice})` : undefined),
    createdAt: nowIso,
  };

  return {
    state: {
      ...state,
      items: nextItems,
      transactions: [tx, ...state.transactions].slice(0, 500),
      updatedAt: nowIso,
    },
    soldQty: sellQty,
    revenueAdded,
    item: updatedItem,
  };
}

export function applyUnsellItem(
  state: PersonalLedgerState,
  itemId: string,
  qty = 1
): { state: PersonalLedgerState; undoneQty: number; item: PersonalLedgerItem | null } {
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx < 0) return { state, undoneQty: 0, item: null };

  const target = state.items[idx];
  const undoQty = Math.min(target.qtySold, Math.max(1, Math.round(qty)));
  if (undoQty <= 0) {
    return { state, undoneQty: 0, item: target };
  }

  // Prefer the last recorded unitPrice for this item if available, else average revenue per sold unit
  const lastSaleTx = state.transactions.find((tx) => tx.type === "sale" && tx.itemId === itemId);
  const avgSoldPrice = target.qtySold > 0 ? target.actualRevenue / target.qtySold : target.sellPrice;
  const unitPriceToDeduct = lastSaleTx?.unitPrice ?? avgSoldPrice;
  const revenueToDeduct = Math.min(target.actualRevenue, Math.round(undoQty * unitPriceToDeduct * 100) / 100);
  const nowIso = new Date().toISOString();

  const updatedItem: PersonalLedgerItem = {
    ...target,
    qtySold: target.qtySold - undoQty,
    actualRevenue:
      target.qtySold - undoQty === 0
        ? 0
        : Math.max(0, Math.round((target.actualRevenue - revenueToDeduct) * 100) / 100),
    updatedAt: nowIso,
  };

  const nextItems = state.items.slice();
  nextItems[idx] = updatedItem;

  const tx: PersonalLedgerTransaction = {
    id: makeLedgerId("adj"),
    type: "adjustment",
    itemId: target.id,
    title: `تراجع بيع ${undoQty} × ${target.name}`,
    qty: undoQty,
    unitPrice: unitPriceToDeduct,
    amount: revenueToDeduct,
    createdAt: nowIso,
  };

  return {
    state: {
      ...state,
      items: nextItems,
      transactions: [tx, ...state.transactions].slice(0, 500),
      updatedAt: nowIso,
    },
    undoneQty: undoQty,
    item: updatedItem,
  };
}

export function applyAdjustPurchasedQty(
  state: PersonalLedgerState,
  itemId: string,
  delta: number
): PersonalLedgerState {
  const idx = state.items.findIndex((it) => it.id === itemId);
  if (idx < 0 || !Number.isFinite(delta) || delta === 0) return state;

  const target = state.items[idx];
  const nextQtyPurchased = Math.max(target.qtySold, target.qtyPurchased + Math.round(delta));
  if (nextQtyPurchased === target.qtyPurchased) return state;

  const diff = nextQtyPurchased - target.qtyPurchased;
  const nowIso = new Date().toISOString();
  const nextItems = state.items.slice();
  nextItems[idx] = {
    ...target,
    qtyPurchased: nextQtyPurchased,
    updatedAt: nowIso,
  };

  const tx: PersonalLedgerTransaction = {
    id: makeLedgerId("purch"),
    type: diff > 0 ? "purchase" : "adjustment",
    itemId: target.id,
    title: diff > 0 ? `زيادة شراء +${diff} × ${target.name}` : `تقليل شراء ${diff} × ${target.name}`,
    qty: Math.abs(diff),
    unitPrice: target.buyPrice,
    amount: Math.abs(diff) * target.buyPrice,
    createdAt: nowIso,
  };

  return {
    ...state,
    items: nextItems,
    transactions: [tx, ...state.transactions].slice(0, 500),
    updatedAt: nowIso,
  };
}
