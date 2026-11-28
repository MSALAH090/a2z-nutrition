import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeProductPhoto,
  redesignProductPhoto,
  resetImageQuotaCache,
} from "./_core/aiProductStudio";
import { parseHomeLayoutConfig } from "./db";

describe("AI Product Studio & Bootstrap Helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetImageQuotaCache();
  });

  it("extracts product metadata + tight box2d using low thinking_level and skips box_2d for already-transparent images", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          output_text: JSON.stringify({
            name: "Gold Standard 100% Whey 2.27kg",
            brand: "Optimum Nutrition",
            category: "بروتين",
            slug: "gold-standard-100-whey-2-27kg",
            description: "واي بروتين عالي النقاء سريع الامتصاص لدعم البناء العضلي والاستشفاء بعد التمرين.",
            colorway: "24 جم بروتين • 2.27 كجم شوكولاتة",
            nutritionFacts: "البروتين: 24 جم • السعرات: 120 سعرة • الحصص: 73 حصة",
            ingredients: "مزيج بروتين مصل اللبن المعزول والمركز.",
            suggestedPriceEgp: 3250,
            box_2d: [65, 190, 930, 810],
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await analyzeProductPhoto({
      apiKey: "AIzaSyTestKey1234567890",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const reqBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(reqBody.model).toBe("gemini-4-hydrogen");
    expect(reqBody.generation_config).toEqual({ thinking_level: "low" });
    expect(reqBody.response_format.schema.required).toContain("box_2d");

    expect(res.name).toBe("Gold Standard 100% Whey 2.27kg");
    expect(res.category).toBe("بروتين");
    expect(res.box2d).toEqual([65, 190, 930, 810]);

    // When alreadyTransparent is true, Gemini skips box_2d so it runs faster and never re-cuts
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          output_text: JSON.stringify({
            name: "Creatine Monohydrate 300g",
            brand: "SOLE Nutrition",
            category: "كرياتين",
            slug: "creatine-monohydrate-300g",
            description: "كرياتين مونوهيدرات نقي 100% لرفع القوة العضلية والأداء أثناء التمرين.",
            colorway: "5 جم كرياتين • 60 حصة بدون نكهة",
            nutritionFacts: "كرياتين مونوهيدرات: 5 جم • الحصص: 60 حصة",
            ingredients: "كرياتين مونوهيدرات ميكرونايزد نقي 100%.",
            suggestedPriceEgp: 1150,
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const transparentRes = await analyzeProductPhoto({
      apiKey: "AIzaSyTestKey1234567890",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
      alreadyTransparent: true,
    });

    const transparentReqBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(transparentReqBody.response_format.schema.required).not.toContain("box_2d");
    expect(transparentRes.box2d).toBeUndefined();
    expect(transparentRes.category).toBe("كرياتين");
  });

  it("automatically falls back to classic generateContent with gemini-3.5-flash-lite when Interactions models return 404", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        name: "DY Nutrition Creatine 300g",
                        brand: "DY Nutrition",
                        category: "كرياتين",
                        slug: "dy-nutrition-creatine-300g",
                        description: "كرياتين مونوهيدرات نقي 100% لرفع القوة العضلية والأداء الرياضي.",
                        colorway: "5 جم كرياتين • 60 حصة",
                        nutritionFacts: "كرياتين مونوهيدرات: 5 جم • الحصص: 60 حصة",
                        ingredients: "كرياتين مونوهيدرات ميكرونايزد نقي 100%.",
                        suggestedPriceEgp: 1050,
                        box_2d: [80, 200, 920, 800],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const res = await analyzeProductPhoto({
      apiKey: "AIzaSyFallbackKey12345",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(5);
    expect(String(fetchSpy.mock.calls[4][0])).toContain("/models/gemini-3.5-flash-lite:generateContent");
    expect(res.name).toBe("DY Nutrition Creatine 300g");
    expect(res.category).toBe("كرياتين");
  });

  it("short-circuits immediately on Free Tier 429 limit:0 without retrying slow image models", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message: "Quota exceeded for metric: limit: 0",
          },
        }),
        { status: 429 }
      )
    );

    await expect(
      redesignProductPhoto({
        apiKey: "AIzaSyFreeTierKey999",
        base64Image: "ZmFrZQ==",
        mimeType: "image/jpeg",
        style: "obsidian_gold",
      })
    ).rejects.toThrow();

    // Stops immediately after first Gemini 429 (plus at most 1 Forge fallback check if configured), instead of 7 retries!
    const callsAfterFirst = fetchSpy.mock.calls.length;
    expect(callsAfterFirst).toBeLessThanOrEqual(2);

    // Subsequent call with same Free Tier key skips exhausted cloud image endpoints in 0ms (0 extra network calls!)
    await expect(
      redesignProductPhoto({
        apiKey: "AIzaSyFreeTierKey999",
        base64Image: "ZmFrZQ==",
        mimeType: "image/jpeg",
        style: "clean_cutout",
      })
    ).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(callsAfterFirst);
  });

  it("parses HomeLayoutConfig safely with fallback defaults", () => {
    const parsed = parseHomeLayoutConfig(JSON.stringify({ heroProductId: 7, showBundle: false }));
    expect(parsed.heroProductId).toBe(7);
    expect(parsed.showBundle).toBe(false);
    expect(parsed.showBestSellers).toBe(true);
    expect(parsed.hiddenFromHomeIds).toEqual([]);
  });

  it("sets thinkingLevel: minimal, filters thought parts, and memoizes unavailable Interactions keys", async () => {
    const validProductJson = JSON.stringify({
      name: "Nitro-Tech Whey Gold 2.27kg",
      brand: "MuscleTech",
      category: "بروتين",
      slug: "nitro-tech-whey-gold-2-27kg",
      description: "ببتيدات واي بروتين سريعة الامتصاص لدعم بناء الكتلة العضلية الصافية والاستشفاء السريع.",
      colorway: "24 جم بروتين • 2.27 كجم شوكولاتة",
      nutritionFacts: "البروتين: 24 جم • السعرات: 120 سعرة • الحصص: 70 حصة",
      ingredients: "ببتيدات مصل اللبن المعزول والمركز.",
      suggestedPriceEgp: 3400,
      box_2d: [70, 180, 920, 820],
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: "internal thinking draft {not json}", thought: true },
                    { text: `\`\`\`json\n${validProductJson}\n\`\`\`` },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: validProductJson }] } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const first = await analyzeProductPhoto({
      apiKey: "AIzaSyMemoKey1234567",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(5);
    const classicReq = JSON.parse(String(fetchSpy.mock.calls[4][1]?.body));
    expect(classicReq.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    expect(classicReq.generationConfig.temperature).toBeUndefined();
    expect(first.name).toBe("Nitro-Tech Whey Gold 2.27kg");
    expect(first.brand).toBe("MuscleTech");

    // Second call with same key jumps straight to generateContent in 1 call (0 wasted Interactions timeouts)
    const second = await analyzeProductPhoto({
      apiKey: "AIzaSyMemoKey1234567",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(6);
    expect(String(fetchSpy.mock.calls[5][0])).toContain("/models/gemini-3.5-flash-lite:generateContent");
    expect(second.name).toBe("Nitro-Tech Whey Gold 2.27kg");
  });

  it("supports pure_black studio style in cloud prompt builder", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          output_image: { data: "AQID", mime_type: "image/jpeg" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await redesignProductPhoto({
      apiKey: "AIzaSyPureBlackTest123",
      base64Image: "ZmFrZQ==",
      mimeType: "image/jpeg",
      style: "pure_black",
    });

    expect(res.data).toBe("AQID");
    const reqBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(reqBody.input[0].text).toContain("#000000");
  });
});
