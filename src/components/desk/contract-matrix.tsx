import type { DeskRoute, DeskSponsor } from "~/lib/desk";

import { AddSponsorForm } from "./add-sponsor-form";
import { RouteForm } from "./route-form";
import { TierMark } from "./tier-mark";

export function ContractMatrix({
  sponsors,
  routes,
}: {
  sponsors: DeskSponsor[];
  routes: DeskRoute[];
}) {
  return (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-lg font-semibold tracking-tight">
          Contract matrix
        </h2>
        <p className="text-sm text-muted-foreground">
          Sponsor name and tier come from this list. The model uses them so it
          does not guess who is title sponsor.
        </p>
      </div>

      <AddSponsorForm />

      {sponsors.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
          The matrix is empty.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {sponsors.map((sponsor) => (
            <li
              key={sponsor.id}
              className="rounded-3xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">{sponsor.name}</h3>
                <TierMark tier={sponsor.tier} />
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {sponsor.obligation}
              </p>
            </li>
          ))}
        </ol>
      )}

      <div className="rounded-3xl border border-border bg-card p-4">
        <h3 className="text-sm font-medium">Where it goes</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Tier 1 and tier 2 send when the incident is filed. Tier 3 stays in the
          queue. Use an email address, or a Slack or Discord webhook URL. Leave
          the address empty to hold the page on this desk.
        </p>
        <div className="mt-3 flex flex-col gap-3">
          {routes.map((route) => (
            <RouteForm key={route.id} route={route} />
          ))}
        </div>
      </div>
    </aside>
  );
}
