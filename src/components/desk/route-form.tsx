"use client";

import { useActionState, useState } from "react";

import { saveRoute, type SaveRouteState } from "~/app/actions";
import { Button } from "~/components/ui/button";
import type { DeskRoute } from "~/lib/desk";
import { dispatchChannels, type DispatchChannel } from "~/lib/triage/matrix";

const initialState: SaveRouteState = {
  error: null,
  success: false,
};

const channelLabel: Record<DispatchChannel, string> = {
  email: "Email",
  webhook: "Webhook",
};

export function RouteForm({ route }: { route: DeskRoute }) {
  const [state, formAction, pending] = useActionState(saveRoute, initialState);
  const [channel, setChannel] = useState<DispatchChannel>(route.channel);
  const roleId = `route-role-${route.tier}`;
  const channelId = `route-channel-${route.tier}`;
  const addressId = `route-address-${route.tier}`;

  return (
    <form
      action={formAction}
      data-tier={route.tier}
      className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0"
    >
      <input type="hidden" name="tier" value={route.tier} />
      <p className="text-sm">
        Tier {route.tier} · {route.label}
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={roleId} className="text-xs font-medium">
          Role
        </label>
        <input
          id={roleId}
          name="role"
          type="text"
          required
          minLength={2}
          maxLength={80}
          defaultValue={route.role}
          disabled={pending}
          className="h-8 w-full min-w-0 rounded-xl border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={channelId} className="text-xs font-medium">
          Channel
        </label>
        <select
          id={channelId}
          name="channel"
          value={channel}
          disabled={pending}
          onChange={(event) =>
            setChannel(event.target.value as DispatchChannel)
          }
          className="h-8 w-full min-w-0 rounded-xl border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60"
        >
          {dispatchChannels.map((item) => (
            <option key={item} value={item}>
              {channelLabel[item]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={addressId} className="text-xs font-medium">
          Address
        </label>
        <input
          id={addressId}
          name="address"
          type={channel === "email" ? "email" : "url"}
          inputMode={channel === "email" ? "email" : "url"}
          autoComplete={channel === "email" ? "email" : "off"}
          spellCheck={false}
          maxLength={2000}
          defaultValue={route.address}
          disabled={pending}
          placeholder={
            channel === "email"
              ? "switcher@broadcast.example"
              : "https://hooks.slack.com/services/…"
          }
          className="h-8 w-full min-w-0 rounded-xl border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60"
        />
      </div>
      {state.error ? (
        <p
          role="alert"
          className="rounded-xl bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
        >
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          Saved.
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
