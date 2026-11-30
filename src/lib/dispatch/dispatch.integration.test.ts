import { config } from "dotenv";
import { afterAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";

config({ path: ".env" });
config({ path: ".env.local", override: true });

const userId = "4b7f5176-1c5a-4c1e-b951-e52a1735186b";
const marker = `DISPATCH IT ${Date.now()}`;

describe("dispatchIncident", () => {
  const createdIds: number[] = [];
  let restore: {
    role: string;
    channel: "email" | "webhook";
    address: string;
  } | null = null;

  afterAll(async () => {
    const { db } = await import("~/db");
    const { incidents, routes } = await import("~/db/schema");
    if (restore) {
      await db
        .update(routes)
        .set(restore)
        .where(and(eq(routes.userId, userId), eq(routes.tier, 1)));
    }
    for (const id of createdIds) {
      await db.delete(incidents).where(eq(incidents.id, id));
    }
  });

  test("skips tier 3, records a missing address, retries, then acknowledges the sent page", async () => {
    const { db } = await import("~/db");
    const { dispatches, incidents, routes } = await import("~/db/schema");
    const {
      insertIncident,
      listRoutes,
      acknowledgeRecipient,
      updateIncidentStatus,
    } = await import("~/lib/desk");
    const { dispatchIncident } = await import("./dispatch");
    const { NO_ROUTE_ADDRESS } = await import("./present");

    const [previous] = await db
      .select()
      .from(routes)
      .where(and(eq(routes.userId, userId), eq(routes.tier, 1)))
      .limit(1);
    if (!previous) {
      await listRoutes(userId);
    }
    const [stored] = await db
      .select()
      .from(routes)
      .where(and(eq(routes.userId, userId), eq(routes.tier, 1)))
      .limit(1);
    if (!stored) throw new Error("Tier 1 route was not seeded.");
    restore = {
      role: stored.role,
      channel: stored.channel,
      address: stored.address,
    };

    await db
      .update(routes)
      .set({ address: "", channel: "webhook" })
      .where(eq(routes.id, stored.id));

    const routineId = await insertIncident(userId, {
      source: "whatsapp",
      rawMessage: `${marker} routine`,
      sponsorId: null,
      sponsorName: "Secretlab",
      sponsorLink: "named",
      contractTier: 3,
      tier: 3,
      priority: "routine",
      summary: "Booth banner request.",
      issue: "Booth banner",
      action: "Queue it after the match.",
      routeTo: "Post-Match Queue",
      deadline: "After the match",
    });
    createdIds.push(routineId);

    const routine = await dispatchIncident({
      userId,
      incidentId: routineId,
      tier: 3,
      role: "Post-Match Queue",
      sponsorName: "Secretlab",
      summary: "Booth banner request.",
      issue: "Booth banner",
      action: "Queue it after the match.",
      deadline: "After the match",
      origin: "http://localhost:3000",
    });
    expect(routine.status).toBe("skipped");
    const routineRows = await db
      .select()
      .from(dispatches)
      .where(eq(dispatches.incidentId, routineId));
    expect(routineRows).toHaveLength(0);

    const criticalId = await insertIncident(userId, {
      source: "whatsapp",
      rawMessage: `${marker} critical`,
      sponsorId: null,
      sponsorName: "Red Bull",
      sponsorLink: "named",
      contractTier: 1,
      tier: 1,
      priority: "critical",
      summary: "The title logo is missing.",
      issue: "Missing title logo",
      action: "Restore the logo.",
      routeTo: "Master Control Switcher",
      deadline: "Before the current round ends",
    });
    createdIds.push(criticalId);

    const otherId = await insertIncident(userId, {
      source: "email",
      rawMessage: `${marker} other`,
      sponsorId: null,
      sponsorName: "Logitech G",
      sponsorLink: "named",
      contractTier: 2,
      tier: 2,
      priority: "urgent",
      summary: "Ribbons dropped.",
      issue: "Missing ribbons",
      action: "Restore the lower third.",
      routeTo: "Motion Graphics Lead",
      deadline: "Before the next break",
    });
    createdIds.push(otherId);

    const request = {
      userId,
      incidentId: criticalId,
      tier: 1 as const,
      role: "Master Control Switcher",
      sponsorName: "Red Bull",
      summary: "The title logo is missing.",
      issue: "Missing title logo",
      action: "Restore the logo.",
      deadline: "Before the current round ends",
      origin: "http://localhost:3000",
    };

    const missing = await dispatchIncident(request);
    expect(missing.status).toBe("failed");
    expect(missing.sentence).toBe("Not sent — no address for this route.");
    expect(missing.attempt).toBe(1);

    await db
      .update(routes)
      .set({
        channel: "webhook",
        address: "https://example.com/hooks/desk-test",
      })
      .where(eq(routes.id, stored.id));

    const failedPost = (async () => {
      throw new Error("socket down");
    }) as typeof fetch;
    const failed = await dispatchIncident(request, failedPost);
    expect(failed.status).toBe("failed");
    expect(failed.attempt).toBe(2);
    expect(failed.sentence).toContain("socket down");

    let posted = "";
    const post = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      posted = String(init?.body ?? "");
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const sent = await dispatchIncident(request, post);
    expect(sent.status).toBe("sent");
    expect(sent.attempt).toBe(3);
    expect(sent.sentence).toContain("Sent to Master Control Switcher");
    expect(posted).toContain("http://localhost:3000/ack/");

    const token = posted.match(/\/ack\/([A-Za-z0-9_-]{43})/)?.[1];
    expect(token).toBeTruthy();
    const acked = await acknowledgeRecipient(token ?? "");
    expect(acked.state).toBe("acknowledged");
    if (acked.state === "acknowledged") {
      expect(acked.incident.ackSource).toBe("recipient");
    }

    const [other] = await db
      .select()
      .from(incidents)
      .where(eq(incidents.id, otherId));
    expect(other?.status).toBe("open");

    await updateIncidentStatus(userId, criticalId, "open");
    const [reopened] = await db
      .select()
      .from(incidents)
      .where(eq(incidents.id, criticalId));
    expect(reopened?.status).toBe("open");
    expect(reopened?.ackSource).toBeNull();
    expect(reopened?.acknowledgedAt).toBeNull();

    const attempts = await db
      .select()
      .from(dispatches)
      .where(eq(dispatches.incidentId, criticalId));
    expect(attempts).toHaveLength(3);
    expect(attempts.some((row) => row.error === NO_ROUTE_ADDRESS)).toBe(true);
    expect(attempts.some((row) => row.status === "sent")).toBe(true);
  });
});
