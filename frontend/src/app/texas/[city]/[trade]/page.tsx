import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CityTradePage } from "@/components/marketing/city-trade-page";
import {
  allCityTradeParams,
  cityTradeDescription,
  cityTradeTitle,
  cityTradeUrl,
  getCity,
  getTrade,
} from "@/lib/seo-locations";

// Pre-render every configured city × trade page as static HTML, refreshed daily
// so Google always sees full markup with live counts and no client JS required.
export const dynamicParams = false;
export const revalidate = 86400;

type Params = Promise<{ city: string; trade: string }>;

export function generateStaticParams() {
  return allCityTradeParams();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city: citySlug, trade: tradeSlug } = await params;
  const city = getCity(citySlug);
  const trade = getTrade(tradeSlug);
  if (!city || !trade) return {};
  const url = cityTradeUrl(city, trade);
  const title = cityTradeTitle(city, trade);
  const description = cityTradeDescription(city, trade);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website" },
    robots: { index: true, follow: true },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { city: citySlug, trade: tradeSlug } = await params;
  const city = getCity(citySlug);
  const trade = getTrade(tradeSlug);
  if (!city || !trade) notFound();
  return <CityTradePage city={city} trade={trade} />;
}
