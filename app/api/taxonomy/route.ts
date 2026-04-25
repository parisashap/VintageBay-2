import { NextRequest, NextResponse } from "next/server";
import { getTaxonomyChildren } from "@/lib/ebay";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const parentId = req.nextUrl.searchParams.get("parentId") ?? "11450";
    const categories = await getTaxonomyChildren(parentId);
    return NextResponse.json(categories, {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
