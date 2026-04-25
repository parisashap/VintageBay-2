import { NextRequest, NextResponse } from "next/server";
import { parseSearchDescription } from "@/lib/claude";

export async function POST(req: NextRequest) {
  try {
    const { description } = await req.json() as { description: string };
    if (!description?.trim()) {
      return NextResponse.json({ error: "description is required" }, { status: 400 });
    }
    const result = await parseSearchDescription(description.trim());
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Failed to parse description" }, { status: 500 });
  }
}
