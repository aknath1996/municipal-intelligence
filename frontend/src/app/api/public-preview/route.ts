import { getPublicPreview } from "@/server/public-stats";

export const runtime = "nodejs";
// 6-hour cache for live masked commercial project preview.
export const revalidate = 21600;

export async function GET() {
  const items = await getPublicPreview(3);
  return Response.json(
    { items },
    {
      headers: {
        "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=3600",
      },
    }
  );
}
