import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const sponsors = pgTable.withRLS(
  "sponsors",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    tier: smallint().notNull(),
    aliases: text()
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    obligation: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("sponsors_user_id_name_key").on(table.userId, table.name),
    index("sponsors_user_id_idx").on(table.userId),
    check("sponsors_tier_check", sql`${table.tier} between 1 and 3`),
  ],
);

export const incidents = pgTable.withRLS(
  "incidents",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id").notNull(),
    source: text({ enum: ["whatsapp", "email", "phone"] }).notNull(),
    rawMessage: text("raw_message").notNull(),
    sponsorId: bigint("sponsor_id", { mode: "number" }).references(
      () => sponsors.id,
      { onDelete: "set null" },
    ),
    sponsorName: text("sponsor_name").notNull(),
    sponsorLink: text("sponsor_link", {
      enum: ["named", "inferred", "unknown"],
    }).notNull(),
    contractTier: smallint("contract_tier"),
    tier: smallint().notNull(),
    priority: text({ enum: ["critical", "urgent", "routine"] }).notNull(),
    summary: text().notNull(),
    issue: text().notNull(),
    action: text().notNull(),
    routeTo: text("route_to").notNull(),
    deadline: text().notNull(),
    status: text({ enum: ["open", "acknowledged", "resolved"] })
      .notNull()
      .default("open"),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    ackSource: text("ack_source", { enum: ["desk", "recipient"] }),
    ackTokenHash: text("ack_token_hash"),
    ackTokenExpiresAt: timestamp("ack_token_expires_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("incidents_user_id_idx").on(table.userId),
    index("incidents_sponsor_id_idx").on(table.sponsorId),
    index("incidents_created_at_idx").on(table.createdAt),
    uniqueIndex("incidents_ack_token_hash_uidx")
      .on(table.ackTokenHash)
      .where(sql`${table.ackTokenHash} is not null`),
    check("incidents_tier_check", sql`${table.tier} between 1 and 3`),
    check(
      "incidents_contract_tier_check",
      sql`${table.contractTier} is null or ${table.contractTier} between 1 and 3`,
    ),
    check(
      "incidents_message_length_check",
      sql`char_length(${table.rawMessage}) between 1 and 4000`,
    ),
    check(
      "incidents_source_check",
      sql`${table.source} in ('whatsapp', 'email', 'phone')`,
    ),
    check(
      "incidents_sponsor_link_check",
      sql`${table.sponsorLink} in ('named', 'inferred', 'unknown')`,
    ),
    check(
      "incidents_priority_check",
      sql`${table.priority} in ('critical', 'urgent', 'routine')`,
    ),
    check(
      "incidents_status_check",
      sql`${table.status} in ('open', 'acknowledged', 'resolved')`,
    ),
    check(
      "incidents_ack_source_check",
      sql`${table.ackSource} is null or ${table.ackSource} in ('desk', 'recipient')`,
    ),
    check(
      "incidents_ack_pair_check",
      sql`(${table.ackSource} is null) = (${table.acknowledgedAt} is null)`,
    ),
    check(
      "incidents_acknowledged_stamp_check",
      sql`${table.status} <> 'acknowledged' or (${table.ackSource} is not null and ${table.acknowledgedAt} is not null)`,
    ),
    check(
      "incidents_ack_token_check",
      sql`${table.ackTokenHash} is null or ${table.ackTokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "incidents_ack_token_pair_check",
      sql`(${table.ackTokenHash} is null) = (${table.ackTokenExpiresAt} is null)`,
    ),
  ],
);

export const routes = pgTable.withRLS(
  "routes",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id").notNull(),
    tier: smallint().notNull(),
    label: text().notNull(),
    role: text().notNull(),
    channel: text({ enum: ["email", "webhook"] })
      .notNull()
      .default("email"),
    address: text().notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("routes_user_id_tier_key").on(table.userId, table.tier),
    index("routes_user_id_idx").on(table.userId),
    check("routes_tier_check", sql`${table.tier} between 1 and 3`),
    check(
      "routes_channel_check",
      sql`${table.channel} in ('email', 'webhook')`,
    ),
    check(
      "routes_role_length_check",
      sql`char_length(${table.role}) between 2 and 80`,
    ),
    check(
      "routes_address_length_check",
      sql`char_length(${table.address}) <= 2000`,
    ),
  ],
);

export const dispatches = pgTable.withRLS(
  "dispatches",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id").notNull(),
    incidentId: bigint("incident_id", { mode: "number" })
      .notNull()
      .references(() => incidents.id, { onDelete: "cascade" }),
    channel: text({ enum: ["email", "webhook"] }).notNull(),
    address: text().notNull().default(""),
    attempt: smallint().notNull(),
    status: text({ enum: ["sent", "failed"] }).notNull(),
    error: text(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("dispatches_incident_id_attempt_key").on(
      table.incidentId,
      table.attempt,
    ),
    index("dispatches_user_id_idx").on(table.userId),
    check("dispatches_attempt_check", sql`${table.attempt} between 1 and 5`),
    check(
      "dispatches_channel_check",
      sql`${table.channel} in ('email', 'webhook')`,
    ),
    check(
      "dispatches_status_check",
      sql`${table.status} in ('sent', 'failed')`,
    ),
    check(
      "dispatches_sent_at_check",
      sql`(${table.status} = 'sent') = (${table.sentAt} is not null)`,
    ),
    check(
      "dispatches_error_check",
      sql`${table.error} is null or (char_length(${table.error}) between 1 and 240 and ${table.status} = 'failed')`,
    ),
    check(
      "dispatches_address_length_check",
      sql`char_length(${table.address}) <= 2000`,
    ),
  ],
);
