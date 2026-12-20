import React from "react";
import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { supabaseAdmin } from "@/lib/db";

export interface PdfSchoolHeader {
  schoolName: string;
  npsn?: string | null;
  address?: string | null;
  phone?: string | null;
  headmasterName?: string | null;
  headmasterNip?: string | null;
}

export interface PdfMetadataItem {
  label: string;
  value: string;
}

export interface PdfStatCard {
  label: string;
  value: string | number;
  tone?: "default" | "success" | "danger" | "warning";
}

export interface PdfTableColumn {
  key: string;
  label: string;
  widthPercent: number;
  align?: "left" | "center" | "right";
}

export interface PdfTableSection {
  title?: string;
  emptyMessage?: string;
  columns: PdfTableColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
}

export interface StructuredPdfReportInput {
  school?: PdfSchoolHeader;
  title: string;
  subtitle?: string;
  printedBy?: string;
  printedAt?: string;
  orientation?: "portrait" | "landscape";
  metadata?: PdfMetadataItem[];
  stats?: PdfStatCard[];
  sections: PdfTableSection[];
  footerNote?: string;
  includeSignature?: boolean;
}

export async function fetchSchoolPdfHeader(): Promise<PdfSchoolHeader> {
  const { data, error } = await supabaseAdmin
    .from("SchoolSetting")
    .select("schoolName, npsn, address, phone, principalName, principalNip")
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return {
    schoolName: data?.schoolName ?? "SMK Nusantara Jakarta",
    npsn: data?.npsn ?? null,
    address: data?.address ?? null,
    phone: data?.phone ?? null,
    headmasterName: data?.principalName ?? null,
    headmasterNip: data?.principalNip ?? null,
  };
}

export function formatPdfDateId(input?: string | Date | null): string {
  if (!input) return "-";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return String(input);
  }
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 28,
    paddingBottom: 36,
    paddingHorizontal: 28,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: "#1e293b",
  },
  topAccentBar: {
    height: 4,
    backgroundColor: "#1e3a8a",
    marginBottom: 10,
    borderRadius: 2,
  },
  header: {
    borderBottomWidth: 2,
    borderBottomColor: "#0f172a",
    paddingBottom: 10,
    marginBottom: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  headerDividerThin: {
    height: 0.75,
    backgroundColor: "#cbd5e1",
    marginTop: -10,
    marginBottom: 12,
  },
  schoolTitle: {
    fontSize: 13.5,
    fontWeight: "bold",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: "#0f172a",
  },
  schoolSub: {
    fontSize: 8.2,
    color: "#475569",
    marginTop: 2,
  },
  brandPill: {
    borderWidth: 1,
    borderColor: "#bfdbfe",
    backgroundColor: "#eff6ff",
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  brandBadge: {
    fontSize: 7.5,
    color: "#1e3a8a",
    fontWeight: "bold",
    textTransform: "uppercase",
  },
  titleBlock: {
    marginBottom: 10,
    borderLeftWidth: 3,
    borderLeftColor: "#1e3a8a",
    paddingLeft: 8,
  },
  docTitle: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#0f172a",
  },
  docSubtitle: {
    fontSize: 8.5,
    color: "#475569",
    marginTop: 2,
  },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 4,
    paddingVertical: 7,
    paddingHorizontal: 9,
    marginBottom: 10,
    backgroundColor: "#f8fafc",
  },
  metaCell: {
    width: "50%",
    marginBottom: 4,
    paddingRight: 8,
  },
  metaLabel: {
    fontSize: 7.5,
    color: "#64748b",
  },
  metaValue: {
    fontSize: 9,
    fontWeight: "bold",
    color: "#0f172a",
    marginTop: 1,
  },
  statsRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 12,
  },
  statBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderLeftWidth: 3,
    borderLeftColor: "#1e3a8a",
    borderRadius: 4,
    padding: 7,
    backgroundColor: "#ffffff",
  },
  statLabel: {
    fontSize: 7.5,
    color: "#64748b",
  },
  statValue: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#0f172a",
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: "bold",
    color: "#0f172a",
    marginTop: 6,
    marginBottom: 5,
  },
  table: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 3,
    marginBottom: 10,
  },
  tableHead: {
    flexDirection: "row",
    backgroundColor: "#0f172a",
    color: "#ffffff",
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  tableHeadText: {
    fontSize: 8,
    fontWeight: "bold",
    color: "#ffffff",
  },
  tableRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingVertical: 4.5,
    paddingHorizontal: 6,
  },
  tableRowAlt: {
    backgroundColor: "#f8fafc",
  },
  cellText: {
    fontSize: 8,
    color: "#1e293b",
  },
  emptyBox: {
    padding: 10,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 3,
    backgroundColor: "#f8fafc",
    marginBottom: 10,
  },
  emptyText: {
    fontSize: 8.5,
    color: "#64748b",
  },
  signatureBlock: {
    marginTop: 16,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  signatureBox: {
    width: 190,
    alignItems: "center",
  },
  signatureLine: {
    marginTop: 38,
    borderTopWidth: 1,
    borderTopColor: "#334155",
    width: 165,
    paddingTop: 3,
    textAlign: "center",
    fontSize: 8.5,
    fontWeight: "bold",
  },
  footer: {
    position: "absolute",
    bottom: 14,
    left: 28,
    right: 28,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#64748b",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingTop: 5,
  },
});

const STAT_TONE_COLOR: Record<NonNullable<PdfStatCard["tone"]>, string> = {
  default: "#0f172a",
  success: "#047857",
  danger: "#b91c1c",
  warning: "#b45309",
};

function StructuredReportDocument({
  school,
  title,
  subtitle,
  printedBy,
  printedAt,
  orientation = "portrait",
  metadata,
  stats,
  sections,
  footerNote,
  includeSignature,
}: StructuredPdfReportInput & { school: PdfSchoolHeader }) {
  const printedDateLabel = formatPdfDateId(printedAt ?? new Date());

  return (
    <Document title={title}>
      <Page size="A4" orientation={orientation} style={styles.page}>
        <View style={styles.topAccentBar} />
        <View style={styles.header}>
          <View style={{ maxWidth: "74%" }}>
            <Text style={styles.schoolTitle}>{school.schoolName}</Text>
            {school.address ? (
              <Text style={styles.schoolSub}>{school.address}</Text>
            ) : null}
            {school.npsn || school.phone ? (
              <Text style={styles.schoolSub}>
                {[
                  school.npsn ? `NPSN: ${school.npsn}` : null,
                  school.phone ? `Telp: ${school.phone}` : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </Text>
            ) : null}
          </View>
          <View style={styles.brandPill}>
            <Text style={styles.brandBadge}>EduCore-Suite • Dokumen Resmi</Text>
          </View>
        </View>
        <View style={styles.headerDividerThin} />

        <View style={styles.titleBlock}>
          <Text style={styles.docTitle}>{title}</Text>
          {subtitle ? <Text style={styles.docSubtitle}>{subtitle}</Text> : null}
        </View>

        {metadata && metadata.length > 0 ? (
          <View style={styles.metaGrid}>
            {metadata.map((item, idx) => (
              <View key={`${item.label}-${idx}`} style={styles.metaCell}>
                <Text style={styles.metaLabel}>{item.label}</Text>
                <Text style={styles.metaValue}>{item.value || "-"}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {stats && stats.length > 0 ? (
          <View style={styles.statsRow}>
            {stats.map((st, idx) => (
              <View key={`${st.label}-${idx}`} style={styles.statBox}>
                <Text style={styles.statLabel}>{st.label}</Text>
                <Text
                  style={[
                    styles.statValue,
                    { color: STAT_TONE_COLOR[st.tone ?? "default"] },
                  ]}
                >
                  {String(st.value)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {sections.map((section, sIdx) => (
          <View key={`sec-${sIdx}`}>
            {section.title ? (
              <Text style={styles.sectionTitle}>{section.title}</Text>
            ) : null}

            {section.rows.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  {section.emptyMessage ?? "Tidak ada data untuk ditampilkan."}
                </Text>
              </View>
            ) : (
              <View style={styles.table}>
                <View style={styles.tableHead}>
                  {section.columns.map((col) => (
                    <View
                      key={col.key}
                      style={{
                        width: `${col.widthPercent}%`,
                        paddingRight: 4,
                      }}
                    >
                      <Text
                        style={[
                          styles.tableHeadText,
                          { textAlign: col.align ?? "left" },
                        ]}
                      >
                        {col.label}
                      </Text>
                    </View>
                  ))}
                </View>

                {section.rows.map((row, rIdx) => (
                  <View
                    key={`row-${rIdx}`}
                    wrap={false}
                    style={[
                      styles.tableRow,
                      rIdx % 2 === 1 ? styles.tableRowAlt : {},
                    ]}
                  >
                    {section.columns.map((col) => {
                      const rawVal = row[col.key];
                      const displayVal =
                        rawVal === null || rawVal === undefined || rawVal === ""
                          ? "-"
                          : String(rawVal);
                      return (
                        <View
                          key={`${rIdx}-${col.key}`}
                          style={{
                            width: `${col.widthPercent}%`,
                            paddingRight: 4,
                          }}
                        >
                          <Text
                            style={[
                              styles.cellText,
                              { textAlign: col.align ?? "left" },
                            ]}
                          >
                            {displayVal}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}
          </View>
        ))}

        {includeSignature && school.headmasterName ? (
          <View style={styles.signatureBlock} wrap={false}>
            <View style={styles.signatureBox}>
              <Text style={{ fontSize: 8.5, color: "#475569" }}>
                Jakarta, {printedDateLabel}
              </Text>
              <Text style={{ fontSize: 8.5, color: "#0f172a", marginTop: 2 }}>
                Kepala {school.schoolName}
              </Text>
              <Text style={styles.signatureLine}>{school.headmasterName}</Text>
              {school.headmasterNip ? (
                <Text style={{ fontSize: 7.5, color: "#475569", marginTop: 1 }}>
                  NIP. {school.headmasterNip}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            {footerNote ??
              `Dicetak dari EduCore-Suite${printedBy ? ` oleh ${printedBy}` : ""} • ${printedDateLabel}`}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Hal ${pageNumber} / ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}

export async function renderStructuredPdfBuffer(
  input: StructuredPdfReportInput,
): Promise<Buffer> {
  const school = input.school ?? (await fetchSchoolPdfHeader());
  const element = React.createElement(StructuredReportDocument, {
    ...input,
    school,
  });
  const pdfBuffer = await renderToBuffer(
    element as Parameters<typeof renderToBuffer>[0],
  );
  return Buffer.from(pdfBuffer);
}
