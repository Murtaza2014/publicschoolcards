import jsPDF from 'jspdf';
import {
  type Examination,
  type SchoolSettings,
  type StudentAwardRow,
} from '../types/school';
import { formatPosition, getClassInchargeInfo } from './calculations';
import {
  loadImageAsDataUrl,
  loadSignatureAsDataUrl,
  type SignatureAsset,
} from './exportPdf';

export type CertificateTheme = 'bw' | 'color';
export type CertificateLayout = 'landscape-single' | 'portrait-two-per-page';

export interface PositionCertificateItem {
  exam: Examination;
  className: string;
  row: StudentAwardRow;
  rank: 1 | 2 | 3;
  positionLabel: string;
  medalTitle: string;
}

export function getPositionMedalTitle(rank: 1 | 2 | 3): string {
  if (rank === 1) return 'First Position — Gold Distinction';
  if (rank === 2) return 'Second Position — Silver Distinction';
  return 'Third Position — Bronze Distinction';
}

export async function generatePerformanceCertificatesPdf(params: {
  settings: SchoolSettings;
  certificates: PositionCertificateItem[];
  theme?: CertificateTheme;
  layout?: CertificateLayout;
  certificateTitle?: string;
  subtitleMotto?: string;
  issueDate?: string;
  filename?: string;
}) {
  const {
    settings,
    certificates,
    theme = 'bw',
    layout = 'landscape-single',
    certificateTitle = 'CERTIFICATE OF ACADEMIC PERFORMANCE',
    subtitleMotto = 'In Recognition of Outstanding Academic Excellence & Distinction',
    issueDate,
    filename,
  } = params;

  if (certificates.length === 0) return;

  const isBw = theme === 'bw';
  const isLandscape = layout === 'landscape-single';

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const [logoData, headSigAsset, examInchargeSigAsset] = await Promise.all([
    loadImageAsDataUrl(settings.logoUrl, isBw),
    loadSignatureAsDataUrl(settings.headTeacherSignature || '', isBw),
    loadSignatureAsDataUrl(settings.examInchargeSignature || '', isBw),
  ]);
  const classInchargeSigCache: Record<string, SignatureAsset | null> = {};
  const studentPhotoMap: Record<string, string> = {};
  await Promise.all([
    ...certificates.map(async (item) => {
      if (item.row.student.photoUrl && !studentPhotoMap[item.row.student.id]) {
        const processed = await loadImageAsDataUrl(item.row.student.photoUrl, isBw);
        if (processed) {
          studentPhotoMap[item.row.student.id] = processed;
        }
      }
    }),
    ...certificates.map(async (item) => {
      const info = getClassInchargeInfo(settings, item.exam.classId, item.exam.section);
      const cacheKey = `${item.exam.classId}__${item.exam.section}`;
      if (info.signatureUrl && !(cacheKey in classInchargeSigCache)) {
        classInchargeSigCache[cacheKey] = await loadSignatureAsDataUrl(info.signatureUrl, isBw);
      }
    }),
  ]);

  const drawCertSignature = (
    asset: SignatureAsset | null | undefined,
    centerX: number,
    lineY: number,
    maxW: number,
    maxH: number
  ) => {
    if (!asset) return;
    try {
      const ratio = asset.width / Math.max(1, asset.height);
      let drawW = maxH * ratio;
      let drawH = maxH;
      if (drawW > maxW) {
        drawW = maxW;
        drawH = maxW / Math.max(0.1, ratio);
      }
      doc.addImage(asset.dataUrl, 'PNG', centerX - drawW / 2, lineY - drawH - 0.8, drawW, drawH);
    } catch {
      // Ignore signature rendering error
    }
  };

  // Color tokens
  const primaryRgb: [number, number, number] = isBw ? [15, 15, 15] : [15, 81, 50];
  const goldRgb: [number, number, number] = isBw ? [40, 40, 40] : [180, 83, 9];
  const silverRgb: [number, number, number] = isBw ? [65, 65, 65] : [71, 85, 105];
  const bronzeRgb: [number, number, number] = isBw ? [50, 50, 50] : [146, 64, 14];
  const inkRgb: [number, number, number] = isBw ? [0, 0, 0] : [15, 23, 42];
  const mutedRgb: [number, number, number] = isBw ? [65, 65, 65] : [71, 85, 105];
  const panelFillRgb: [number, number, number] = isBw ? [246, 246, 246] : [248, 250, 252];

  const getRankAccentRgb = (rank: 1 | 2 | 3): [number, number, number] => {
    if (isBw) return [20, 20, 20];
    if (rank === 1) return goldRgb;
    if (rank === 2) return silverRgb;
    return bronzeRgb;
  };

  const drawCornerBrackets = (x: number, y: number, w: number, h: number, len: number) => {
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.75);
    // Top-left
    doc.line(x, y, x + len, y);
    doc.line(x, y, x, y + len);
    // Top-right
    doc.line(x + w, y, x + w - len, y);
    doc.line(x + w, y, x + w, y + len);
    // Bottom-left
    doc.line(x, y + h, x + len, y + h);
    doc.line(x, y + h, x, y + h - len);
    // Bottom-right
    doc.line(x + w, y + h, x + w - len, y + h);
    doc.line(x + w, y + h, x + w, y + h - len);
  };

  const drawPositionSeal = (cx: number, cy: number, radius: number, rank: 1 | 2 | 3) => {
    const accent = getRankAccentRgb(rank);
    // Outer serrated-feel double ring
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.8);
    doc.circle(cx, cy, radius, 'FD');

    doc.setLineWidth(0.3);
    doc.circle(cx, cy, radius - 1.5, 'S');

    if (isBw) {
      doc.setTextColor(...accent);
    } else {
      doc.setFillColor(...accent);
      doc.circle(cx, cy, radius - 2.4, 'F');
      doc.setTextColor(255, 255, 255);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(radius > 13 ? 13 : 9.5);
    doc.text(formatPosition(rank).toUpperCase(), cx, cy - 0.5, { align: 'center' });

    doc.setFontSize(radius > 13 ? 6.2 : 4.8);
    doc.text('POSITION', cx, cy + (radius > 13 ? 4.8 : 3.6), { align: 'center' });
  };

  if (isLandscape) {
    // -------------------------------------------------------------------------
    // LAYOUT A: 1 GRAND PERFORMANCE CERTIFICATE PER A4 LANDSCAPE (297mm x 210mm)
    // -------------------------------------------------------------------------
    const pageW = 297;
    const pageH = 210;

    certificates.forEach((item, idx) => {
      if (idx > 0) doc.addPage('a4', 'landscape');

      const { exam, className, row, rank } = item;
      const accentRgb = getRankAccentRgb(rank);
      const effectiveIssueDate =
        issueDate?.trim() ||
        settings.certificateIssueDate?.trim() ||
        exam.examDate ||
        new Date().toISOString().slice(0, 10);
      const inchargeInfo = getClassInchargeInfo(settings, exam.classId, exam.section);
      const inchargeSig = classInchargeSigCache[`${exam.classId}__${exam.section}`];

      // Outer & inner decorative certificate frames
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(1.2);
      doc.rect(9, 9, pageW - 18, pageH - 18, 'S');

      doc.setDrawColor(...(isBw ? ([80, 80, 80] as [number, number, number]) : accentRgb));
      doc.setLineWidth(0.45);
      doc.rect(12, 12, pageW - 24, pageH - 24, 'S');

      drawCornerBrackets(14.5, 14.5, pageW - 29, pageH - 29, 9);

      // Top Left: School Crest
      if (logoData) {
        try {
          doc.setFillColor(255, 255, 255);
          if (isBw) {
            doc.circle(34, 34, 13.5, 'F');
          } else {
            doc.setDrawColor(...primaryRgb);
            doc.setLineWidth(0.35);
            doc.circle(34, 34, 13.5, 'FD');
          }
          doc.addImage(logoData, 'JPEG', 22.5, 22.5, 23, 23);
        } catch {
          // Ignore image errors
        }
      }

      // Top Right: Student Photo (if available) or Roll No Plaque + Position Seal
      const photoData = studentPhotoMap[row.student.id];
      if (photoData) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(...primaryRgb);
          doc.setLineWidth(0.4);
          doc.rect(pageW - 44, 21, 22, 26, 'FD');
          doc.addImage(photoData, 'JPEG', pageW - 43.3, 21.7, 20.6, 24.6);
        } catch {
          // Ignore photo error
        }
        drawPositionSeal(pageW - 60, 34, 13, rank);
      } else {
        drawPositionSeal(pageW - 35, 34, 14, rank);
      }

      // Header School Name & Certificate Title
      doc.setTextColor(...primaryRgb);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(settings.schoolName.length > 46 ? 14.5 : 16.5);
      doc.text(settings.schoolName.toUpperCase(), pageW / 2, 27, {
        align: 'center',
        maxWidth: 165,
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...mutedRgb);
      doc.text('OFFICE OF THE EXAMINATION COMMITTEE  •  ACADEMIC MERIT ROLL', pageW / 2, 34, {
        align: 'center',
      });

      // Certificate Banner Strip
      const bannerW = 156;
      const bannerX = (pageW - bannerW) / 2;
      if (isBw) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...primaryRgb);
        doc.setLineWidth(0.6);
        doc.roundedRect(bannerX, 39, bannerW, 11.5, 1.5, 1.5, 'FD');
        doc.setTextColor(...primaryRgb);
      } else {
        doc.setFillColor(...primaryRgb);
        doc.roundedRect(bannerX, 39, bannerW, 11.5, 1.5, 1.5, 'F');
        doc.setTextColor(255, 255, 255);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.text(certificateTitle.toUpperCase(), pageW / 2, 46.8, {
        align: 'center',
        maxWidth: bannerW - 8,
      });

      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(...mutedRgb);
      doc.text(subtitleMotto, pageW / 2, 57, { align: 'center' });

      // Position Pill / Plaque
      const posBadgeW = 92;
      doc.setFillColor(...panelFillRgb);
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.5);
      doc.roundedRect((pageW - posBadgeW) / 2, 62, posBadgeW, 9.5, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...accentRgb);
      doc.text(item.medalTitle.toUpperCase(), pageW / 2, 68.3, { align: 'center' });

      // Citation Preamble
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(...mutedRgb);
      doc.text('THIS CERTIFICATE IS PROUDLY AWARDED TO', pageW / 2, 81, { align: 'center' });

      // Recipient Name & Father's Name on the SAME LINE with SAME bold uppercase design
      const recipientFullLine = `${row.student.studentName}  S/O  ${row.student.fatherName}`.toUpperCase();
      let nameFontSize = 20;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(nameFontSize);
      while (nameFontSize > 11.5 && doc.getTextWidth(recipientFullLine) > 236) {
        nameFontSize -= 0.5;
        doc.setFontSize(nameFontSize);
      }
      doc.setTextColor(...inkRgb);
      doc.text(recipientFullLine, pageW / 2, 93, { align: 'center' });

      const measuredW = Math.min(238, Math.max(120, doc.getTextWidth(recipientFullLine) + 16));
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.55);
      doc.line(pageW / 2 - measuredW / 2, 96.5, pageW / 2 + measuredW / 2, 96.5);

      // Roll No & Class Line
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...inkRgb);
      doc.text(
        `Roll No. ${row.student.rollNumber}   •   ${className} (Section ${exam.section})`,
        pageW / 2,
        104,
        { align: 'center' }
      );

      // Formal Academic Citation Paragraph
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...inkRgb);
      const citationText = `For demonstrating exceptional academic dedication and securing ${formatPosition(
        rank
      )} Position in ${className} (Section ${exam.section}) during the ${exam.name} (Session ${
        exam.session
      }), achieving ${row.obtainedTotal} out of ${
        row.grandTotal
      } marks (${row.percentage.toFixed(2)}%, Grade ${row.grade}).`;

      doc.text(citationText, pageW / 2, 114.5, {
        align: 'center',
        maxWidth: 224,
        lineHeightFactor: 1.45,
      });

      // 4-Box Academic Achievement Summary Strip
      const boxY = 136;
      const boxW = 224;
      const boxX = (pageW - boxW) / 2;
      const boxH = 19;
      doc.setFillColor(...panelFillRgb);
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.35);
      doc.roundedRect(boxX, boxY, boxW, boxH, 1.5, 1.5, 'FD');

      const metrics = [
        { label: 'CLASS & SECTION', val: `${className} — Sec ${exam.section}` },
        { label: 'CLASS POSITION', val: `${formatPosition(rank)} Position` },
        { label: 'OBTAINED MARKS', val: `${row.obtainedTotal} / ${row.grandTotal}` },
        { label: 'PERCENTAGE & GRADE', val: `${row.percentage.toFixed(2)}%  (${row.grade})` },
      ];
      const cellW = boxW / metrics.length;
      metrics.forEach((m, mIdx) => {
        const cx = boxX + mIdx * cellW + cellW / 2;
        if (mIdx > 0) {
          doc.setDrawColor(200, 210, 220);
          doc.setLineWidth(0.25);
          doc.line(boxX + mIdx * cellW, boxY + 2.5, boxX + mIdx * cellW, boxY + boxH - 2.5);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...mutedRgb);
        doc.text(m.label, cx, boxY + 6.5, { align: 'center' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(...(mIdx === 1 ? accentRgb : inkRgb));
        doc.text(m.val, cx, boxY + 14, { align: 'center' });
      });

      // Footer Signatures & Issue Date
      const sigY = 181;
      const lineY = sigY - 5;
      doc.setDrawColor(...inkRgb);
      doc.setLineWidth(0.35);
      doc.line(26, lineY, 76, lineY);
      doc.line(96, lineY, 146, lineY);
      doc.line(166, lineY, 216, lineY);
      doc.line(232, lineY, pageW - 26, lineY);

      drawCertSignature(inchargeSig, 121, lineY, 44, 12);
      drawCertSignature(examInchargeSigAsset, 191, lineY, 44, 12);
      drawCertSignature(headSigAsset, 251.5, lineY, 44, 12);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...inkRgb);
      doc.text(effectiveIssueDate, 51, sigY - 7.2, { align: 'center' });
      doc.text('Date of Issue', 51, sigY, { align: 'center' });
      doc.text(
        inchargeInfo.name ? `Class Incharge (${inchargeInfo.name})` : 'Class Incharge',
        121,
        sigY,
        { align: 'center', maxWidth: 48 }
      );
      doc.text(
        settings.examInchargeName
          ? `Exam In-Charge (${settings.examInchargeName})`
          : 'Exam In-Charge',
        191,
        sigY,
        { align: 'center', maxWidth: 48 }
      );
      doc.text(
        settings.headTeacherName ? `Head Teacher (${settings.headTeacherName})` : 'Head Teacher / Principal',
        251.5,
        sigY,
        { align: 'center', maxWidth: 44 }
      );

      // Micro footer
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(120, 120, 120);
      doc.text(
        `${settings.schoolName}  •  Cert Ref: ${exam.session.replace(/\s+/g, '')}-${row.student.rollNumber}-P${rank}  •  Prepared by Ghulam Murtaza · 03457670878`,
        pageW / 2,
        pageH - 13.5,
        { align: 'center' }
      );
    });
  } else {
    // -------------------------------------------------------------------------
    // LAYOUT B: 2 PERFORMANCE CERTIFICATES PER A4 PORTRAIT (210mm x 297mm)
    // -------------------------------------------------------------------------
    const CARD_X = 10;
    const CARD_W = 190;
    const CARD_H = 137;
    const TOP_Y = 7;
    const CUT_Y = 148.5;
    const BOTTOM_Y = 153;

    const drawPortraitHalfCert = (item: PositionCertificateItem, topY: number) => {
      const { exam, className, row, rank } = item;
      const accentRgb = getRankAccentRgb(rank);
      const effectiveIssueDate =
        issueDate?.trim() ||
        settings.certificateIssueDate?.trim() ||
        exam.examDate ||
        new Date().toISOString().slice(0, 10);
      const inchargeInfo = getClassInchargeInfo(settings, exam.classId, exam.section);
      const inchargeSig = classInchargeSigCache[`${exam.classId}__${exam.section}`];

      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.9);
      doc.rect(CARD_X, topY, CARD_W, CARD_H, 'S');
      doc.setDrawColor(...(isBw ? ([80, 80, 80] as [number, number, number]) : accentRgb));
      doc.setLineWidth(0.35);
      doc.rect(CARD_X + 2.2, topY + 2.2, CARD_W - 4.4, CARD_H - 4.4, 'S');
      drawCornerBrackets(CARD_X + 3.8, topY + 3.8, CARD_W - 7.6, CARD_H - 7.6, 5.5);

      if (logoData) {
        try {
          doc.setFillColor(255, 255, 255);
          if (isBw) {
            doc.circle(CARD_X + 16, topY + 16.5, 8.5, 'F');
          } else {
            doc.setDrawColor(...primaryRgb);
            doc.setLineWidth(0.25);
            doc.circle(CARD_X + 16, topY + 16.5, 8.5, 'FD');
          }
          doc.addImage(logoData, 'JPEG', CARD_X + 9, topY + 9.5, 14, 14);
        } catch {
          // Ignore
        }
      }

      const photoData = studentPhotoMap[row.student.id];
      if (photoData) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(...primaryRgb);
          doc.setLineWidth(0.3);
          doc.rect(CARD_X + CARD_W - 22, topY + 7.5, 14, 17, 'FD');
          doc.addImage(photoData, 'JPEG', CARD_X + CARD_W - 21.5, topY + 8, 13, 16);
        } catch {
          // Ignore
        }
        drawPositionSeal(CARD_X + CARD_W - 34, topY + 16, 8.5, rank);
      } else {
        drawPositionSeal(CARD_X + CARD_W - 17, topY + 16.5, 9.5, rank);
      }

      const centerX = CARD_X + CARD_W / 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(settings.schoolName.length > 44 ? 10.2 : 11.4);
      doc.setTextColor(...primaryRgb);
      doc.text(settings.schoolName.toUpperCase(), centerX, topY + 13, {
        align: 'center',
        maxWidth: 112,
      });

      if (isBw) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...primaryRgb);
        doc.setLineWidth(0.5);
        doc.roundedRect(centerX - 54, topY + 21, 108, 7.8, 1, 1, 'FD');
        doc.setTextColor(...primaryRgb);
      } else {
        doc.setFillColor(...primaryRgb);
        doc.roundedRect(centerX - 54, topY + 21, 108, 7.8, 1, 1, 'F');
        doc.setTextColor(255, 255, 255);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(certificateTitle.toUpperCase(), centerX, topY + 26.3, {
        align: 'center',
        maxWidth: 104,
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...accentRgb);
      doc.text(item.medalTitle.toUpperCase(), centerX, topY + 35, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...mutedRgb);
      doc.text('THIS CERTIFICATE IS PROUDLY PRESENTED TO', centerX, topY + 42.5, { align: 'center' });

      const recipientFullLine = `${row.student.studentName}  S/O  ${row.student.fatherName}`.toUpperCase();
      let pFontSize = 13.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(pFontSize);
      while (pFontSize > 8.5 && doc.getTextWidth(recipientFullLine) > 168) {
        pFontSize -= 0.4;
        doc.setFontSize(pFontSize);
      }
      doc.setTextColor(...inkRgb);
      doc.text(recipientFullLine, centerX, topY + 51.5, { align: 'center' });

      const lineHalfW = Math.min(82, Math.max(46, doc.getTextWidth(recipientFullLine) / 2 + 6));
      doc.setDrawColor(...accentRgb);
      doc.setLineWidth(0.4);
      doc.line(centerX - lineHalfW, topY + 54, centerX + lineHalfW, topY + 54);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...inkRgb);
      doc.text(
        `Roll No. ${row.student.rollNumber}   •   ${className} (Sec ${exam.section})`,
        centerX,
        topY + 60,
        { align: 'center', maxWidth: 168 }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.3);
      doc.setTextColor(...inkRgb);
      const cite = `For securing ${formatPosition(rank)} Position in ${exam.name} (Session ${
        exam.session
      }) by obtaining ${row.obtainedTotal}/${
        row.grandTotal
      } marks (${row.percentage.toFixed(2)}%, Grade ${row.grade}).`;
      doc.text(cite, centerX, topY + 68, {
        align: 'center',
        maxWidth: 162,
        lineHeightFactor: 1.4,
      });

      // Summary bar
      const boxY = topY + 84;
      const boxW = 166;
      const boxX = centerX - boxW / 2;
      doc.setFillColor(...panelFillRgb);
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.28);
      doc.roundedRect(boxX, boxY, boxW, 14, 1, 1, 'FD');

      const metrics = [
        { label: 'POSITION', val: formatPosition(rank) },
        { label: 'MARKS', val: `${row.obtainedTotal}/${row.grandTotal}` },
        { label: 'PERCENTAGE', val: `${row.percentage.toFixed(2)}%` },
        { label: 'GRADE', val: row.grade },
      ];
      const cw = boxW / metrics.length;
      metrics.forEach((m, mi) => {
        const cx = boxX + mi * cw + cw / 2;
        if (mi > 0) {
          doc.setDrawColor(200, 210, 220);
          doc.line(boxX + mi * cw, boxY + 2, boxX + mi * cw, boxY + 12);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        doc.setTextColor(...mutedRgb);
        doc.text(m.label, cx, boxY + 5, { align: 'center' });
        doc.setFontSize(8.8);
        doc.setTextColor(...(mi === 0 ? accentRgb : inkRgb));
        doc.text(m.val, cx, boxY + 10.8, { align: 'center' });
      });

      // Signatures
      const sigY = topY + 121;
      const lineY = sigY - 3.5;
      doc.setDrawColor(...inkRgb);
      doc.setLineWidth(0.25);
      doc.line(CARD_X + 10, lineY, CARD_X + 46, lineY);
      doc.line(CARD_X + 56, lineY, CARD_X + 94, lineY);
      doc.line(CARD_X + 104, lineY, CARD_X + 140, lineY);
      doc.line(CARD_X + 148, lineY, CARD_X + CARD_W - 10, lineY);

      drawCertSignature(inchargeSig, CARD_X + 75, lineY, 32, 8.5);
      drawCertSignature(examInchargeSigAsset, CARD_X + 122, lineY, 32, 8.5);
      drawCertSignature(headSigAsset, CARD_X + 164, lineY, 32, 8.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...inkRgb);
      doc.text(effectiveIssueDate, CARD_X + 28, sigY - 5, { align: 'center' });
      doc.text('Issue Date', CARD_X + 28, sigY, { align: 'center' });
      doc.text(
        inchargeInfo.name ? `Class Incharge (${inchargeInfo.name})` : 'Class Incharge',
        CARD_X + 75,
        sigY,
        { align: 'center', maxWidth: 36 }
      );
      doc.text(
        settings.examInchargeName
          ? `Exam In-Charge (${settings.examInchargeName})`
          : 'Exam In-Charge',
        CARD_X + 122,
        sigY,
        { align: 'center', maxWidth: 34 }
      );
      doc.text(
        settings.headTeacherName ? `Head Teacher (${settings.headTeacherName})` : 'Head Teacher',
        CARD_X + 164,
        sigY,
        { align: 'center', maxWidth: 34 }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(120, 120, 120);
      doc.text('Prepared by Ghulam Murtaza · 03457670878', centerX, topY + CARD_H - 4.2, { align: 'center' });
    };

    for (let i = 0; i < certificates.length; i += 2) {
      if (i > 0) doc.addPage('a4', 'portrait');
      drawPortraitHalfCert(certificates[i], TOP_Y);

      if (i + 1 < certificates.length) {
        doc.setDrawColor(120, 130, 145);
        doc.setLineWidth(0.25);
        doc.setLineDashPattern([2, 1.5], 0);
        doc.line(10, CUT_Y, 200, CUT_Y);
        doc.setLineDashPattern([], 0);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        doc.setTextColor(100, 116, 139);
        doc.text('CUT HERE', 105, CUT_Y + 0.8, { align: 'center' });

        drawPortraitHalfCert(certificates[i + 1], BOTTOM_Y);
      }
    }
  }

  const safeName = (
    filename ||
    `Performance_Certificates_Top_Positions_${certificates.length}`
  )
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 95);
  doc.save(`${safeName}.pdf`);
}
