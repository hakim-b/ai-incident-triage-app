import { and, desc, eq, inArray, max } from "drizzle-orm";
import { connection } from "next/server";

import { db } from "~/db";
import { dispatches, incidents, routes, sponsors } from "~/db/schema";

import { hashAckToken, isAckToken } from "./dispatch/token";
import {
  isAckSource,
  isDispatchChannel,
  isDispatchStatus,
  isIncidentStatus,
  isSource,
  isTier,
  routeSeed,
  sponsorSeed,
  type AckSource,
  type DispatchChannel,
  type DispatchStatus,
  type IncidentStatus,
  type Source,
  type SponsorLink,
  type Tier,
} from "./triage/matrix";

export type DeskSponsor = {
  id: number;
  name: string;
  tier: Tier;
  aliases: string[];
  obligation: string;
};

export type DeskRoute = {
  id: number;
  tier: Tier;
  label: string;
  role: string;
  channel: DispatchChannel;
  address: string;
};

export type DeskDispatch = {
  attempt: number;
  channel: DispatchChannel;
  status: DispatchStatus;
  error: string | null;
  sentAt: Date | null;
  createdAt: Date;
};

export type DeskIncident = {
  id: number;
  source: Source;
  rawMessage: string;
  sponsorName: string;
  sponsorLink: SponsorLink;
  contractTier: Tier | null;
  tier: Tier;
  priority: "critical" | "urgent" | "routine";
  summary: string;
  issue: string;
  action: string;
  routeTo: string;
  deadline: string;
  status: IncidentStatus;
  ackSource: AckSource | null;
  acknowledgedAt: Date | null;
  dispatch: DeskDispatch | null;
  createdAt: Date;
};

export type AckIncident = {
  sponsorName: string;
  tier: Tier;
  summary: string;
  issue: string;
  action: string;
  deadline: string;
  routeTo: string;
  status: IncidentStatus;
  ackSource: AckSource | null;
  acknowledgedAt: Date | null;
};

export type AckView =
  | { state: "invalid" }
  | { state: "expired" }
  | { state: "open" | "acknowledged" | "resolved"; incident: AckIncident };

function asSponsorLink(value: string): SponsorLink {
  if (value === "named" || value === "inferred" || value === "unknown") {
    return value;
  }
  return "unknown";
}

function asPriority(value: string): "critical" | "urgent" | "routine" {
  if (value === "critical" || value === "urgent" || value === "routine") {
    return value;
  }
  return "routine";
}

function asAckSource(value: string | null): AckSource | null {
  if (value && isAckSource(value)) return value;
  return null;
}

type IncidentRow = typeof incidents.$inferSelect;

function mapIncident(
  row: IncidentRow,
  dispatch: DeskDispatch | null,
): DeskIncident | null {
  if (
    !isTier(row.tier) ||
    !isSource(row.source) ||
    !isIncidentStatus(row.status)
  ) {
    return null;
  }
  return {
    id: row.id,
    source: row.source,
    rawMessage: row.rawMessage,
    sponsorName: row.sponsorName,
    sponsorLink: asSponsorLink(row.sponsorLink),
    contractTier:
      row.contractTier != null && isTier(row.contractTier)
        ? row.contractTier
        : null,
    tier: row.tier,
    priority: asPriority(row.priority),
    summary: row.summary,
    issue: row.issue,
    action: row.action,
    routeTo: row.routeTo,
    deadline: row.deadline,
    status: row.status,
    ackSource: asAckSource(row.ackSource),
    acknowledgedAt: row.acknowledgedAt,
    dispatch,
    createdAt: row.createdAt,
  };
}

export async function ensureSponsors(userId: string) {
  for (const sponsor of sponsorSeed) {
    await db
      .insert(sponsors)
      .values({
        userId,
        name: sponsor.name,
        tier: sponsor.tier,
        aliases: [...sponsor.aliases],
        obligation: sponsor.obligation,
      })
      .onConflictDoNothing({
        target: [sponsors.userId, sponsors.name],
      });
  }
}

export async function listSponsors(userId: string) {
  await ensureSponsors(userId);

  const sponsorRows = await db
    .select()
    .from(sponsors)
    .where(eq(sponsors.userId, userId))
    .orderBy(sponsors.tier, sponsors.name);

  const deskSponsors: DeskSponsor[] = [];
  for (const row of sponsorRows) {
    if (!isTier(row.tier)) continue;
    deskSponsors.push({
      id: row.id,
      name: row.name,
      tier: row.tier,
      aliases: row.aliases,
      obligation: row.obligation,
    });
  }

  return deskSponsors;
}

export async function ensureRoutes(userId: string) {
  await db
    .insert(routes)
    .values(
      routeSeed.map((route) => ({
        userId,
        tier: route.tier,
        label: route.label,
        role: route.role,
        channel: route.channel,
        address: "",
      })),
    )
    .onConflictDoNothing({
      target: [routes.userId, routes.tier],
    });
}

export async function listRoutes(userId: string) {
  await ensureRoutes(userId);

  const routeRows = await db
    .select()
    .from(routes)
    .where(eq(routes.userId, userId))
    .orderBy(routes.tier);

  const deskRoutes: DeskRoute[] = [];
  for (const row of routeRows) {
    if (!isTier(row.tier) || !isDispatchChannel(row.channel)) continue;
    deskRoutes.push({
      id: row.id,
      tier: row.tier,
      label: row.label,
      role: row.role,
      channel: row.channel,
      address: row.address,
    });
  }

  return deskRoutes;
}

export async function updateRoute(
  userId: string,
  values: {
    tier: Tier;
    role: string;
    channel: DispatchChannel;
    address: string;
  },
) {
  await ensureRoutes(userId);
  await db
    .update(routes)
    .set({
      role: values.role,
      channel: values.channel,
      address: values.address,
      updatedAt: new Date(),
    })
    .where(and(eq(routes.userId, userId), eq(routes.tier, values.tier)));
}

export async function listLatestDispatches(
  userId: string,
  incidentIds: number[],
) {
  const latest = new Map<number, DeskDispatch>();
  if (incidentIds.length === 0) return latest;

  const rows = await db
    .select()
    .from(dispatches)
    .where(
      and(
        eq(dispatches.userId, userId),
        inArray(dispatches.incidentId, incidentIds),
      ),
    )
    .orderBy(desc(dispatches.attempt));

  for (const row of rows) {
    if (latest.has(row.incidentId)) continue;
    if (!isDispatchChannel(row.channel) || !isDispatchStatus(row.status)) {
      continue;
    }
    latest.set(row.incidentId, {
      attempt: row.attempt,
      channel: row.channel,
      status: row.status,
      error: row.error,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    });
  }

  return latest;
}

export async function loadDesk(userId: string) {
  await connection();
  const deskSponsors = await listSponsors(userId);
  const deskRoutes = await listRoutes(userId);

  const incidentRows = await db
    .select()
    .from(incidents)
    .where(eq(incidents.userId, userId))
    .orderBy(desc(incidents.createdAt))
    .limit(40);

  const dispatchMap = await listLatestDispatches(
    userId,
    incidentRows.map((row) => row.id),
  );

  const deskIncidents: DeskIncident[] = [];
  for (const row of incidentRows) {
    const incident = mapIncident(row, dispatchMap.get(row.id) ?? null);
    if (incident) deskIncidents.push(incident);
  }

  return {
    sponsors: deskSponsors,
    routes: deskRoutes,
    incidents: deskIncidents,
  };
}

export async function getIncidentForUser(userId: string, id: number) {
  const [row] = await db
    .select()
    .from(incidents)
    .where(and(eq(incidents.id, id), eq(incidents.userId, userId)))
    .limit(1);
  if (!row) return null;
  const dispatchMap = await listLatestDispatches(userId, [row.id]);
  return mapIncident(row, dispatchMap.get(row.id) ?? null);
}

export async function nextDispatchAttempt(incidentId: number) {
  const [row] = await db
    .select({ value: max(dispatches.attempt) })
    .from(dispatches)
    .where(eq(dispatches.incidentId, incidentId));
  return (row?.value ?? 0) + 1;
}

export async function recordDispatch(values: {
  userId: string;
  incidentId: number;
  channel: DispatchChannel;
  address: string;
  attempt: number;
  status: DispatchStatus;
  error: string | null;
  sentAt: Date | null;
}) {
  await db.insert(dispatches).values(values);
}

export async function issueAckToken(
  userId: string,
  incidentId: number,
  hash: string,
  expiresAt: Date,
) {
  await db
    .update(incidents)
    .set({
      ackTokenHash: hash,
      ackTokenExpiresAt: expiresAt,
    })
    .where(and(eq(incidents.id, incidentId), eq(incidents.userId, userId)));
}

export async function insertIncident(
  userId: string,
  values: {
    source: Source;
    rawMessage: string;
    sponsorId: number | null;
    sponsorName: string;
    sponsorLink: SponsorLink;
    contractTier: Tier | null;
    tier: Tier;
    priority: DeskIncident["priority"];
    summary: string;
    issue: string;
    action: string;
    routeTo: string;
    deadline: string;
  },
) {
  const [row] = await db
    .insert(incidents)
    .values({
      userId,
      source: values.source,
      rawMessage: values.rawMessage,
      sponsorId: values.sponsorId,
      sponsorName: values.sponsorName,
      sponsorLink: values.sponsorLink,
      contractTier: values.contractTier,
      tier: values.tier,
      priority: values.priority,
      summary: values.summary,
      issue: values.issue,
      action: values.action,
      routeTo: values.routeTo,
      deadline: values.deadline,
    })
    .returning({ id: incidents.id });

  if (!row) {
    throw new Error("The incident was not saved.");
  }

  return row.id;
}

export async function insertSponsor(
  userId: string,
  values: {
    name: string;
    tier: Tier;
    aliases: string[];
    obligation: string;
  },
) {
  const [row] = await db
    .insert(sponsors)
    .values({
      userId,
      name: values.name,
      tier: values.tier,
      aliases: values.aliases,
      obligation: values.obligation,
    })
    .returning({ id: sponsors.id });

  if (!row) {
    throw new Error("The sponsor was not saved.");
  }

  return row.id;
}

export async function updateIncidentStatus(
  userId: string,
  id: number,
  status: IncidentStatus,
) {
  if (status === "acknowledged") {
    await db
      .update(incidents)
      .set({
        status,
        ackSource: "desk",
        acknowledgedAt: new Date(),
      })
      .where(and(eq(incidents.id, id), eq(incidents.userId, userId)));
    return;
  }

  if (status === "open") {
    await db
      .update(incidents)
      .set({
        status,
        ackSource: null,
        acknowledgedAt: null,
      })
      .where(and(eq(incidents.id, id), eq(incidents.userId, userId)));
    return;
  }

  await db
    .update(incidents)
    .set({ status })
    .where(and(eq(incidents.id, id), eq(incidents.userId, userId)));
}

const ACK_TTL_MS = 48 * 60 * 60 * 1000;

export function ackExpiry(from = new Date()) {
  return new Date(from.getTime() + ACK_TTL_MS);
}

function mapAck(row: IncidentRow): AckView {
  if (!isTier(row.tier) || !isIncidentStatus(row.status)) {
    return { state: "invalid" };
  }
  if (!row.ackTokenExpiresAt || row.ackTokenExpiresAt.getTime() <= Date.now()) {
    return { state: "expired" };
  }
  const incident: AckIncident = {
    sponsorName: row.sponsorName,
    tier: row.tier,
    summary: row.summary,
    issue: row.issue,
    action: row.action,
    deadline: row.deadline,
    routeTo: row.routeTo,
    status: row.status,
    ackSource: asAckSource(row.ackSource),
    acknowledgedAt: row.acknowledgedAt,
  };
  if (row.status === "resolved") return { state: "resolved", incident };
  if (row.status === "acknowledged") return { state: "acknowledged", incident };
  return { state: "open", incident };
}

export async function readAck(token: string): Promise<AckView> {
  if (!isAckToken(token)) return { state: "invalid" };
  const [row] = await db
    .select()
    .from(incidents)
    .where(eq(incidents.ackTokenHash, hashAckToken(token)))
    .limit(1);
  if (!row) return { state: "invalid" };
  return mapAck(row);
}

export async function acknowledgeRecipient(token: string): Promise<AckView> {
  const current = await readAck(token);
  if (current.state !== "open") return current;
  await db
    .update(incidents)
    .set({
      status: "acknowledged",
      ackSource: "recipient",
      acknowledgedAt: new Date(),
    })
    .where(eq(incidents.ackTokenHash, hashAckToken(token)));
  return readAck(token);
}
