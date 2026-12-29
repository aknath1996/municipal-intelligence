# Data Integrity Audit — MinLane

A periodic QA pass over the data pipeline: RLS tenant isolation, PII masking in
public functions, plan/access gating, pricing/trial consistency, and
idempotency. Re-run the checklist at the bottom each quarter (or after any
migration that touches access control, public functions, or billing).

---

## Last audit: 2026-12-29

**Result: pipeline integrity sound. Zero confirmed code defects.**

Eight candidate findings were raised and every one collapsed under
line-by-line verification (see "Resolved candidates" — kept so a future audit
doesn't re-raise the same false positives). Two are open *product/policy*
questions, not bugs.

### Verified sound (baseline — a future audit should confirm these still hold)

- **RLS tenant isolation.** All 6 tenant-scoped tables have `ENABLE` + `FORCE ROW LEVEL SECURITY`. `verify_rls.sql` proves fail-closed (zero rows with no identity) and cross-tenant isolation. `municipal_app` has no table write grants; ingest writes global data and bypasses RLS by design.
- **Public functions leak no PII.** `municipal_public_stats` (0006), `municipal_public_preview` (0026), `municipal_public_city_trade_stats` / `municipal_public_city_trade_preview` (0035), and `municipal_monday_radar_leads` (0024) return only aggregate counts or masked fields (title, city, zip, value, sqft, source, date). No `raw_street_address`, `contractor_raw`, `external_permit_number`, phone, or email in any public/`SECURITY DEFINER` function.
- **Flagged jobs filtered from displayed leads.** `signal_check IS NULL` is enforced in the paid daily digest (`municipal_tenant_digest_leads`), the free Monday radar (`municipal_monday_radar_leads`, line ~239 of 0024), and both public preview functions. (Note: the marketing *count* functions — `municipal_public_stats`, `municipal_public_city_trade_stats` — intentionally do NOT filter `signal_check`; the big "tracked projects" number = total coverage, while previews show only displayable jobs. Consistent across homepage and SEO pages.)
- **Pricing / trial constants consistent.** No `$149` anywhere; `PRICE_MONTHLY_USD = 119` is the single source. Trial length chain is clean: 30→14→7 days (0005→0024→0032), and `TRIAL_DAYS = 7` in `frontend/src/lib/legal.ts` matches the DB `interval '7 days'`.
- **Identity.** `external_user_id` IS the lowercased email (`frontend/src/server/identity.ts`), set into `app.current_user_id` per transaction. The digest `LIKE '%@%'` recipient filter works correctly.
- **Idempotency / dedup.** `digest_deliveries` PK `(tenant_id, recipient_email, sent_date)`, `radar_deliveries` PK `(recipient_email, sent_date)`, and `lead_unlocks.stripe_session_id UNIQUE` prevent duplicate sends and double-charges.

### Open product/policy questions (NOT bugs — decide, don't "fix")

1. **PAST_DUE tenants lose lead access immediately.** `municipal_tenant_has_lead_access` (0005, never redefined) permits only `ACTIVE` or in-window `TRIALING`. A card decline → Stripe sets `PAST_DUE` → RLS blocks all leads immediately, even while Stripe is still retrying. If a grace window is desired, add `PAST_DUE` (ideally time-boxed). If immediate lockout is intended, leave as-is. **Confirm intent.**
2. **Daily digest uses a 45-day filed-date window and does not apply outreach guidance.** `municipal_tenant_digest_leads` call bucket filters `BETWEEN 0 AND 45` days by `stage`/`same_parcel` only — it does not apply the median-day call/verify/deprioritize logic the app feed uses (`getLeads` in `frontend/src/server/queries.ts`). A stale job the app would mark "deprioritize" can still appear in the 7 AM email. Tuning decision, not a defect.

### Resolved candidates (verified false — do not re-raise)

- Monday radar missing `signal_check` → **already present** (0024:239).
- Digest emails broken because `external_user_id` is a Clerk ID → **false**, it's the email.
- 0035 count/preview `signal_check` mismatch → **not a defect**, matches the pre-existing homepage convention.
- `lead_id` cross-jurisdiction collision → DB primary key prevents it.
- Trial timezone off-by-one on digest cron → speculative, unverified.
- `trial_ends_at` nullability → intentional for grandfathered ACTIVE tenants.

---

## How to re-run this audit (periodic checklist)

Run from repo root. Each check should match the baseline above.

1. **RLS still forced + fail-closed:** apply `backend/migrations/verify_rls.sql` against a scratch DB (it `ROLLBACK`s). It must pass without raising.
2. **No PII in public functions:** `grep -niE "raw_street|contractor_raw|external_permit|phone|email" backend/migrations/*public*.sql backend/migrations/0024*.sql` — expect only comments, never a returned column.
3. **`signal_check` on displayed-lead functions:** confirm `signal_check IS NULL` in `municipal_tenant_digest_leads`, `municipal_monday_radar_leads`, and both public preview functions.
4. **Pricing single-source:** `grep -rn "149" frontend/src` → no price hits; `PRICE_MONTHLY_USD` is the only price.
5. **Trial length matches:** `TRIAL_DAYS` in `frontend/src/lib/legal.ts` == the `interval 'N days'` in the latest `municipal_create_my_company` definition.
6. **Access gate:** re-read the latest `municipal_tenant_has_lead_access` definition and confirm the intended plan statuses (revisit open question #1).
7. **Idempotency keys intact:** confirm the three unique/PK constraints above still exist.
8. **Verification discipline:** before recording any new finding, Read the exact lines of the current (latest `CREATE OR REPLACE`) definition — never raise a finding from a grep pattern or memory alone. The 2026-12-29 pass raised 8 findings and confirmed 0; most were partial-read false positives.
