/**
 * Legal details shown in the Terms, Privacy Policy and footer.
 * Update ENTITY to the registered LLC name once formed. The Terms and Privacy
 * Policy are drafts pending review by a Texas business attorney.
 */
export const LEGAL = {
  brand: "MinLane",
  entity: "MinLane",
  contactEmail: "admin@minlane.com",
  website: "https://minlane.com",
  governingState: "Texas",
  venue: "Dallas County, Texas",
  lastUpdated: "December 5, 2026",
} as const;

/** Recorded with each account owner's acceptance; bump when the Terms change materially. */
export const TERMS_VERSION = "2026-12-05";

export const TRIAL_DAYS = 14;

/** Single plan, shown on the home page and in onboarding (billing not yet connected). */
export const PRICE_MONTHLY_USD = 79;
export const SINGLE_LEAD_UNLOCK_USD = 19;
export const FIRST_MONTH_AFTER_CREDIT_USD = PRICE_MONTHLY_USD - SINGLE_LEAD_UNLOCK_USD;

export const DATA_DISCLAIMER =
  "Leads are compiled from public city building-permit records and Texas Department of Licensing and Regulation (TDLR) registrations. MinLane is not affiliated with or endorsed by any city government or TDLR. Records can be incomplete, delayed or out of date; a permit or registration does not mean a job is still open for bids. Verify independently before you bid.";
