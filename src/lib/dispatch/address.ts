import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

import * as z from "zod";

import type { DispatchChannel } from "~/lib/triage/matrix";

const blocked = new BlockList();
blocked.addSubnet("0.0.0.0", 8, "ipv4");
blocked.addSubnet("10.0.0.0", 8, "ipv4");
blocked.addSubnet("100.64.0.0", 10, "ipv4");
blocked.addSubnet("127.0.0.0", 8, "ipv4");
blocked.addSubnet("169.254.0.0", 16, "ipv4");
blocked.addSubnet("172.16.0.0", 12, "ipv4");
blocked.addSubnet("192.0.0.0", 24, "ipv4");
blocked.addSubnet("192.0.2.0", 24, "ipv4");
blocked.addSubnet("192.168.0.0", 16, "ipv4");
blocked.addSubnet("198.18.0.0", 15, "ipv4");
blocked.addSubnet("198.51.100.0", 24, "ipv4");
blocked.addSubnet("203.0.113.0", 24, "ipv4");
blocked.addSubnet("224.0.0.0", 4, "ipv4");
blocked.addAddress("255.255.255.255", "ipv4");
blocked.addAddress("::", "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");

const emailAddress = z.string().email();

export function isBlockedIp(address: string) {
  const normalized = address.toLowerCase();
  if (normalized.includes("::ffff:")) return true;
  const kind = isIP(address);
  if (kind === 0) return true;
  return blocked.check(address, kind === 4 ? "ipv4" : "ipv6");
}

function bareHostname(hostname: string) {
  const withoutBrackets = hostname.startsWith("[")
    ? hostname.slice(1, hostname.endsWith("]") ? -1 : undefined)
    : hostname;
  return withoutBrackets.toLowerCase().replace(/\.$/, "");
}

function isBlockedHostname(hostname: string) {
  const host = bareHostname(hostname);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain")
  ) {
    return true;
  }
  if (host === "metadata.google.internal" || host === "metadata.google") {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  return false;
}

export function webhookUrlProblem(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter an https webhook URL.";
  }

  if (url.protocol !== "https:") return "Enter an https webhook URL.";
  if (url.username || url.password) {
    return "That webhook address is not a public URL.";
  }
  if (isBlockedHostname(url.hostname)) {
    return "That webhook address is not a public URL.";
  }

  const host = bareHostname(url.hostname);
  if (isIP(host) && isBlockedIp(host)) {
    return "That webhook address is not a public URL.";
  }

  return null;
}

export function routeAddressProblem(channel: DispatchChannel, address: string) {
  if (address.length === 0) return null;
  if (channel === "email") {
    return emailAddress.safeParse(address).success
      ? null
      : "Enter an email address.";
  }
  return webhookUrlProblem(address);
}

export async function assertPublicWebhook(value: string) {
  const problem = webhookUrlProblem(value);
  if (problem) throw new Error(problem);

  const url = new URL(value);
  const host = bareHostname(url.hostname);
  if (isIP(host)) return url;

  let records: Array<{ address: string }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("The webhook address could not be resolved.");
  }

  if (records.length === 0) {
    throw new Error("The webhook address could not be resolved.");
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error("That webhook address is not a public URL.");
    }
  }

  return url;
}
