# UI/UX & Design System — EduCore Suite

## 1. Visual Identity & Color System
EduCore Suite uses a clean, high-trust **Modern Academic SaaS** aesthetic (inspired by Linear, Vercel, and Stripe) with **Light/Dark mode** and **5 selectable Accent Themes** via CSS variables (`data-accent="..."` + `.dark` on `<html>`).

### 1.1 Neutral Surface Tokens
| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F8FAFC` (Slate 50) | `#090D16` | Main app background |
| `--bg-surface` | `#FFFFFF` | `#111827` | Cards, modals, tables |
| `--bg-subtle` | `#F1F5F9` (Slate 100) | `#1E293B` | Hover rows, secondary pills |
| `--border-default` | `#E2E8F0` (Slate 200) | `#1F2937` | Card & input borders |
| `--text-primary` | `#0F172A` (Slate 900) | `#F8FAFC` | Headings, primary data |
| `--text-secondary` | `#475569` (Slate 600) | `#94A3B8` | Labels, metadata |

### 1.2 Five Selectable Accent Themes
| Theme Key | Name | Primary (`--accent`) | Hover (`--accent-hover`) | Soft Tint (`--accent-soft`) |
| :--- | :--- | :--- | :--- | :--- |
| `indigo` *(Default)* | EduCore Indigo | `#4F46E5` | `#4338CA` | `rgba(79, 70, 229, 0.12)` |
| `emerald` | Scholar Emerald | `#059669` | `#047857` | `rgba(5, 150, 105, 0.12)` |
| `sky` | Campus Sky | `#0284C7` | `#0369A1` | `rgba(2, 132, 199, 0.12)` |
| `amber` | Warm Amber | `#D97706` | `#B45309` | `rgba(217, 119, 6, 0.12)` |
| `rose` | Crimson Rose | `#E11D48` | `#BE123C` | `rgba(225, 29, 72, 0.12)` |

### 1.3 Semantic Status Colors
- **Success / Hadir / Prestasi / Teladan**: `#10B981` (Emerald 500)
- **Warning / Izin / Pending / SP 1**: `#F59E0B` (Amber 500)
- **Info / Sakit / Published**: `#0EA5E9` (Sky 500)
- **Danger / Alpha / Pelanggaran / SP 2 & SP 3**: `#EF4444` (Red 500)

---

## 2. Typography & Spacing
- **Headings / Display**: `Plus Jakarta Sans` (`600`, `700`), tight tracking (`-0.02em`).
- **Body / UI**: `Inter` (`400`, `500`, `600`), base `14px` (`0.875rem`), line-height `1.5`.
- **Monospace (NIS, NIP, Scores, Codes, Timestamps)**: `JetBrains Mono` (`tabular-nums`).
- **Spacing Scale**: `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 48px`).
- **Border Radius**: Cards `12px` (`rounded-xl`), Buttons/Inputs `8px` (`rounded-lg`), Badges `9999px` (`rounded-full`).

---

## 3. Application Shell & Navigation

### 3.1 Unified SSO Login Page (`/login`)
- **Layout**: Centered split-card (`max-w-4xl`) — Left: EduCore Suite brand panel + school motto + live theme/mode switcher; Right: Role Selector pills (`Siswa`, `Guru`, `Staf TU/TAS`, `Guru Piket`, `Pembina Eskul`, `Admin`), dynamic Identifier input (`NIS` vs `NIP/NUPTK/Username`), Password input with eye toggle, and "Sign In" primary button.

### 3.2 Authenticated Dashboard Shell (`AppShell`)
- **Sidebar (`260px` expanded / `72px` collapsed on desktop; slide-over drawer on mobile)**:
  - Top: School Logo + EduCore Suite badge + Active Semester pill (`2025/2026 • Ganjil`).
  - Grouped Navigation (filtered dynamically by user's `RolePermission`):
    - **Overview**: Dashboard
    - **Akademik & Kesiswaan**: Data Siswa, Data Guru & Staf, E-Poin, Absensi Digital, CBT / Ujian, E-Jurnal, E-Rapor
    - **Administrasi & Kampus**: E-Surat, Buku Induk
    - **Sistem**: Notifikasi & Pengumuman, Laporan & Export, Manajemen User & Role, Pengaturan
- **Topbar (`64px` sticky)**:
  - Left: Mobile menu trigger + Breadcrumbs (`Module / Subpage`).
  - Right: Global Quick Search (`Ctrl+K`), Theme/Accent Switcher popover, Notification Bell (with unread badge), User Avatar & Role dropdown (Profile, Logout).

---

## 4. Core Page Layouts & Components

### 4.1 Student Dashboard (`/`)
1. **Hero Status Row**:
   - **E-Poin Progress Card**: Horizontal segmented gauge from `-100` to `+100` with current `netScore` marker, Guidance Tier badge (`TELADAN` / `NORMAL` / `SP 1..3`), and **Daily Discipline Tip** banner.
   - **Semester Attendance Card**: Semester 1 / Semester 2 toggle pills, Donut/Bar breakdown (`Hadir`, `Izin`, `Sakit`, `Alpha`), and attendance percentage.
2. **KPI Summary Strip**: `Total Poin`, `Prestasi (+)`, `Pelanggaran (-)`, `Ujian CBT Mendatang`.
3. **Lower Grid (2-column on desktop)**:
   - Left: **Recent Activity Feed** (filterable by `Semua`, `Prestasi`, `Pelanggaran`, `Absensi`).
   - Right: **Category Browser** (tabs: `Kategori Prestasi` & `Kategori Pelanggaran` with point weight badges) + **Pinned Announcements**.

### 4.2 Data Tables (`DataTable`)
- Toolbar: Search input (debounced `300ms`), facet filter dropdowns (`Kelas`, `Status`, `Semester`), Column visibility toggle, Primary CTA (`+ Tambah` / `Export`).
- Table: Sticky header, sortable columns, `tabular-nums` for numbers, row action menu (`...`), and footer pagination (`10 / 20 / 50` rows per page).

### 4.3 Forms & Modals
- **Create/Edit**: Slide-over `Sheet` (for complex entities like Student/Exam) or centered `Dialog` (for quick E-Poin entry or approval).
- **Validation**: Inline field-level error messages powered by `react-hook-form` + `zodResolver`.
- **Destructive Actions**: Confirmation `AlertDialog` requiring explicit confirmation before soft-delete or Exam submission.

---

## 5. Responsive Breakpoints & Component States

### 5.1 Breakpoints
- **Mobile (`< 768px`)**: Single-column cards, collapsible drawer sidebar, tables convert to compact stacked cards or horizontal-scroll with pinned first column.
- **Tablet (`768px – 1279px`)**: 2-column KPI grid, collapsed icon-only sidebar by default.
- **Desktop (`>= 1280px`)**: Expanded `260px` sidebar, 3–4 column KPI grids, side-by-side detail panels.

### 5.2 Mandatory Component States
Every data-driven view MUST implement all 4 states:
1. **Loading**: Skeleton loaders matching exact card/table row dimensions (no generic full-screen spinners).
2. **Empty**: Centered illustration/icon, clear message (*"Belum ada catatan pelanggaran"*), and optional primary CTA.
3. **Error**: Inline alert banner with error message and `"Coba Lagi"` retry button.
4. **Success**: Non-blocking Toast notification (top-right, auto-dismiss `4s`) for mutations (`POST`/`PATCH`/`DELETE`).
