import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { leaderboardQuerySchema } from "@/lib/validators/epoin";
import { getLeaderboard } from "@/modules/epoin/epoin.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EPOIN", "READ");
    if (auth.roleCode === "SISWA") {
      throw new AppError(
        "FORBIDDEN",
        "Siswa hanya diperbolehkan mengakses ringkasan dan riwayat poin pribadi",
      );
    }
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = leaderboardQuerySchema.parse(rawParams);

    const leaderboard = await getLeaderboard(query);

    const res = apiSuccess(leaderboard);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
