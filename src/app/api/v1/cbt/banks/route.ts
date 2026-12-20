import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createQuestionBankSchema,
  questionBankListQuerySchema,
} from "@/lib/validators/cbt";
import {
  createQuestionBank,
  listQuestionBanks,
} from "@/modules/cbt/cbt.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = questionBankListQuerySchema.parse(rawParams);

    const result = await listQuestionBanks(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "CREATE");
    const body = await req.json();
    const input = createQuestionBankSchema.parse(body);

    const result = await createQuestionBank(auth, input);

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
