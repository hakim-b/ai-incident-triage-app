import { describe, expect, test } from "bun:test";

import { isBlockedIp, routeAddressProblem, webhookUrlProblem } from "./address";
import { originFrom } from "./origin";
import {
  NO_ROUTE_ADDRESS,
  buildPageMessage,
  clipError,
  deliverySentence,
  webhookPayload,
} from "./present";
import { createAckToken, hashAckToken, isAckToken } from "./token";

describe("webhook addresses", () => {
  test("accepts a public https webhook", () => {
    expect(
      webhookUrlProblem("https://hooks.slack.com/services/T00/B00/secret"),
    ).toBeNull();
    expect(
      webhookUrlProblem("https://discord.com/api/webhooks/123/token"),
    ).toBeNull();
  });

  test("rejects non-https, local, and private targets", () => {
    expect(webhookUrlProblem("http://hooks.slack.com/services/a")).toBe(
      "Enter an https webhook URL.",
    );
    expect(webhookUrlProblem("https://localhost/hook")).toBe(
      "That webhook address is not a public URL.",
    );
    expect(webhookUrlProblem("https://127.0.0.1/hook")).toBe(
      "That webhook address is not a public URL.",
    );
    expect(webhookUrlProblem("https://192.168.1.9/hook")).toBe(
      "That webhook address is not a public URL.",
    );
    expect(webhookUrlProblem("https://169.254.169.254/")).toBe(
      "That webhook address is not a public URL.",
    );
    expect(webhookUrlProblem("https://user:pass@hooks.slack.com/a")).toBe(
      "That webhook address is not a public URL.",
    );
    expect(webhookUrlProblem("https://[::1]/hook")).toBe(
      "That webhook address is not a public URL.",
    );
  });

  test("allows an empty route address and checks email shape", () => {
    expect(routeAddressProblem("email", "")).toBeNull();
    expect(routeAddressProblem("webhook", "")).toBeNull();
    expect(routeAddressProblem("email", "switcher@example.com")).toBeNull();
    expect(routeAddressProblem("email", "not-an-email")).toBe(
      "Enter an email address.",
    );
  });

  test("blocks private and mapped addresses", () => {
    expect(isBlockedIp("10.1.2.3")).toBe(true);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("not-an-ip")).toBe(true);
  });
});

describe("delivery copy", () => {
  test("keeps tier 3 in the queue and describes a missing address", () => {
    expect(deliverySentence(3, "Post-Match Queue", null)).toBe(
      "Routine issues stay in the queue.",
    );
    expect(
      deliverySentence(1, "Master Control Switcher", {
        status: "failed",
        error: NO_ROUTE_ADDRESS,
        sentAt: null,
      }),
    ).toBe("Not sent — no address for this route.");
  });

  test("names the role and the time when a page is sent", () => {
    const sentAt = new Date("2026-11-29T14:02:00.000Z");
    expect(
      deliverySentence(1, "Master Control Switcher", {
        status: "sent",
        error: null,
        sentAt,
      }),
    ).toBe("Sent to Master Control Switcher · 29 Nov at 14:02 UTC");
  });

  test("strips urls from provider errors", () => {
    const clipped = clipError(
      "failed at https://hooks.slack.com/services/secret because of a timeout",
    );
    expect(clipped).not.toContain("hooks.slack.com");
    expect(clipped.length).toBeLessThanOrEqual(240);
  });
});

describe("crew message", () => {
  test("builds an email subject and a discord-sized payload that keeps the link", () => {
    const message = buildPageMessage({
      label: "Critical",
      role: "Master Control Switcher",
      sponsorName: "Red Bull",
      summary: "The title logo is missing. ".repeat(120),
      issue: "Missing title logo",
      action: "Restore the logo.",
      deadline: "Before the current round ends",
      ackUrl: "https://desk.example/ack/token",
    });
    expect(message.subject).toContain("[Critical] Red Bull");
    expect(message.text).toContain(
      "I have this: https://desk.example/ack/token",
    );

    const slack = JSON.parse(
      webhookPayload("https://hooks.slack.com/services/T/B/x", message.text),
    ) as { text: string };
    expect(slack.text).toContain("I have this:");

    const discord = JSON.parse(
      webhookPayload("https://discord.com/api/webhooks/1/token", message.text),
    ) as { content: string };
    expect(discord.content.length).toBeLessThanOrEqual(2000);
    expect(discord.content).toContain("https://desk.example/ack/token");
  });
});

describe("acknowledgement tokens", () => {
  test("creates a url-safe token and stores only its hash", () => {
    const { token, hash } = createAckToken();
    expect(isAckToken(token)).toBe(true);
    expect(hash).toBe(hashAckToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(isAckToken("short")).toBe(false);
  });
});

describe("request origin", () => {
  test("uses the forwarded host and falls back to http on localhost", () => {
    expect(
      originFrom(
        new Headers({
          host: "localhost:3000",
        }),
      ),
    ).toBe("http://localhost:3000");
    expect(
      originFrom(
        new Headers({
          "x-forwarded-host": "desk.example",
          "x-forwarded-proto": "https",
        }),
      ),
    ).toBe("https://desk.example");
    expect(originFrom(new Headers({ host: "bad host" }))).toBe("");
  });
});
