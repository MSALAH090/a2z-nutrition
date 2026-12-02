import { describe, expect, it } from "vitest";
import {
  extractServingsCount,
  extractServingsLabel,
  findServingVariants,
  type ServingComparableProduct,
} from "../shared/servingVariants";

const CATALOG: ServingComparableProduct[] = [
  {
    id: 990001,
    brand: "Crea Power",
    category: "كرياتين",
    name: "100% Creatine Monohydrate Crea Power 130g",
    slug: "crea-power-130g",
    price: 550,
    nutritionFacts: "الكرياتين: 5 جم • الوزن الصافي: 130 جم • عدد الحصص: 26 حصة",
    stock: 10,
  },
  {
    id: 1230001,
    brand: "Crea power",
    category: "كرياتين",
    name: "Crea Power 100% Creatine Monohydrate 300g",
    slug: "crea-power-300g",
    price: 850,
    nutritionFacts: "كرياتين مونوهيدرات: 5 جم • عدد الحصص: 60 حصة",
    stock: 8,
  },
  {
    id: 510008,
    brand: "Crea Power",
    category: "كرياتين",
    name: "Crea Power 100% Creatine Monohydrate 400g",
    slug: "crea-power-400g",
    price: 1135,
    nutritionFacts: "الكرياتين: 5 جم • الوزن الصافي: 400 جم • عدد الحصص: 80 حصة",
    stock: 5,
  },
  {
    id: 1170001,
    brand: "Big Ramy Labs",
    category: "كرياتين",
    name: "Big Ramy Labs Red Rex Creatine 5000mg 150g",
    slug: "red-rex-150g",
    price: 600,
    nutritionFacts: "كرياتين مونوهيدرات: 5000 مجم • عدد الحصص: 30 حصة",
    stock: 10,
  },
  {
    id: 1200001,
    brand: "Big Ramy Labs",
    category: "كرياتين",
    name: "Big Ramy Labs Red Rex Creatine 5000mg 300g",
    slug: "red-rex-300g",
    price: 1000,
    nutritionFacts: "كرياتين مونوهيدرات: 5000 مجم • عدد الحصص: 60 حصة",
    stock: 4,
  },
  {
    id: 1260001,
    brand: "Big Ramy Labs",
    category: "بروتين",
    name: "Big Ramy Labs Red Rex All-In Protein 907g",
    slug: "red-rex-protein",
    price: 1350,
    nutritionFacts: "البروتين: 24 جم • عدد الحصص: 30 حصة",
    stock: 6,
  },
  {
    id: 1050001,
    brand: "Muscleseeds",
    category: "كرياتين",
    name: "Muscleseeds Creatine Monohydrate 150g",
    slug: "ms-150g",
    price: 500,
    nutritionFacts: "الحصص: 30 حصة",
    stock: 10,
  },
  {
    id: 840002,
    brand: "Muscle Seeds",
    category: "كرياتين",
    name: "Creatine Monohydrate Unflavored 300g",
    slug: "ms-300g",
    price: 950,
    nutritionFacts: "عدد الحصص: 60 حصة",
    stock: 10,
  },
  {
    id: 1080001,
    brand: "Muscle Seeds",
    category: "كرياتين",
    name: "Creatine Monohydrate 500g",
    slug: "ms-500g",
    price: 950,
    nutritionFacts: "عدد الحصص: 100 حصة",
    stock: 10,
  },
  {
    id: 1140001,
    brand: "Pure Ganic",
    category: "كرياتين",
    name: "Pure Ganic Creatine Monohydrate 150g",
    slug: "pg-150g",
    price: 500,
    nutritionFacts: "عدد الحصص: 30 حصة",
    stock: 10,
  },
  {
    id: 510009,
    brand: "Pureganic",
    category: "كرياتين",
    name: "Pureganic Creatine Monohydrate 500g",
    slug: "pg-500g",
    price: 980,
    nutritionFacts: "عدد الحصص: 100 حصة",
    stock: 10,
  },
  {
    id: 510002,
    brand: "Optimum Nutrition",
    category: "كرياتين",
    name: "Micronized Creatine Powder 300g",
    slug: "on-300g",
    price: 980,
    nutritionFacts: "عدد الحصص: 60 حصة",
    stock: 10,
  },
  {
    id: 930001,
    brand: "Optimum Nutrition",
    category: "كرياتين",
    name: "Micronised Creatine Powder 317g",
    slug: "on-317g",
    price: 950,
    nutritionFacts: "عدد الحصص: 93 حصة",
    stock: 10,
  },
  {
    id: 510003,
    brand: "Optimum Nutrition",
    category: "بروتين",
    name: "Gold Standard 100% Whey 2.26kg",
    slug: "on-whey",
    price: 3800,
    nutritionFacts: "عدد الحصص: 73 حصة",
    stock: 5,
  },
  {
    id: 510006,
    brand: "Optimum Nutrition",
    category: "بروتين",
    name: "Gold Standard 100% Isolate 744g",
    slug: "on-isolate",
    price: 2900,
    nutritionFacts: "عدد الحصص: 24 حصة",
    stock: 5,
  },
  {
    id: 120001,
    brand: "SOLE Gear",
    category: "إكسسوارات الجيم",
    name: "شيكر ستانلس ستيل حراري 770 مل",
    slug: "shaker",
    price: 610,
    nutritionFacts: "السعة: 770 مل",
    stock: 10,
  },
];

describe("servingVariants — Automatic Multi-Servings Detection & Matching", () => {
  it("extracts servings cleanly and ignores gym accessories", () => {
    expect(extractServingsCount(CATALOG[0])).toBe(26);
    expect(extractServingsLabel(CATALOG[1])).toBe("60 سيرف");
    expect(extractServingsCount(CATALOG[CATALOG.length - 1])).toBeNull();
  });

  it("matches Crea Power 26 / 60 / 80 servings regardless of brand casing or word order", () => {
    const variants = findServingVariants(CATALOG[1], CATALOG);
    expect(variants.map((v) => v.servingsCount)).toEqual([26, 60, 80]);
  });

  it("matches Red Rex Creatine 30 / 60 without mixing in Red Rex Protein", () => {
    const redRex300 = CATALOG.find((p) => p.id === 1200001)!;
    const variants = findServingVariants(redRex300, CATALOG);
    expect(variants.map((v) => v.servingsCount)).toEqual([30, 60]);
    expect(variants.every((v) => v.product.category === "كرياتين")).toBe(true);
  });

  it("matches Muscle Seeds 30 / 60 / 100 and Pureganic 30 / 100 across spacing differences", () => {
    const ms = findServingVariants(CATALOG.find((p) => p.id === 1050001)!, CATALOG);
    expect(ms.map((v) => v.servingsCount)).toEqual([30, 60, 100]);

    const pg = findServingVariants(CATALOG.find((p) => p.id === 1140001)!, CATALOG);
    expect(pg.map((v) => v.servingsCount)).toEqual([30, 100]);
  });

  it("matches ON Micronized / Micronised Creatine 60 / 93 while keeping Whey and Isolate separate", () => {
    const onCreatine = findServingVariants(CATALOG.find((p) => p.id === 510002)!, CATALOG);
    expect(onCreatine.map((v) => v.servingsCount)).toEqual([60, 93]);

    const onWhey = findServingVariants(CATALOG.find((p) => p.id === 510003)!, CATALOG);
    expect(onWhey).toEqual([]);
  });
});
