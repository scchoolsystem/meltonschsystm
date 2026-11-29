import { supabase } from "@/integrations/supabase/client";

/**
 * Who belonged to a class when an exam was sat.
 *
 * Marks now remember the class they were recorded in (exam_results.class_id), so after a year-end
 * promotion an old exam still lists the students in the class they were in THEN. Current class
 * members who have no marks in that exam yet are included too, so a running exam lists everyone.
 *
 * If the database migration hasn't been applied yet, this quietly falls back to the old behaviour
 * (students currently in the class), so nothing breaks while rolling out.
 */
export async function fetchRosterStudents(
  select: string,
  classId: string,
  examId?: string | null,
  onlyActive = true,
  orderBy = "first_name",
): Promise<any[]> {
  const sb = supabase as any;

  const current = async () => {
    let q = sb.from("students").select(select).eq("class_id", classId);
    if (onlyActive) q = q.eq("status", "active");
    return (await q.order(orderBy)).data ?? [];
  };

  if (!examId) return current();

  const { data: ids, error } = await sb.rpc("exam_class_roster", {
    p_exam_id: examId,
    p_class_id: classId,
    p_only_active: onlyActive,
  });
  if (error || !Array.isArray(ids)) return current();

  const list = ids.map((r: any) => r.sid).filter(Boolean);
  if (list.length === 0) return [];
  return (await sb.from("students").select(select).in("id", list).order(orderBy)).data ?? [];
}

/** The class a student was in when their marks for this exam were recorded (null if unknown). */
export async function fetchSnapshotClass(
  studentId: string,
  examId: string,
): Promise<{ id: string; name: string; stream: string | null; level: string | null } | null> {
  try {
    const { data, error } = await (supabase as any)
      .from("exam_results")
      .select("class_id, snap:classes!class_id(id,name,stream,level)")
      .eq("student_id", studentId)
      .eq("exam_id", examId)
      .not("class_id", "is", null)
      .limit(1);
    if (error || !data?.length || !data[0].snap) return null;
    return data[0].snap;
  } catch {
    return null;
  }
}
