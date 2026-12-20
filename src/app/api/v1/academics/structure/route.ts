import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/db";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);

    const { data: activeYearFirst, error: activeYearErr } = await supabaseAdmin
      .from("AcademicYear")
      .select("id, name, startDate, endDate, isActive")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();

    if (activeYearErr) throw activeYearErr;

    let activeAcademicYear = activeYearFirst;
    if (!activeAcademicYear) {
      const { data: fallbackYear, error: fallbackErr } = await supabaseAdmin
        .from("AcademicYear")
        .select("id, name, startDate, endDate, isActive")
        .order("startDate", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallbackErr) throw fallbackErr;
      activeAcademicYear = fallbackYear;
    }

    let semesterQuery = supabaseAdmin
      .from("Semester")
      .select("id, academicYearId, number, name, isActive")
      .order("number", { ascending: true });

    let classRoomQuery = supabaseAdmin
      .from("ClassRoom")
      .select(
        "id, name, gradeLevel, majorId, academicYearId, homeroomTeacherId, major:Major(id, code, name), homeroomTeacher:TeacherStaff(id, fullName, nip)",
      )
      .order("gradeLevel", { ascending: true })
      .order("name", { ascending: true });

    if (activeAcademicYear) {
      semesterQuery = semesterQuery.eq("academicYearId", activeAcademicYear.id);
      classRoomQuery = classRoomQuery.eq("academicYearId", activeAcademicYear.id);
    }

    const [semestersRes, majorsRes, classRoomsRes, subjectsRes] =
      await Promise.all([
        semesterQuery,
        supabaseAdmin
          .from("Major")
          .select("id, code, name")
          .order("code", { ascending: true }),
        classRoomQuery,
        supabaseAdmin
          .from("Subject")
          .select("id, code, name, kkm")
          .order("name", { ascending: true }),
      ]);

    if (semestersRes.error) throw semestersRes.error;
    if (majorsRes.error) throw majorsRes.error;
    if (classRoomsRes.error) throw classRoomsRes.error;
    if (subjectsRes.error) throw subjectsRes.error;

    const res = apiSuccess({
      activeAcademicYear,
      semesters: semestersRes.data ?? [],
      majors: majorsRes.data ?? [],
      classRooms: classRoomsRes.data ?? [],
      subjects: subjectsRes.data ?? [],
    });

    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }

    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
