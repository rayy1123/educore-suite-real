"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { EmptyState, ErrorBanner } from "@/components/ui/states";
import { CalendarClock, Loader2, Plus } from "lucide-react";

type DutyEvent = {
  id: string; title: string; area: string; startsAt: string; endsAt: string;
  status: string; notes?: string | null;
  assignments?: Array<{ teacherId: string; teacher?: { fullName: string } }>;
};
type Teacher = { id: string; fullName: string; user?: { roleCode: string; isActive: boolean } };
const statuses: Record<string, string> = { SCHEDULED: "Terjadwal", ACTIVE: "Aktif", COMPLETED: "Selesai", CANCELLED: "Dibatalkan" };
const emptyForm = { title: "", area: "", startsAt: "", endsAt: "", status: "SCHEDULED", notes: "", teacherIds: [] as string[] };
const fieldClass = "mt-1 min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3";
const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error?.message ?? "Permintaan belum berhasil. Coba lagi.");
  return json.data;
}

function toJakartaInput(iso: string) {
  return new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(0, 16);
}

export default function DutyEventsPage() {
  const queryClient = useQueryClient();
  const { data: session, isLoading: sessionLoading } = useWorkspaceSession();
  const role = session?.data?.roleCode;
  const canManage = role === "ADMIN" || role === "WAKIL_KEPALA_SEKOLAH";
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [teacherSearch, setTeacherSearch] = useState("");
  const eventsQuery = useQuery({
    queryKey: ["duty-events-manager"], enabled: canManage,
    queryFn: () => request<DutyEvent[]>("/api/v1/settings/duty-events"),
  });
  const teachersQuery = useQuery({
    queryKey: ["duty-event-teachers", teacherSearch], enabled: canManage && formOpen,
    queryFn: () => request<Teacher[]>(`/api/v1/teachers?limit=100&isActive=true&search=${encodeURIComponent(teacherSearch)}`),
  });
  const mutation = useMutation({
    mutationFn: () => request<DutyEvent>(editingId ? `/api/v1/settings/duty-events/${editingId}` : "/api/v1/settings/duty-events", {
      method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, startsAt: new Date(`${form.startsAt}:00+07:00`).toISOString(), endsAt: new Date(`${form.endsAt}:00+07:00`).toISOString(), notes: form.notes.trim() || null }),
    }),
    onSuccess: () => {
      setFormOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["duty-events-manager"] });
      void queryClient.invalidateQueries({ queryKey: ["duty-events-dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
  });
  function openForm(event?: DutyEvent) {
    mutation.reset(); setFormError(null); setTeacherSearch(""); setEditingId(event?.id ?? null);
    setForm(event ? {
      title: event.title, area: event.area, startsAt: toJakartaInput(event.startsAt), endsAt: toJakartaInput(event.endsAt),
      status: event.status, notes: event.notes ?? "", teacherIds: event.assignments?.map((item) => item.teacherId) ?? [],
    } : emptyForm);
    setFormOpen(true);
  }
  const events = eventsQuery.data ?? [];

  return <AppShell breadcrumbs={[{ label: "Sistem" }, { label: "Event Piket" }]}>
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeroHeader
        icon={CalendarClock}
        eyebrow="Penugasan Piket"
        title="Event Piket"
        description="Jadwalkan tugas guru, tentukan area, dan batasi waktu akses piket."
        accentTone="amber"
        actions={
          canManage ? (
            <button type="button" onClick={() => openForm()} className="btn-primary">
              <Plus className="size-4" /> Buat event
            </button>
          ) : undefined
        }
      />
      {sessionLoading ? <p role="status">Memuat akses…</p> : !canManage ? <ErrorBanner title="Akses terbatas" message="Penjadwalan piket dikelola Wakil Kepala Sekolah atau Admin." /> : <>
        <div className="school-agenda rounded-xl border px-5 py-4"><p className="font-semibold">Panduan pengelola</p><p className="mt-1 text-sm text-[var(--agenda-muted)]">Semua waktu menggunakan WIB. Event berstatus Aktif membuka akses hanya selama rentang jadwalnya. Batalkan event untuk menghentikan akses sebelum waktunya.</p></div>
        {formOpen && <section aria-labelledby="duty-form-title" className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <h2 id="duty-form-title" className="text-xl font-bold">{editingId ? "Ubah event dan penugasan" : "Event piket baru"}</h2>
          <form className="mt-4 space-y-4" onSubmit={(event) => {
            event.preventDefault(); setFormError(null);
            if (!form.teacherIds.length) { setFormError("Pilih minimal satu guru yang bertugas."); return; }
            if (form.endsAt <= form.startsAt) { setFormError("Waktu selesai harus setelah waktu mulai."); return; }
            mutation.mutate();
          }}>
            <fieldset disabled={mutation.isPending} className="space-y-4 disabled:opacity-60">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium">Nama event<input required minLength={3} maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={fieldClass} /></label>
                <label className="text-sm font-medium">Area tugas<input required minLength={2} maxLength={160} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className={fieldClass} /></label>
                <label className="text-sm font-medium">Mulai (WIB)<input required type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className={fieldClass} /></label>
                <label className="text-sm font-medium">Selesai (WIB)<input required type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className={fieldClass} /></label>
                <label className="text-sm font-medium">Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={fieldClass}>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              </div>
              <fieldset className="rounded-lg border border-[var(--border-default)] p-4">
                <legend className="px-1 text-sm font-semibold">Guru bertugas ({form.teacherIds.length} dipilih)</legend>
                <label className="text-sm">Cari guru<input type="search" value={teacherSearch} onChange={(e) => setTeacherSearch(e.target.value)} className={fieldClass} placeholder="Nama atau identitas guru" /></label>
                {teachersQuery.isError ? <ErrorBanner message={teachersQuery.error.message} onRetry={() => void teachersQuery.refetch()} /> : teachersQuery.isLoading ? <p role="status" className="mt-3 text-sm">Memuat guru…</p> : <div className="mt-3 max-h-56 overflow-y-auto">{(teachersQuery.data ?? []).filter((teacher) => teacher.user?.roleCode === "GURU" && teacher.user.isActive).map((teacher) => <label key={teacher.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-[var(--border-default)] text-sm"><input type="checkbox" checked={form.teacherIds.includes(teacher.id)} onChange={(e) => setForm({ ...form, teacherIds: e.target.checked ? [...form.teacherIds, teacher.id] : form.teacherIds.filter((id) => id !== teacher.id) })} />{teacher.fullName}</label>)}</div>}
                <p className="mt-2 text-xs text-[var(--text-secondary)]">Cari lagi untuk menambah guru lain; pilihan sebelumnya tetap tersimpan. Maksimal 20 guru.</p>
              </fieldset>
              <label className="block text-sm font-medium">Instruksi tugas<textarea maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${fieldClass} min-h-24 py-3`} /></label>
              {(formError || mutation.isError) && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{formError ?? mutation.error?.message}</p>}
              <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setFormOpen(false)} className="min-h-11 rounded-lg border px-4 text-sm">Batal</button><button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-foreground)]">{mutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />} Simpan event</button></div>
            </fieldset>
          </form>
        </section>}
        {eventsQuery.isLoading ? <p role="status">Memuat event…</p> : eventsQuery.isError ? <ErrorBanner message={eventsQuery.error.message} onRetry={() => void eventsQuery.refetch()} /> : !events.length ? <EmptyState icon={<CalendarClock />} title="Belum ada event piket" description="Buat event dan pilih guru untuk mulai menjadwalkan tugas." /> : <ul className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">{events.map((event) => <li key={event.id} className="flex flex-wrap items-start justify-between gap-4 p-5"><div className="min-w-0"><h2 className="font-semibold">{event.title}</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{event.area}</p><p className="mt-1 text-sm text-[var(--text-secondary)]">{dateFormat.format(new Date(event.startsAt))} — {dateFormat.format(new Date(event.endsAt))} WIB</p><p className="mt-2 text-sm">{event.assignments?.map((item) => item.teacher?.fullName ?? "Guru").join(", ")}</p></div><div className="flex items-center gap-3"><span className="text-sm font-semibold">{statuses[event.status]}</span><button type="button" onClick={() => openForm(event)} className="min-h-11 rounded-lg border px-3 text-sm font-medium">Kelola</button></div></li>)}</ul>}
      </>}
    </div>
  </AppShell>;
}
