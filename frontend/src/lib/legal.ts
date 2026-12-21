/**
 * Legal details shown in the Terms, Privacy Policy and footer.
 * Update ENTITY to the registered LLC name once formed. The Terms and Privacy
 * Policy are drafts pending review by a Texas business attorney.
 */
export const LEGAL = {
  brand: "MinLane",
  entity: "MinLane LLC",
  contactEmail: "admin@minlane.com",
  website: "https://minlane.com",
  governingState: "Texas",
  venue: "Dallas County, Texas",
  lastUpdated: "December 21, 2026",
} as const;

/** Recorded with each account owner's acceptance; bump when the Terms change materially. */
export const TERMS_VERSION = "2026-12-05";

export const TRIAL_DAYS = 7;

/** Single flat team plan ($119/mo via Stripe Checkout + Customer Portal). */
export const PRICE_MONTHLY_USD = 119;
export const SINGLE_LEAD_UNLOCK_USD = 19;
export const FIRST_MONTH_AFTER_CREDIT_USD = PRICE_MONTHLY_USD - SINGLE_LEAD_UNLOCK_USD;
/** 6-month prepay: 1 month free (save $119 vs 6×$119=$714). */
export const PRICE_6MO_USD = 595;
export const PRICE_6MO_MONTHS = 6;
export const PRICE_6MO_SAVINGS_USD = PRICE_MONTHLY_USD * PRICE_6MO_MONTHS - PRICE_6MO_USD;

/** Persistent free tier: show this many leads without a subscription (top by priority). */
export const FREE_LEAD_PREVIEW_COUNT = 5;

export const DATA_DISCLAIMER =
  "Leads are compiled from public city building-permit records and Texas Department of Licensing and Regulation (TDLR) registrations. MinLane is not affiliated with or endorsed by any city government or TDLR. Records can be incomplete, delayed or out of date; a permit or registration does not mean a job is still open for bids. Verify independently before you bid.";
