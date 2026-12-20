import React from "react";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

export interface ReportCardPdfProps {
  schoolName: string;
  schoolAddress?: string | null;
  principalName?: string | null;
  principalNip?: string | null;
  studentName: string;
  nis: string;
  nisn?: string | null;
  className: string;
  majorName: string;
  semesterName: string;
  academicYearName: string;
  averageScore: number;
  subjectRows: Array<{
    subjectCode: string;
    subjectName: string;
    averageScore: number;
    predicate: string;
    teacherNote?: string | null;
  }>;
  attendanceSummary: {
    hadir: number;
    sakit: number;
    izin: number;
    alpha: number;
  };
  epoinSummary: {
    violationPoints: number;
    achievementPoints: number;
    netPoints: number;
  };
  homeroomTeacherName?: string | null;
  homeroomNotes?: string | null;
  publishedAt?: string | null;
  templateHeaderTitle?: string | null;
  templateFooterNote?: string | null;
  principalSignatureDataUri?: string | null;
  schoolStampDataUri?: string | null;
  homeroomSignatureDataUri?: string | null;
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
  },
  metaGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
    padding: 10,
    backgroundColor: "#f8fafc",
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
    marginTop: 10,
    marginBottom: 6,
    color: "#0f172a",
  },
  table: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    marginBottom: 12,
  },
  tableRowHeader: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderBottomWidth: 1,
    borderBottomColor: "#cbd5e1",
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontWeight: "bold",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  colNo: { width: 28 },
  colCode: { width: 65 },
  colName: { flex: 1 },
  colScore: { width: 65, textAlign: "right" },
  colPred: { width: 55, textAlign: "center" },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
  },
  summaryBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    padding: 8,
    borderRadius: 4,
  },
  notesBox: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    padding: 10,
    borderRadius: 4,
    minHeight: 45,
    marginBottom: 18,
  },
  signatureRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 18,
  },
  signatureBox: {
    width: "44%",
    textAlign: "center",
    alignItems: "center",
  },
  signatureMediaSlot: {
    height: 44,
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  signatureImg: {
    width: 96,
    height: 40,
    objectFit: "contain",
  },
  stampImg: {
    width: 46,
    height: 46,
    objectFit: "contain",
    opacity: 0.88,
  },
  signatureLine: {
    marginTop: 4,
    width: "100%",
    borderTopWidth: 1,
    borderTopColor: "#334155",
    paddingTop: 4,
    fontWeight: "bold",
  },
  teacherNoteText: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
  footerNote: {
    marginTop: 14,
    fontSize: 8,
    color: "#64748b",
    textAlign: "center",
  },
});

export function ReportCardPdfDocument(props: ReportCardPdfProps) {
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
          {props.templateHeaderTitle || "Laporan Hasil Belajar Siswa (E-Rapor)"}
        </Text>

        <View style={styles.metaGrid}>
          <View style={styles.metaCol}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Nama Siswa</Text>
              <Text style={styles.metaValue}>: {props.studentName}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>NIS / NISN</Text>
              <Text style={styles.metaValue}>
                : {props.nis} {props.nisn ? `/ ${props.nisn}` : ""}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Jurusan</Text>
              <Text style={styles.metaValue}>: {props.majorName}</Text>
            </View>
          </View>
          <View style={styles.metaCol}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Kelas</Text>
              <Text style={styles.metaValue}>: {props.className}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Semester</Text>
              <Text style={styles.metaValue}>: {props.semesterName}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Tahun Ajaran</Text>
              <Text style={styles.metaValue}>: {props.academicYearName}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionTitle}>A. Capaian Nilai Akademik</Text>
        <View style={styles.table}>
          <View style={styles.tableRowHeader}>
            <Text style={styles.colNo}>No</Text>
            <Text style={styles.colCode}>Kode</Text>
            <Text style={styles.colName}>Mata Pelajaran</Text>
            <Text style={styles.colScore}>Nilai Akhir</Text>
            <Text style={styles.colPred}>Predikat</Text>
          </View>
          {props.subjectRows.length === 0 ? (
            <View style={styles.tableRow}>
              <Text>Belum ada nilai mata pelajaran.</Text>
            </View>
          ) : (
            props.subjectRows.map((row, idx) => (
              <View key={row.subjectCode + idx} style={styles.tableRow}>
                <Text style={styles.colNo}>{idx + 1}</Text>
                <Text style={styles.colCode}>{row.subjectCode}</Text>
                <View style={styles.colName}>
                  <Text>{row.subjectName}</Text>
                  {row.teacherNote ? (
                    <Text style={styles.teacherNoteText}>
                      Catatan Mapel: {row.teacherNote}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.colScore}>{row.averageScore.toFixed(2)}</Text>
                <Text style={styles.colPred}>{row.predicate}</Text>
              </View>
            ))
          )}
          <View style={styles.tableRowHeader}>
            <Text style={styles.colNo}></Text>
            <Text style={styles.colCode}></Text>
            <Text style={styles.colName}>Rata-Rata Keseluruhan</Text>
            <Text style={styles.colScore}>{props.averageScore.toFixed(2)}</Text>
            <Text style={styles.colPred}></Text>
          </View>
        </View>

        <View style={styles.summaryRow}>
          <View style={styles.summaryBox}>
            <Text style={styles.sectionTitle}>B. Ringkasan Kehadiran</Text>
            <Text>Hadir : {props.attendanceSummary.hadir} hari</Text>
            <Text>Sakit : {props.attendanceSummary.sakit} hari</Text>
            <Text>Izin  : {props.attendanceSummary.izin} hari</Text>
            <Text>Alpha : {props.attendanceSummary.alpha} hari</Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={styles.sectionTitle}>C. Ringkasan E-Poin</Text>
            <Text>Poin Pelanggaran : {props.epoinSummary.violationPoints}</Text>
            <Text>Poin Prestasi    : {props.epoinSummary.achievementPoints}</Text>
            <Text>Poin Bersih      : {props.epoinSummary.netPoints}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>D. Catatan Wali Kelas</Text>
        <View style={styles.notesBox}>
          <Text>
            {props.homeroomNotes || "Pertahankan prestasi dan kedisiplinan."}
          </Text>
        </View>

        <View style={styles.signatureRow}>
          <View style={styles.signatureBox}>
            <Text>Mengetahui, Kepala Sekolah</Text>
            <View style={styles.signatureMediaSlot}>
              {props.schoolStampDataUri ? (
                /* eslint-disable-next-line jsx-a11y/alt-text */
                <Image src={props.schoolStampDataUri} style={styles.stampImg} />
              ) : null}
              {props.principalSignatureDataUri ? (
                /* eslint-disable-next-line jsx-a11y/alt-text */
                <Image src={props.principalSignatureDataUri} style={styles.signatureImg} />
              ) : null}
            </View>
            <Text style={styles.signatureLine}>
              {props.principalName || "Kepala Sekolah"}
            </Text>
            {props.principalNip ? <Text>NIP. {props.principalNip}</Text> : null}
          </View>
          <View style={styles.signatureBox}>
            <Text>Wali Kelas</Text>
            <View style={styles.signatureMediaSlot}>
              {props.homeroomSignatureDataUri ? (
                /* eslint-disable-next-line jsx-a11y/alt-text */
                <Image src={props.homeroomSignatureDataUri} style={styles.signatureImg} />
              ) : null}
            </View>
            <Text style={styles.signatureLine}>
              {props.homeroomTeacherName || "Wali Kelas"}
            </Text>
          </View>
        </View>
        {props.templateFooterNote ? (
          <Text style={styles.footerNote}>{props.templateFooterNote}</Text>
        ) : null}
      </Page>
    </Document>
  );
}
