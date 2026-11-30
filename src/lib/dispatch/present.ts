import { formatDeskTime } from "~/lib/format-desk-time";
import type { DispatchStatus, Tier } from "~/lib/triage/matrix";

export const NO_ROUTE_ADDRESS = "No address for this route.";
export const ROUTINE_STAYS = "Routine issues stay in the queue.";
export const DELIVERY_UNRECORDED =
  "Not sent — the desk couldn't record the delivery.";

export type DeliverySnapshot = {
  status: DispatchStatus;
  error: string | null;
  sentAt: Date | null;
};

export function clipError(value: string) {
  const cleaned = value
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\s+/g, " ")
    .trim();
  const text = cleaned.length > 0 ? cleaned : "The delivery failed.";
  if (text.length <= 240) return text;
  return `${text.slice(0, 239).trimEnd()}…`;
}

export function deliverySentence(
  tier: Tier,
  role: string,
  dispatch: DeliverySnapshot | null,
) {
  if (tier === 3) return ROUTINE_STAYS;
  if (!dispatch) return "Not sent — no delivery attempt yet.";
  if (dispatch.status === "sent") {
    return dispatch.sentAt
      ? `Sent to ${role} · ${formatDeskTime(dispatch.sentAt)}`
      : `Sent to ${role}`;
  }
  if (dispatch.error === NO_ROUTE_ADDRESS) {
    return "Not sent — no address for this route.";
  }
  return `Not sent — ${dispatch.error ?? "the delivery failed."}`;
}

export function buildPageMessage(input: {
  label: string;
  role: string;
  sponsorName: string;
  summary: string;
  issue: string;
  action: string;
  deadline: string;
  ackUrl: string | null;
}) {
  const lines = [
    `${input.label} · ${input.sponsorName}`,
    input.summary,
    "",
    `Issue: ${input.issue}`,
    `Action: ${input.action}`,
    `Deadline: ${input.deadline}`,
    `Route: ${input.role}`,
  ];
  if (input.ackUrl) {
    lines.push("", `I have this: ${input.ackUrl}`);
  }
  const subject =
    `[${input.label}] ${input.sponsorName} — ${input.issue}`.slice(0, 180);
  return { subject, text: lines.join("\n") };
}

function clipDiscord(text: string) {
  if (text.length <= 2000) return text;
  const marker = "\n\nI have this: ";
  const linkAt = text.lastIndexOf(marker);
  const tail = linkAt === -1 ? "" : text.slice(linkAt);
  const headBudget = 2000 - tail.length - 1;
  if (!tail || headBudget < 80) return `${text.slice(0, 1999)}…`;
  return `${text.slice(0, headBudget)}…${tail}`;
}

export function webhookPayload(address: string, text: string) {
  const hostname = new URL(address).hostname.toLowerCase();
  const discord =
    hostname === "discord.com" ||
    hostname.endsWith(".discord.com") ||
    hostname === "discordapp.com" ||
    hostname.endsWith(".discordapp.com");
  if (discord) return JSON.stringify({ content: clipDiscord(text) });
  return JSON.stringify({ text: text.slice(0, 39000) });
}
