import { NextResponse } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { getPublicSubscriptionConfig } from "@/modules/settings/subscription.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const config = await getPublicSubscriptionConfig();
    const res = apiSuccess(config);
    res.headers.set("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    return res instanceof NextResponse ? res : NextResponse.json({ success: true, data: config });
  } catch (error) {
    return handleApiError(error);
  }
}
