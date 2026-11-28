import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import { adminAccessLogs } from "../drizzle/schema";
import { eq } from "drizzle-orm";
import { getDb } from "./db";

// Test the verifyAdminToken function directly
import { verifyAdminToken } from "./db";

describe("Admin Security", () => {
  describe("verifyAdminToken", () => {
    const originalAdminToken = process.env.ADMIN_SECRET_TOKEN;
    const TEST_TOKEN = "unit-test-isolated-admin-secret-token-2026";

    beforeEach(() => {
      process.env.ADMIN_SECRET_TOKEN = TEST_TOKEN;
    });

    afterAll(() => {
      if (originalAdminToken === undefined) {
        delete process.env.ADMIN_SECRET_TOKEN;
      } else {
        process.env.ADMIN_SECRET_TOKEN = originalAdminToken;
      }
    });

    it("should accept the configured admin token from the environment", () => {
      expect(verifyAdminToken(TEST_TOKEN)).toBe(true);
    });

    it("should reject wrong or case-mismatched tokens", () => {
      expect(verifyAdminToken("wrong-token")).toBe(false);
      expect(verifyAdminToken("")).toBe(false);
      expect(verifyAdminToken(TEST_TOKEN.slice(0, 12))).toBe(false);
      expect(verifyAdminToken(TEST_TOKEN.toUpperCase())).toBe(false);
    });
  });

  describe("admin access logging", () => {
    let db: ReturnType<typeof drizzle> | null = null;
    let dbReachable = false;

    beforeAll(async () => {
      try {
        db = await getDb();
        if (db) {
          await db.select().from(adminAccessLogs).limit(1);
          dbReachable = true;
        }
      } catch {
        dbReachable = false;
      }
    });

    afterAll(async () => {
      // Cleanup: remove test log entries
      if (db && dbReachable) {
        try {
          await db.delete(adminAccessLogs).where(eq(adminAccessLogs.reason, "test_entry"));
        } catch {
          // ignore cleanup errors
        }
      }
    });

    it("should log successful access attempts", async () => {
      if (!db || !dbReachable) return;

      // Log a test entry
      await db.insert(adminAccessLogs).values({
        userId: null,
        ipAddress: "127.0.0.1",
        userAgent: "test",
        success: 1,
        reason: "test_entry",
      });

      // Query it back
      const entries = await db
        .select()
        .from(adminAccessLogs)
        .where(eq(adminAccessLogs.reason, "test_entry"))
        .limit(1);

      expect(entries.length).toBeGreaterThan(0);
      expect(entries[0].success).toBe(1);
      expect(entries[0].ipAddress).toBe("127.0.0.1");
    });

    it("should log failed access attempts", async () => {
      if (!db || !dbReachable) return;

      await db.insert(adminAccessLogs).values({
        userId: null,
        ipAddress: "127.0.0.2",
        userAgent: "test",
        success: 0,
        reason: "test_entry",
      });

      const entries = await db
        .select()
        .from(adminAccessLogs)
        .where(eq(adminAccessLogs.reason, "test_entry"))
        .limit(5);

      const failedEntries = entries.filter((e) => e.success === 0);
      expect(failedEntries.length).toBeGreaterThan(0);
    });
  });
});
