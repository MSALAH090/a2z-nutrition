import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatPackWithFlavor,
  getPackUnitPrice,
  getPackUnits,
} from "@shared/packPricing";
import { normalizePhoneKey } from "./db";
import { sendTelegramMessage } from "./_core/telegram";

describe("Phase 3 Flavor-Safe Packs, CRM Phone Keys & Telegram Alerts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps pack pricing and unit multipliers accurate when a flavor suffix is attached", () => {
    const twoPackChoc = formatPackWithFlavor("عبوتين", "شوكولاتة");
    const threePackVanilla = formatPackWithFlavor("باك 3 عبوات", "فانيليا");

    expect(twoPackChoc).toBe("عبوتين • شوكولاتة");
    expect(getPackUnits(twoPackChoc)).toBe(2);
    expect(getPackUnitPrice(twoPackChoc, 1000)).toBe(1900);

    expect(threePackVanilla).toBe("باك 3 عبوات • فانيليا");
    expect(getPackUnits(threePackVanilla)).toBe(3);
    expect(getPackUnitPrice(threePackVanilla, 1000)).toBe(2700);
  });

  it("normalizes Egyptian phone numbers consistently for CRM blocklist & customer aggregation", () => {
    expect(normalizePhoneKey("+20 100 123 4567")).toBe("01001234567");
    expect(normalizePhoneKey("201001234567")).toBe("01001234567");
    expect(normalizePhoneKey("0100-123-4567")).toBe("01001234567");
  });

  it("sends properly formatted HTML alerts via Telegram Bot API", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );

    const res = await sendTelegramMessage("123:TESTTOKEN", "999888", "<b>طلب جديد #42</b>");
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/bot123%3ATESTTOKEN/sendMessage");
    const body = JSON.parse(String(init?.body));
    expect(body.chat_id).toBe("999888");
    expect(body.parse_mode).toBe("HTML");
  });
});
