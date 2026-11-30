import {
  issueAckToken,
  listRoutes,
  nextDispatchAttempt,
  recordDispatch,
  ackExpiry,
  type DeskDispatch,
} from "~/lib/desk";
import { tierRoutes, type Tier } from "~/lib/triage/matrix";

import { createAckToken } from "./token";
import {
  NO_ROUTE_ADDRESS,
  ROUTINE_STAYS,
  buildPageMessage,
  deliverySentence,
} from "./present";
import { deliverPage, deliveryError } from "./send";

const MAX_ATTEMPTS = 5;

export type DispatchRequest = {
  userId: string;
  incidentId: number;
  tier: Tier;
  role: string;
  sponsorName: string;
  summary: string;
  issue: string;
  action: string;
  deadline: string;
  origin: string;
};

export type DispatchOutcome = {
  status: "sent" | "failed" | "skipped";
  sentence: string;
  attempt: number | null;
};

function isUniqueViolation(error: unknown) {
  const err = error as {
    code?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  return (
    err?.code === "23505" ||
    err?.cause?.code === "23505" ||
    err?.message?.includes("unique") ||
    err?.cause?.message?.includes("unique") ||
    String(error).includes("unique")
  );
}

function outcomeFor(
  tier: Tier,
  role: string,
  dispatch: DeskDispatch | null,
  status: DispatchOutcome["status"],
): DispatchOutcome {
  return {
    status,
    sentence: deliverySentence(tier, role, dispatch),
    attempt: dispatch?.attempt ?? null,
  };
}

export async function dispatchIncident(
  input: DispatchRequest,
  post?: typeof fetch,
): Promise<DispatchOutcome> {
  if (input.tier === 3) {
    return { status: "skipped", sentence: ROUTINE_STAYS, attempt: null };
  }

  const deskRoutes = await listRoutes(input.userId);
  const route = deskRoutes.find((item) => item.tier === input.tier) ?? null;
  const channel = route?.channel ?? "email";
  const address = route?.address.trim() ?? "";
  const label = route?.label || tierRoutes[input.tier].label;

  let attempt = await nextDispatchAttempt(input.incidentId);
  if (attempt > MAX_ATTEMPTS) {
    return {
      status: "failed",
      sentence: "Not sent — this route has already been tried 5 times.",
      attempt: MAX_ATTEMPTS,
    };
  }

  if (!address) {
    const recorded = await insertAttempt({
      input,
      channel,
      address: "",
      attempt,
      status: "failed",
      error: NO_ROUTE_ADDRESS,
      sentAt: null,
    });
    return outcomeFor(input.tier, input.role, recorded, "failed");
  }

  const { token, hash } = createAckToken();
  const expiresAt = ackExpiry();
  await issueAckToken(input.userId, input.incidentId, hash, expiresAt);
  const ackUrl = input.origin ? `${input.origin}/ack/${token}` : null;
  const message = buildPageMessage({
    label,
    role: input.role,
    sponsorName: input.sponsorName,
    summary: input.summary,
    issue: input.issue,
    action: input.action,
    deadline: input.deadline,
    ackUrl,
  });

  try {
    await deliverPage({ channel, address, message }, post);
  } catch (error) {
    console.error("dispatch delivery failed", {
      incidentId: input.incidentId,
      attempt,
      message: deliveryError(error),
    });
    const recorded = await insertAttempt({
      input,
      channel,
      address,
      attempt,
      status: "failed",
      error: deliveryError(error),
      sentAt: null,
    });
    return outcomeFor(input.tier, input.role, recorded, "failed");
  }

  const sentAt = new Date();
  const recorded = await insertAttempt({
    input,
    channel,
    address,
    attempt,
    status: "sent",
    error: null,
    sentAt,
  });
  return outcomeFor(input.tier, input.role, recorded, "sent");
}

async function insertAttempt(values: {
  input: DispatchRequest;
  channel: "email" | "webhook";
  address: string;
  attempt: number;
  status: "sent" | "failed";
  error: string | null;
  sentAt: Date | null;
}): Promise<DeskDispatch> {
  const write = (attempt: number) =>
    recordDispatch({
      userId: values.input.userId,
      incidentId: values.input.incidentId,
      channel: values.channel,
      address: values.address,
      attempt,
      status: values.status,
      error: values.status === "failed" ? values.error : null,
      sentAt: values.status === "sent" ? values.sentAt : null,
    });

  try {
    await write(values.attempt);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const retryAt = await nextDispatchAttempt(values.input.incidentId);
    if (retryAt > MAX_ATTEMPTS) throw error;
    await write(retryAt);
    values.attempt = retryAt;
  }

  return {
    attempt: values.attempt,
    channel: values.channel,
    status: values.status,
    error: values.status === "failed" ? values.error : null,
    sentAt: values.status === "sent" ? values.sentAt : null,
    createdAt: values.sentAt ?? new Date(),
  };
}
