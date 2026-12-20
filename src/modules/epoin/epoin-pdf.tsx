import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { GuidanceTier, PointType, SanctionStatus } from "@/lib/enums";

export interface EpoinSummaryPdfProps {
  schoolName: string;
  schoolAddress?: string | null;
  academicYearName?: string | null;
  printedAt: string;
  student: {
    fullName: string;
    nis: string;
    className: string | null;
  };
  netScore: number;
  guidanceTier: GuidanceTier;
  achievementTotal: number;
  violationTotal: number;
  activeSanctions: Array<{
    id: string;
    tier: GuidanceTier;
    netScoreAtTrigger: number;
    status: SanctionStatus;
    guidanceNotes?: string | null;
    createdAt: string;
  }>;
  records: Array<{
    id: string;
    occurredAt: string;
    type: PointType;
    pointsSnapshot: number;
    categoryCode: string;
    categoryName: string;
    notes?: string | null;
    recordedByName: string;
  }>;
}

const TIER_LABEL: Record<GuidanceTier, string> = {
  TELADAN: "TELADAN",
  NORMAL: "NORMAL",
  SP_1: "SP 1 (Peringatan Tahap 1)",
  SP_2: "SP 2 (Peringatan Tahap 2)",
  SP_3: "SP 3 (Pembinaan Khusus)",
};

const SANCTION_STATUS_LABEL: Record<SanctionStatus, string> = {
  OPEN: "Terbuka",
  IN_GUIDANCE: "Dalam Pembinaan",
  RESOLVED: "Selesai",
};

function formatDateId(dateInput: string): string {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return dateInput;
  }
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatSignedScore(score: number): string {
  return score > 0 ? `+${score}` : String(score);
}

const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontSize: 10,
    fontFamily: "Helvetica",
    color: "#1e293b",
  },
  header: {
    borderBottomWidth: 2,
    borderBottomColor: "#0f172a",
    paddingBottom: 10,
    marginBottom: 14,
  },
  schoolTitle: {
    fontSize: 15,
    fontWeight: "bold",
    textTransform: "uppercase",
    color: "#0f172a",
  },
  schoolSub: {
    fontSize: 9,
    color: "#475569",
    marginTop: 2,
  },
  docTitle: {
    fontSize: 13,
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: 12,
    textTransform: "uppercase",
    color: "#0f172a",
  },
  metaGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
    padding: 10,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 4,
  },
  metaCol: {
    width: "48%",
  },
  metaRow: {
    flexDirection: "row",
    marginBottom: 4,
  },
  metaLabel: {
    width: 85,
    color: "#64748b",
  },
  metaValue: {
    flex: 1,
    fontWeight: "bold",
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "bold",
    marginTop: 8,
    marginBottom: 6,
    color: "#0f172a",
  },
  summaryGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  summaryCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 4,
    padding: 8,
    backgroundColor: "#ffffff",
  },
  summaryCardLabel: {
    fontSize: 8,
    color: "#64748b",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  summaryCardValue: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#0f172a",
  },
  summaryCardSub: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
  sanctionBox: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 4,
    padding: 8,
    marginBottom: 12,
    backgroundColor: "#f8fafc",
  },
  sanctionItem: {
    marginBottom: 4,
  },
  table: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    marginBottom: 14,
  },
  tableRowHeader: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderBottomWidth: 1,
    borderBottomColor: "#cbd5e1",
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontWeight: "bold",
    fontSize: 9,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    paddingVertical: 5,
    paddingHorizontal: 8,
    fontSize: 9,
  },
  colNo: { width: 24 },
  colDate: { width: 68 },
  colType: { width: 68 },
  colCategory: { flex: 1, paddingRight: 6 },
  colPoints: { width: 45, textAlign: "right", fontWeight: "bold" },
  colRecorder: { width: 95, paddingLeft: 6 },
  noteText: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
  signatureRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 18,
  },
  signatureBox: {
    width: "42%",
    textAlign: "center",
  },
  signatureLine: {
    marginTop: 42,
    borderTopWidth: 1,
    borderTopColor: "#334155",
    paddingTop: 4,
    fontWeight: "bold",
  },
});

export function EpoinSummaryPdfDocument(props: EpoinSummaryPdfProps) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.schoolTitle}>{props.schoolName}</Text>
          {props.schoolAddress ? (
            <Text style={styles.schoolSub}>{props.schoolAddress}</Text>
          ) : null}
        </View>

        <Text style={styles.docTitle}>
          Rapor Poin Ringkas — {props.schoolName}
        </Text>

        <View style={styles.metaGrid}>
          <View style={styles.metaCol}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Nama Siswa</Text>
              <Text style={styles.metaValue}>: {props.student.fullName}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>NIS</Text>
              <Text style={styles.metaValue}>: {props.student.nis}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Kelas</Text>
              <Text style={styles.metaValue}>
                : {props.student.className ?? "-"}
              </Text>
            </View>
          </View>
          <View style={styles.metaCol}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Tahun Ajaran</Text>
              <Text style={styles.metaValue}>
                : {props.academicYearName ?? "Aktif"}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Tanggal Cetak</Text>
              <Text style={styles.metaValue}>
                : {formatDateId(props.printedAt)}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Status Pembinaan</Text>
              <Text style={styles.metaValue}>
                : {TIER_LABEL[props.guidanceTier]}
              </Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionTitle}>A. Ringkasan Skor E-Poin</Text>
        <View style={styles.summaryGrid}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryCardLabel}>Skor Bersih</Text>
            <Text style={styles.summaryCardValue}>
              {formatSignedScore(props.netScore)}
            </Text>
            <Text style={styles.summaryCardSub}>Skala -100 s.d. +100</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryCardLabel}>Tingkat Pembinaan</Text>
            <Text style={styles.summaryCardValue}>{props.guidanceTier.replace("_", " ")}</Text>
            <Text style={styles.summaryCardSub}>{TIER_LABEL[props.guidanceTier]}</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryCardLabel}>Total Prestasi</Text>
            <Text style={styles.summaryCardValue}>+{props.achievementTotal}</Text>
            <Text style={styles.summaryCardSub}>Poin disetujui</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryCardLabel}>Total Pelanggaran</Text>
            <Text style={styles.summaryCardValue}>-{props.violationTotal}</Text>
            <Text style={styles.summaryCardSub}>Poin disetujui</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>B. Status Kasus Sanksi (SP) Aktif</Text>
        <View style={styles.sanctionBox}>
          {props.activeSanctions.length === 0 ? (
            <Text>Tidak ada kasus sanksi (SP) aktif saat ini.</Text>
          ) : (
            props.activeSanctions.map((sc, idx) => (
              <View
                key={sc.id}
                style={
                  idx < props.activeSanctions.length - 1
                    ? styles.sanctionItem
                    : undefined
                }
              >
                <Text>
                  • {sc.tier.replace("_", " ")} — Status:{" "}
                  {SANCTION_STATUS_LABEL[sc.status]} (Skor Pemicu:{" "}
                  {sc.netScoreAtTrigger}, Tanggal: {formatDateId(sc.createdAt)})
                </Text>
                {sc.guidanceNotes ? (
                  <Text style={styles.noteText}>
                    Catatan Pembinaan: {sc.guidanceNotes}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </View>

        <Text style={styles.sectionTitle}>
          C. Riwayat Catatan Poin Disetujui ({props.records.length} catatan)
        </Text>
        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={styles.colNo}>No</Text>
            <Text style={styles.colDate}>Tanggal</Text>
            <Text style={styles.colType}>Jenis</Text>
            <Text style={styles.colCategory}>Kategori & Catatan</Text>
            <Text style={styles.colPoints}>Poin</Text>
            <Text style={styles.colRecorder}>Pencatat</Text>
          </View>
          {props.records.length === 0 ? (
            <View style={styles.tableRow}>
              <Text>Belum ada catatan poin yang disetujui.</Text>
            </View>
          ) : (
            props.records.map((rec, idx) => (
              <View key={rec.id} style={styles.tableRow}>
                <Text style={styles.colNo}>{idx + 1}</Text>
                <Text style={styles.colDate}>{formatDateId(rec.occurredAt)}</Text>
                <Text style={styles.colType}>
                  {rec.type === "ACHIEVEMENT" ? "Prestasi" : "Pelanggaran"}
                </Text>
                <View style={styles.colCategory}>
                  <Text>
                    [{rec.categoryCode}] {rec.categoryName}
                  </Text>
                  {rec.notes ? (
                    <Text style={styles.noteText}>{rec.notes}</Text>
                  ) : null}
                </View>
                <Text style={styles.colPoints}>
                  {rec.type === "ACHIEVEMENT" ? "+" : "-"}
                  {rec.pointsSnapshot}
                </Text>
                <Text style={styles.colRecorder}>{rec.recordedByName}</Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.signatureRow}>
          <View style={styles.signatureBox}>
            <Text>Orang Tua / Wali Siswa</Text>
            <Text style={styles.signatureLine}>( ........................................ )</Text>
          </View>
          <View style={styles.signatureBox}>
            <Text>Wakil Kepala Sekolah / Kesiswaan</Text>
            <Text style={styles.signatureLine}>( ........................................ )</Text>
          </View>
        </View>
      </Page>
    </Document>
  );
}
