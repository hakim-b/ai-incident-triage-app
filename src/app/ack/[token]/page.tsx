import type { ReactNode } from "react";
import { connection } from "next/server";

import { acknowledgeFromLink } from "~/app/actions";
import { TierMark } from "~/components/desk/tier-mark";
import { Button } from "~/components/ui/button";
import { readAck, type AckIncident } from "~/lib/desk";
import { formatDeskTime } from "~/lib/format-desk-time";

export const metadata = {
  title: "Incident handoff",
};

function IncidentCard({
  incident,
  children,
}: {
  incident: AckIncident;
  children?: ReactNode;
}) {
  return (
    <article className="rounded-3xl border border-border bg-card p-5">
      <TierMark tier={incident.tier} withLabel />
      <h1 className="mt-3 font-heading text-2xl font-semibold tracking-tight">
        {incident.sponsorName}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">{incident.routeTo}</p>
      <p className="mt-4 text-sm leading-6">{incident.summary}</p>
      <dl className="mt-4 grid gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Issue</dt>
          <dd className="mt-1">{incident.issue}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Action</dt>
          <dd className="mt-1">{incident.action}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Deadline</dt>
          <dd className="mt-1">{incident.deadline}</dd>
        </div>
      </dl>
      {children ? <div className="mt-5">{children}</div> : null}
    </article>
  );
}

export default async function AckPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await connection();
  const { token } = await params;
  const view = await readAck(token);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center px-4 py-10">
      <p className="mb-4 text-xs font-medium tracking-[0.16em] text-muted-foreground uppercase">
        Delivery desk
      </p>
      {view.state === "invalid" ? (
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          This link is not valid.
        </h1>
      ) : null}
      {view.state === "expired" ? (
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          This link has expired. Ask the desk to send it again.
        </h1>
      ) : null}
      {view.state === "open" ? (
        <IncidentCard incident={view.incident}>
          <form action={acknowledgeFromLink}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit">I have this</Button>
          </form>
        </IncidentCard>
      ) : null}
      {view.state === "acknowledged" ? (
        <IncidentCard incident={view.incident}>
          <p className="text-sm">
            You have this.
            {view.incident.acknowledgedAt
              ? ` Acknowledged ${formatDeskTime(view.incident.acknowledgedAt)}.`
              : ""}
          </p>
        </IncidentCard>
      ) : null}
      {view.state === "resolved" ? (
        <IncidentCard incident={view.incident}>
          <p className="text-sm">This incident is already resolved.</p>
        </IncidentCard>
      ) : null}
    </main>
  );
}
