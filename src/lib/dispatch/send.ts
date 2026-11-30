import { env } from "~/env/server";
import type { DispatchChannel } from "~/lib/triage/matrix";

import { assertPublicWebhook } from "./address";
import { clipError, webhookPayload } from "./present";

export type PageBody = {
  subject: string;
  text: string;
};

function asTimeout(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

export function deliveryError(error: unknown) {
  if (asTimeout(error)) return "The delivery timed out.";
  if (error instanceof Error && error.message) return clipError(error.message);
  return "The delivery failed.";
}

async function readProviderMessage(response: Response) {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message : "";
  } catch {
    return "";
  }
}

export async function deliverPage(
  input: {
    channel: DispatchChannel;
    address: string;
    message: PageBody;
  },
  post: typeof fetch = fetch,
) {
  if (input.channel === "email") {
    if (!env.RESEND_API_KEY || !env.DISPATCH_FROM) {
      throw new Error(
        env.RESEND_API_KEY
          ? "Set DISPATCH_FROM to the address these pages are sent from."
          : "Email sending is not configured.",
      );
    }
    const response = await post("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.DISPATCH_FROM,
        to: [input.address],
        subject: input.message.subject,
        text: input.message.text,
      }),
      signal: AbortSignal.timeout(8000),
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error(
        "The email service redirected, so the page was not delivered.",
      );
    }
    if (!response.ok) {
      const detail = await readProviderMessage(response);
      throw new Error(
        detail
          ? `The email was not accepted. ${detail}`
          : "The email was not accepted.",
      );
    }
    await response.body?.cancel();
    return;
  }

  await assertPublicWebhook(input.address);
  const response = await post(input.address, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: webhookPayload(input.address, input.message.text),
    signal: AbortSignal.timeout(8000),
    redirect: "manual",
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error("The webhook redirected, so the page was not delivered.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`The webhook returned ${response.status}.`);
  }
  await response.body?.cancel();
}
