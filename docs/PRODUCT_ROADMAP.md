# MinLane product roadmap

## Now: Make the DFW launch reliable

Keep HVAC, electrical, and plumbing (MEP) as the first three trades. They are
the trades MinLane currently supports, not the only trades with useful public
records. MinLane can check separate MEP permit records in Dallas and Fort
Worth. Its sources for Arlington, Plano, Frisco, McKinney, Allen, and
Richardson do not include separate trade records. Texas project registrations
provide a different signal across all eight cities.

A permit that does not appear in the records we checked does **not** prove
that it was never filed, that a contractor has not been selected, or that a
job is open for bids. Keep the signal, record date, and source visible, and
tell contractors what to confirm before acting.

1. Automate daily ingestion with manual dispatch, failure alerts, and
   per-city freshness checks. Verify a complete scheduled run before relying
   on it.
2. Verify the signed-in experience for both kinds of city coverage, from
   service-area selection to the lead card and its source.
3. Launch billing at **$184/month flat** after the **30-day no-card trial**,
   following business and tax setup. Launch the email digest after delivery
   and unsubscribe requirements are met.

## Competitive position (reviewed 2026-12-06)

Prices and features come from vendor and third-party listings; recheck
before quoting them to customers.

| Competitor | What they offer | Pricing | Where it overlaps MinLane |
|---|---|---|---|
| ConstructConnect | National project database, bid documents, planholder lists, contacts | Starter $129/mo per market and seat (month to month); Professional from $199/mo per market and seat (annual) | Doesn't check whether a trade permit is still missing |
| Dodge | National project database | Quote only | Same as ConstructConnect |
| BuildingConnected, PlanHub | GC bid invitations | Free or low cost for subs | Reactive: only jobs a GC invites you to |
| Builtie | Permit feed staged by trade award window, named decision makers (email and phone), AI call scripts, LinkedIn/email outreach | $79/user/mo (20 project unlocks), $99/user/mo (50 unlocks + outreach) | **Listed US coverage doesn't include DFW** (NYC, Miami-Dade, Austin, Nashville, Chicago, Seattle) |
| FieldClients | Permit feed with a verified decision-maker email per reveal | From $99/mo (1 market, 100 reveals) | Coverage by metro; check DFW |

Position:

- Our advantage in DFW is the combination of Texas registrations,
  missing-trade-permit checks, permit-status integrity and whole-team pricing.
  It's a timing advantage, not a moat: nothing stops Builtie or FieldClients
  from adding DFW.
- Contacts are becoming table stakes. Competitors sell named decision makers
  per seat with monthly unlock limits; we haven't independently tested their
  accuracy. We won't guess names or emails. Our version is sourced business
  details for companies named on the records.
- Price per team, not per seat: a five-person shop pays about $495/mo for
  Builtie Growth versus $184/mo for MinLane. Say so in marketing.
- **Quarterly check (next: March 2027):** whether Builtie, FieldClients or a
  similar tool covers DFW, and their pricing. DFW coverage by either one moves
  contact enrichment up the list.

Shipped 2026-12-06 from this review:

1. Score favors $100K-$3M jobs; $25M+ projects rank lower with a note; Job
   size filter.
2. Call opener on every card from record facts plus the company's own
   introduction (no invented names or claims).
3. Google/LinkedIn search links for companies named on the records (nothing
   stored).

Next: show these to 5-10 DFW mechanical, electrical and plumbing shops and ask
"Would you call this lead today?" before building deeper contact enrichment.
Rejected for now: AI equipment estimates (tonnage, amperage), because they
present guesses as facts; consider record-quoted scope flags (kitchen, medical,
hood, grease) instead. Mining P&Z packets and certificates of occupancy for the
Collin County cities doesn't reveal missing trade permits; keep it as later
research.

## Next: Pilot "My Next 5" for Dallas and Fort Worth

The in-app pilot uses fresh public-record dates and existing company and
inbox filters. It includes a minimum building-size filter and an editable,
templated call opener. On Saved cards, it flags matching trade permits with
record dates after the save date. Delivery alerts, AI summaries, and
verified contact enrichment are follow-on work.

Help a contractor decide which jobs to call about, why now, and who to call.
Start with an in-app shortlist for the contractor's trades, service area, and
preferred project size. Show up to five qualifying leads; don't fill the list
with stale or weak matches. Distinguish a new filing or a meaningful record
change from a late import. Notify subscribers when a matching trade permit
appears on a saved project so they can recheck it, not assume work is gone.

- Keep eligibility, dates, coverage, and permit status based on source
  records. Use AI to extract relevant scope from filing descriptions,
  summarize changes with source links, and draft an editable call opener
  that asks whether quotes are still needed.
- Surface the GC or responsible business and a verified public business
  contact channel when available. AI can suggest candidate matches for
  review, but do not publish an unverified match, guess an email address,
  or send automated outreach. Omit unsupported claims and keep the record
  and guidance usable without any AI output.
- Run a one-week comparison with contractors using the same trade and
  service area across MinLane and a competing feed. Measure time to find
  three leads they would call, how often they can identify whom to call,
  how many calls become quote conversations, and any incorrect matches.
  Expand only if the pilot saves time without sacrificing accuracy.

## After the shortlist pilot: Research specialty permits

Start with **fire protection** (sprinklers and alarms) and **commercial
signage** in Dallas and Fort Worth. Treat each trade and city separately:
permit names, issuing agencies, and feed coverage may differ. Refrigeration
and elevators stay in the backlog until there is evidence of demand and a
distinct, usable signal; check whether refrigeration is already represented
in HVAC records before treating it as a new category.

Before building a customer-facing pilot:

- Confirm official source access and reuse terms, actual permit types, date
  definitions, update cadence, and whether records distinguish commercial
  projects and link back to a source.
- Backtest a recent sample against building permits and manually review
  address matches, duplicates, filing lag, and gaps. Determine whether a
  missing-record check adds value or whether only positive permit events
  should be shown. Do not infer that a specialty permit is missing from a
  feed that does not reliably carry it.
- Show contractors sample leads and ask which ones they could act on and
  when. Pilot only the strongest trade/city combination, opt-in, before
  expanding. Reuse the city-configured ingestion pipeline and lead cards
  where practical; do not assume existing MEP timing or rankings apply.

## Later: Test project and occupancy signals

Explore scope-based alerts from Texas project registrations for drywall,
painting, flooring, glass, and millwork. Separately, test whether local
certificate-of-occupancy records provide useful timing for adjacent services
such as janitorial, security, or IT cabling. A certificate may arrive after
vendors are selected, so test the timing with contractors before building
alerts. Permit requirements and publication vary by city and scope; where
there is no reliable trade-specific record, present these as **project
signals**, not missing-permit or open-bid alerts.

See the [current architecture](../backend/docs/ARCHITECTURE.md) for coverage,
source access, and ingestion details.
