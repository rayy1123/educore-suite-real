import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

export interface LetterPdfProps {
  schoolName: string;
  schoolAddress?: string | null;
  schoolPhone?: string | null;
  schoolEmail?: string | null;
  principalName?: string | null;
  principalNip?: string | null;
  referenceNumber: string;
  direction: "INCOMING" | "OUTGOING";
  categoryCode: string;
  subject: string;
  recipientOrSender: string;
  letterDateText: string;
  bodyText: string;
}

const styles = StyleSheet.create({
  page: {
    padding: 40,
    fontSize: 11,
    fontFamily: "Helvetica",
    color: "#1e293b",
    lineHeight: 1.5,
  },
  header: {
    borderBottomWidth: 2,
    borderBottomColor: "#0f172a",
    paddingBottom: 10,
    marginBottom: 18,
    textAlign: "center",
  },
  schoolName: {
    fontSize: 15,
    fontWeight: "bold",
    textTransform: "uppercase",
    color: "#0f172a",
  },
  schoolContact: {
    fontSize: 9,
    color: "#475569",
    marginTop: 2,
  },
  metaBlock: {
    marginBottom: 18,
  },
  metaRow: {
    flexDirection: "row",
    marginBottom: 3,
  },
  metaLabel: {
    width: 90,
    color: "#475569",
  },
  metaValue: {
    flex: 1,
    fontWeight: "bold",
  },
  bodyBlock: {
    marginTop: 8,
    marginBottom: 28,
    minHeight: 220,
  },
  signatureWrapper: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginTop: 24,
  },
  signatureBox: {
    width: 220,
    textAlign: "left",
  },
  signatureSpace: {
    marginTop: 48,
    fontWeight: "bold",
    textDecoration: "underline",
  },
});

export function LetterPdfDocument(props: LetterPdfProps) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.schoolName}>{props.schoolName}</Text>
          {props.schoolAddress ? (
            <Text style={styles.schoolContact}>{props.schoolAddress}</Text>
          ) : null}
          {props.schoolPhone || props.schoolEmail ? (
            <Text style={styles.schoolContact}>
              {[props.schoolPhone, props.schoolEmail].filter(Boolean).join(" | ")}
            </Text>
          ) : null}
        </View>

        <View style={styles.metaBlock}>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Nomor</Text>
            <Text style={styles.metaValue}>: {props.referenceNumber}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Tanggal</Text>
            <Text style={styles.metaValue}>: {props.letterDateText}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Perihal</Text>
            <Text style={styles.metaValue}>: {props.subject}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>
              {props.direction === "OUTGOING" ? "Kepada Yth." : "Pengirim"}
            </Text>
            <Text style={styles.metaValue}>: {props.recipientOrSender}</Text>
          </View>
        </View>

        <View style={styles.bodyBlock}>
          <Text>{props.bodyText}</Text>
        </View>

        <View style={styles.signatureWrapper}>
          <View style={styles.signatureBox}>
            <Text>Mengetahui,</Text>
            <Text>Kepala Sekolah</Text>
            <Text style={styles.signatureSpace}>
              {props.principalName || "Kepala Sekolah"}
            </Text>
            {props.principalNip ? <Text>NIP. {props.principalNip}</Text> : null}
          </View>
        </View>
      </Page>
    </Document>
  );
}
