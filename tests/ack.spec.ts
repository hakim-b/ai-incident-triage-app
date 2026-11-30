import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { db } from "~/db";
import { incidents } from "~/db/schema";
import { createAckToken } from "~/lib/dispatch/token";

import { TEST_USER_1 } from "./test-utils";

test.describe("Recipient acknowledgement", () => {
  test("a route acknowledges from the link without an account", async ({
    browser,
  }) => {
    const marker = `ACK E2E ${Date.now()}`;
    const live = createAckToken();
    const other = createAckToken();
    const expired = createAckToken();
    const ids: number[] = [];

    try {
      const [liveRow] = await db
        .insert(incidents)
        .values({
          userId: TEST_USER_1.id,
          source: "whatsapp",
          rawMessage: `${marker} live`,
          sponsorName: "Red Bull",
          sponsorLink: "named",
          contractTier: 1,
          tier: 1,
          priority: "critical",
          summary: `${marker} title logo is missing from the broadcast.`,
          issue: "Missing title logo",
          action: "Restore the logo on the live program.",
          routeTo: "Master Control Switcher",
          deadline: "Before the current round ends",
          ackTokenHash: live.hash,
          ackTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        })
        .returning({ id: incidents.id });
      const [otherRow] = await db
        .insert(incidents)
        .values({
          userId: TEST_USER_1.id,
          source: "email",
          rawMessage: `${marker} other`,
          sponsorName: "Logitech G",
          sponsorLink: "named",
          contractTier: 2,
          tier: 2,
          priority: "urgent",
          summary: `${marker} ribbons are missing.`,
          issue: "Missing ribbons",
          action: "Restore the lower third.",
          routeTo: "Motion Graphics Lead",
          deadline: "Before the next break",
          ackTokenHash: other.hash,
          ackTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        })
        .returning({ id: incidents.id });
      const [expiredRow] = await db
        .insert(incidents)
        .values({
          userId: TEST_USER_1.id,
          source: "phone",
          rawMessage: `${marker} expired`,
          sponsorName: "Red Bull",
          sponsorLink: "named",
          tier: 1,
          priority: "critical",
          summary: `${marker} expired page.`,
          issue: "Missing title logo",
          action: "Restore the logo.",
          routeTo: "Master Control Switcher",
          deadline: "Before the current round ends",
          ackTokenHash: expired.hash,
          ackTokenExpiresAt: new Date(Date.now() - 60 * 1000),
        })
        .returning({ id: incidents.id });
      if (!liveRow || !otherRow || !expiredRow) {
        throw new Error("The acknowledgement fixtures were not saved.");
      }
      ids.push(liveRow.id, otherRow.id, expiredRow.id);

      const context = await browser.newContext();
      const page = await context.newPage();

      await page.goto(`/ack/${"a".repeat(43)}`);
      await expect(page).not.toHaveURL(/auth\/login/);
      await expect(
        page.getByRole("heading", { name: "This link is not valid." }),
      ).toBeVisible();

      await page.goto(`/ack/${expired.token}`);
      await expect(
        page.getByRole("heading", { name: /expired/i }),
      ).toBeVisible();

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/ack/${live.token}`);
      await expect(
        page.getByRole("heading", { name: "Red Bull" }),
      ).toBeVisible();
      await expect(page.getByText("Missing title logo")).toBeVisible();
      await expect(
        page.getByText("Before the current round ends"),
      ).toBeVisible();
      const card = await page.locator("article").boundingBox();
      expect(card).not.toBeNull();
      expect((card?.x ?? 0) + (card?.width ?? 0)).toBeLessThanOrEqual(390);
      await page.getByRole("button", { name: "I have this" }).click();
      await expect(page.getByText("You have this.")).toBeVisible({
        timeout: 10000,
      });
      await context.close();

      const [acked] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, liveRow.id));
      expect(acked?.status).toBe("acknowledged");
      expect(acked?.ackSource).toBe("recipient");

      const [untouched] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, otherRow.id));
      expect(untouched?.status).toBe("open");
      expect(untouched?.ackSource).toBeNull();
    } finally {
      for (const id of ids) {
        await db.delete(incidents).where(eq(incidents.id, id));
      }
    }
  });
});
