import { toCanvas } from 'html-to-image';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  type ClassResultSummary,
  type Examination,
  type ExamSubjectConfig,
  type MarkSheet,
  type SchoolSettings,
  type SiteUserStats,
  type Student,
  type StudentAwardRow,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  formatPosition,
  getActiveSubjectsForScope,
  getClassInchargeInfo,
} from './calculations';

export interface SignatureAsset {
  dataUrl: string;
  width: number;
  height: number;
}

export async function loadSignatureAsDataUrl(
  url: string,
  grayscale = false
): Promise<SignatureAsset | null> {
  if (!url) return null;
  try {
    return await new Promise<SignatureAsset | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onerror = () => resolve(null);
      img.onload = () => {
        const maxW = 240;
        const maxH = 90;
        let w = img.naturalWidth || maxW;
        let h = img.naturalHeight || maxH;
        if (w > maxW || h > maxH) {
          const s = Math.min(maxW / w, maxH / h);
          w = Math.max(1, Math.round(w * s));
          h = Math.max(1, Math.round(h * s));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        if (grayscale) {
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] > 0) {
              const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
              const ink = Math.min(45, lum);
              d[i] = ink;
              d[i + 1] = ink;
              d[i + 2] = ink;
            }
          }
          ctx.putImageData(imgData, 0, 0);
        }

        resolve({ dataUrl: canvas.toDataURL('image/png'), width: w, height: h });
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

export async function loadImageAsDataUrl(url: string, grayscale = false): Promise<string | null> {
  if (!url) return null;
  try {
    let sourceDataUrl = url;
    if (!url.startsWith('data:image/')) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      sourceDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    // Normalize PNG/WebP/SVG/JPEG onto a white-backed canvas so jsPDF always embeds a clean JPEG
    // (and converts to crisp grayscale for Black & White Result Cards)
    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onerror = () => resolve(sourceDataUrl.startsWith('data:image/jpeg') ? sourceDataUrl : null);
      img.onload = () => {
        const maxDim = 256;
        let w = img.naturalWidth || maxDim;
        let h = img.naturalHeight || maxDim;
        if (w > maxDim || h > maxDim) {
          const s = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * s));
          h = Math.max(1, Math.round(h * s));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceDataUrl.startsWith('data:image/jpeg') ? sourceDataUrl : null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        if (grayscale) {
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
            d[i] = lum;
            d[i + 1] = lum;
            d[i + 2] = lum;
          }
          ctx.putImageData(imgData, 0, 0);
        }

        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.src = sourceDataUrl;
    });
  } catch {
    return null;
  }
}

export interface AwardListPdfSection {
  scope?: string;
  title: string;
  rows: StudentAwardRow[];
}

/**
 * Generates crisp Class-Wise Award List PDF(s) (A4/Legal Landscape).
 */
export async function generateAwardListPdf(params: {
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  sections: AwardListPdfSection[];
  filenameSuffix?: string;
}) {
  const { settings, exam, className, sections, filenameSuffix } = params;
  const scopedSubjectsAll = getActiveSubjectsForScope(exam, 'combined');
  const activeSections = sections.filter((s) => s.rows.length > 0 && scopedSubjectsAll.length > 0);
  if (activeSections.length === 0) return;

  const maxSubCount = scopedSubjectsAll.length;
  const format = maxSubCount > 8 ? 'legal' : 'a4';
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format });
  const pageWidth = doc.internal.pageSize.getWidth();
  const logoData = await loadImageAsDataUrl(settings.logoUrl);

  activeSections.forEach((sec, secIdx) => {
    if (secIdx > 0) {
      doc.addPage(format, 'landscape');
    }

    const scopedSubjects = scopedSubjectsAll;
    const subCount = scopedSubjects.length;

    // Header Banner
    doc.setFillColor(15, 81, 50);
    doc.rect(0, 0, pageWidth, 24, 'F');

    if (logoData) {
      try {
        doc.addImage(logoData, 'JPEG', 10, 3, 18, 18);
      } catch {
        // Ignore invalid image format
      }
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 10, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(
      `${sec.title.toUpperCase()}  •  ${exam.name}  •  ${className} (Section ${exam.section})  •  Session: ${exam.session}`,
      pageWidth / 2,
      17,
      { align: 'center' }
    );

    const headRow1: { content: string; colSpan?: number; rowSpan?: number; styles?: Record<string, unknown> }[] = [
      { content: 'Sr.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Roll\nNo.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Student Name', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
      { content: "Father's Name", rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
    ];

    const headRow2: { content: string; styles?: Record<string, unknown> }[] = [];

    for (const sub of scopedSubjects) {
      headRow1.push({
        content: sub.subjectName,
        colSpan: 2,
        styles: { halign: 'center', valign: 'middle' },
      });
      headRow2.push({ content: 'Tot', styles: { halign: 'center' } });
      headRow2.push({ content: 'Obt', styles: { halign: 'center' } });
    }

    headRow1.push(
      { content: 'Grand\nTotal', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Obt.\nMarks', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: '%', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Grd', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Rank', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
    );

    const body = sec.rows.map((r, idx) => {
      const line: (string | number)[] = [
        idx + 1,
        r.student.rollNumber,
        r.student.studentName,
        r.student.fatherName,
      ];
      for (const sub of scopedSubjects) {
        const m = r.subjects[sub.subjectId];
        const fallbackMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
        line.push(m ? m.totalMax : fallbackMax);
        line.push(m ? (m.isFullyAbsent ? 'A' : m.totalObtained) : 0);
      }
      line.push(
        r.grandTotal,
        r.status === 'Absent' ? 'A' : r.obtainedTotal,
        r.status === 'Absent' ? '0.0%' : `${r.percentage.toFixed(1)}%`,
        r.grade,
        r.rank > 0 ? formatPosition(r.rank) : '—'
      );
      return line;
    });

    const baseFontSize = subCount > 10 ? 6.5 : subCount > 7 ? 7.2 : 8;

    autoTable(doc, {
      startY: 28,
      head: [headRow1, headRow2],
      body,
      theme: 'grid',
      styles: {
        fontSize: baseFontSize,
        cellPadding: subCount > 8 ? 1.2 : 1.8,
        lineColor: [180, 190, 200],
        lineWidth: 0.2,
        textColor: [15, 23, 42],
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 81, 50],
        fontStyle: 'bold',
        lineColor: [148, 163, 184],
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { halign: 'center', cellWidth: 14 },
        2: { halign: 'left' },
        3: { halign: 'left' },
      },
      margin: { left: 8, right: 8, bottom: 20 },
      didDrawPage: (data) => {
        const pageHeight = doc.internal.pageSize.getHeight();
        doc.setFontSize(8);
        doc.setTextColor(71, 85, 105);
        doc.text('Class Teacher Signature: ___________________', 10, pageHeight - 10);
        doc.text(
          `Head Teacher (${settings.headTeacherName || 'Signature'}): ___________________`,
          pageWidth - 10,
          pageHeight - 10,
          { align: 'right' }
        );
        doc.text(`Page ${data.pageNumber}`, pageWidth / 2, pageHeight - 10, { align: 'center' });
        doc.setFontSize(6.8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          'Prepared by Ghulam Murtaza · 03457670878',
          pageWidth / 2,
          pageHeight - 4.5,
          { align: 'center' }
        );
      },
    });
  });

  const suffix = filenameSuffix || (activeSections.length === 1 ? activeSections[0].title : 'Award_List');
  const safeName = `Award_List_${className}_${exam.section}_${exam.name}_${suffix}`.replace(
    /[^a-zA-Z0-9_-]+/g,
    '_'
  );
  doc.save(`${safeName.slice(0, 95)}.pdf`);
}

export type ResultCardTheme = 'color' | 'bw';
export type ResultCardDesign = 'executive-transcript' | 'royal-seal' | 'classic-institutional';

/**
 * Generates an EXACT A4 Portrait PDF (210mm x 297mm) with EXACTLY TWO COMPLETE RESULT CARDS PER PAGE.
 * - Top card:    x = 8mm, y = 7mm,   width = 194mm, height = 137mm
 * - Cut line:    y = 148.5mm (dashed line + scissor cut label)
 * - Bottom card: x = 8mm, y = 153mm, width = 194mm, height = 137mm
 * - Dynamically scales table row heights & fonts as subject count increases so NO card ever overflows or splits.
 */
export async function generateResultCardsPdf(params: {
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  rows: StudentAwardRow[];
  totalClassStudents: number;
  customRemarks?: Record<string, string>;
  filename?: string;
  cardTheme?: ResultCardTheme;
  cardDesign?: ResultCardDesign;
  includeQrCode?: boolean;
  qrByStudentId?: Record<string, { dataUrl: string; code: string }>;
}) {
  const {
    settings,
    exam,
    className,
    rows,
    totalClassStudents,
    customRemarks = {},
    filename,
    cardTheme = 'bw',
    cardDesign = 'executive-transcript',
    includeQrCode = true,
    qrByStudentId = {},
  } = params;

  const isBw = cardTheme === 'bw';

  if (rows.length === 0) return;

  const examSubtitle = exam.name;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  // Load school logo, signatures, and student photos in full color or grayscale for Classic B&W
  const classInchargeMeta = getClassInchargeInfo(settings, exam.classId, exam.section);
  const [logoData, inchargeSigAsset, headSigAsset] = await Promise.all([
    loadImageAsDataUrl(settings.logoUrl, isBw),
    loadSignatureAsDataUrl(classInchargeMeta.signatureUrl, isBw),
    loadSignatureAsDataUrl(settings.headTeacherSignature || '', isBw),
  ]);
  const studentPhotoMap: Record<string, string> = {};
  await Promise.all(
    rows.map(async (r) => {
      if (r.student.photoUrl) {
        const processedPhoto = await loadImageAsDataUrl(r.student.photoUrl, isBw);
        if (processedPhoto) {
          studentPhotoMap[r.student.id] = processedPhoto;
        }
      }
    })
  );

  const CARD_X = 10;
  const CARD_W = 190;
  const CARD_H = 137;
  const TOP_Y = 7;
  const CUT_Y = 148.5;
  const BOTTOM_Y = 153;

  // Institutional palette tokens (Official Color vs Classic B&W)
  const primaryRgb: [number, number, number] = isBw ? [0, 0, 0] : [15, 81, 50];
  const mastheadBgRgb: [number, number, number] = isBw ? [255, 255, 255] : [15, 81, 50];
  const goldRgb: [number, number, number] = isBw ? [0, 0, 0] : [180, 83, 9];
  const gridLineRgb: [number, number, number] = isBw ? [30, 30, 30] : [180, 194, 208];
  const inkRgb: [number, number, number] = isBw ? [0, 0, 0] : [15, 23, 42];
  const mutedInkRgb: [number, number, number] = isBw ? [45, 45, 45] : [71, 85, 105];
  const zebraRgb: [number, number, number] = isBw ? [248, 248, 248] : [248, 250, 252];

  const drawSingleCard = (row: StudentAwardRow, topY: number) => {
    const subCount = row.orderedSubjects.length;

    // Outer Frame by Card Design
    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(cardDesign === 'royal-seal' ? 0.85 : 0.75);
    doc.roundedRect(CARD_X, topY, CARD_W, CARD_H, cardDesign === 'executive-transcript' ? 0.8 : 1.8, cardDesign === 'executive-transcript' ? 0.8 : 1.8, 'S');
    doc.setDrawColor(...(isBw ? ([65, 65, 65] as [number, number, number]) : ([148, 163, 184] as [number, number, number])));
    doc.setLineWidth(0.25);
    doc.roundedRect(CARD_X + 1.4, topY + 1.4, CARD_W - 2.8, CARD_H - 2.8, cardDesign === 'executive-transcript' ? 0.5 : 1.1, cardDesign === 'executive-transcript' ? 0.5 : 1.1, 'S');

    if (cardDesign === 'royal-seal') {
      // Corner L-brackets
      const bLen = 4.2;
      doc.setDrawColor(...primaryRgb);
      doc.setLineWidth(0.55);
      // Top-Left
      doc.line(CARD_X + 2.2, topY + 2.2, CARD_X + 2.2 + bLen, topY + 2.2);
      doc.line(CARD_X + 2.2, topY + 2.2, CARD_X + 2.2, topY + 2.2 + bLen);
      // Top-Right
      doc.line(CARD_X + CARD_W - 2.2, topY + 2.2, CARD_X + CARD_W - 2.2 - bLen, topY + 2.2);
      doc.line(CARD_X + CARD_W - 2.2, topY + 2.2, CARD_X + CARD_W - 2.2, topY + 2.2 + bLen);
      // Bottom-Left
      doc.line(CARD_X + 2.2, topY + CARD_H - 2.2, CARD_X + 2.2 + bLen, topY + CARD_H - 2.2);
      doc.line(CARD_X + 2.2, topY + CARD_H - 2.2, CARD_X + 2.2, topY + CARD_H - 2.2 - bLen);
      // Bottom-Right
      doc.line(CARD_X + CARD_W - 2.2, topY + CARD_H - 2.2, CARD_X + CARD_W - 2.2 - bLen, topY + CARD_H - 2.2);
      doc.line(CARD_X + CARD_W - 2.2, topY + CARD_H - 2.2, CARD_X + CARD_W - 2.2, topY + CARD_H - 2.2 - bLen);
    }

    const innerX = CARD_X + 2.6;
    const innerW = CARD_W - 5.2;
    let headerTopY = topY + 2.5;
    let headerH = 17.2;

    const qrEntry = includeQrCode ? qrByStudentId[row.student.id] : undefined;
    const studentPhotoData = studentPhotoMap[row.student.id];

    if (cardDesign === 'executive-transcript') {
      // Top serial / transcript strip
      doc.setFont('courier', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(...mutedInkRgb);
      doc.text(`TRANSCRIPT NO: ${row.student.rollNumber}-${exam.session.replace(/\s+/g, '')}`, innerX + 0.5, headerTopY + 2.2);
      doc.setFont('helvetica', 'bold');
      doc.text('OFFICIAL EXAMINATION TRANSCRIPT', innerX + innerW / 2, headerTopY + 2.2, { align: 'center' });
      doc.setFont('courier', 'bold');
      doc.text(`SESSION ${exam.session}`, innerX + innerW - 0.5, headerTopY + 2.2, { align: 'right' });

      headerTopY += 3.3;
      headerH = 14.8;

      // Clean White (B&W) or Official Emerald Masthead
      doc.setFillColor(...mastheadBgRgb);
      doc.rect(innerX, headerTopY, innerW, headerH, 'F');
      if (isBw) {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.35);
        doc.line(innerX, headerTopY, innerX + innerW, headerTopY);
        doc.setLineWidth(0.6);
        doc.line(innerX, headerTopY + headerH, innerX + innerW, headerTopY + headerH);
      } else {
        doc.setDrawColor(...goldRgb);
        doc.setLineWidth(0.55);
        doc.line(innerX, headerTopY + headerH, innerX + innerW, headerTopY + headerH);
      }

      if (logoData) {
        try {
          const crestCx = innerX + 8.0;
          const crestCy = headerTopY + headerH / 2;
          doc.setFillColor(255, 255, 255);
          doc.circle(crestCx, crestCy, 5.6, 'F');
          doc.addImage(logoData, 'JPEG', crestCx - 4.8, crestCy - 4.8, 9.6, 9.6);
        } catch {
          // Ignore image errors
        }
      }

      if (studentPhotoData) {
        try {
          const photoW = 10.2;
          const photoH = 12.2;
          const photoX = innerX + innerW - 1.8 - photoW;
          const photoY = headerTopY + (headerH - photoH) / 2;
          doc.setFillColor(255, 255, 255);
          if (isBw) {
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.25);
            doc.rect(photoX, photoY, photoW, photoH, 'FD');
          } else {
            doc.rect(photoX, photoY, photoW, photoH, 'F');
          }
          doc.addImage(studentPhotoData, 'JPEG', photoX + 0.3, photoY + 0.3, photoW - 0.6, photoH - 0.6);
        } catch {
          // Ignore image errors
        }
      } else {
        const plaqueW = 19.0;
        const plaqueH = 10.2;
        const plaqueX = innerX + innerW - 2.0 - plaqueW;
        const plaqueY = headerTopY + (headerH - plaqueH) / 2;
        doc.setFillColor(255, 255, 255);
        if (isBw) {
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.28);
          doc.rect(plaqueX, plaqueY, plaqueW, plaqueH, 'FD');
        } else {
          doc.rect(plaqueX, plaqueY, plaqueW, plaqueH, 'F');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.0);
        doc.setTextColor(...mutedInkRgb);
        doc.text('ROLL NO.', plaqueX + plaqueW / 2, plaqueY + 3.4, { align: 'center' });
        doc.setFont('courier', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(...inkRgb);
        doc.text(String(row.student.rollNumber).slice(0, 8), plaqueX + plaqueW / 2, plaqueY + 8.0, {
          align: 'center',
        });
      }

      const textLeftX = innerX + 16.0;
      const textMaxW = innerW - 40;
      doc.setTextColor(...(isBw ? inkRgb : ([255, 255, 255] as [number, number, number])));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(settings.schoolName.length > 42 ? 8.8 : 9.8);
      doc.text(settings.schoolName.toUpperCase(), textLeftX, headerTopY + 5.8, {
        align: 'left',
        maxWidth: textMaxW,
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(...(isBw ? mutedInkRgb : ([235, 235, 235] as [number, number, number])));
      doc.text(`${examSubtitle}  •  Exam Date: ${exam.examDate || exam.session}`, textLeftX, headerTopY + 10.8, {
        align: 'left',
        maxWidth: textMaxW,
      });
    } else {
      // 'classic-institutional' & 'royal-seal' header
      if (!isBw) {
        doc.setFillColor(...primaryRgb);
        doc.roundedRect(innerX, headerTopY, innerW, headerH, 1.0, 1.0, 'F');
        doc.setDrawColor(...goldRgb);
        doc.setLineWidth(0.65);
        doc.line(innerX, headerTopY + headerH, innerX + innerW, headerTopY + headerH);
      } else {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.55);
        doc.line(innerX, headerTopY + headerH, innerX + innerW, headerTopY + headerH);
        doc.setLineWidth(0.2);
        doc.line(innerX, headerTopY + headerH + 0.7, innerX + innerW, headerTopY + headerH + 0.7);
      }

      // Left: Framed School Crest
      if (logoData) {
        try {
          const crestCx = innerX + 9.2;
          const crestCy = headerTopY + headerH / 2;
          doc.setFillColor(255, 255, 255);
          if (isBw) {
            doc.circle(crestCx, crestCy, 6.4, 'F');
          } else {
            doc.setDrawColor(255, 255, 255);
            doc.setLineWidth(0.28);
            doc.circle(crestCx, crestCy, 6.4, 'FD');
          }
          doc.addImage(logoData, 'JPEG', crestCx - 5.4, crestCy - 5.4, 10.8, 10.8);
        } catch {
          // Fallback if image decode fails
        }
      }

      // Right: QR / Student Photo / Symmetrical Roll No. Plaque
      const qrSize = 12.2;
      const qrX = innerX + innerW - 2.0 - qrSize;
      if (qrEntry?.dataUrl) {
        try {
          const qrY = headerTopY + 1.4;
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.22);
          doc.setFillColor(255, 255, 255);
          doc.rect(qrX - 0.4, qrY - 0.4, qrSize + 0.8, qrSize + 0.8, 'FD');
          doc.addImage(qrEntry.dataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
          doc.setFont('courier', 'bold');
          doc.setFontSize(4.6);
          doc.setTextColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([236, 253, 245] as [number, number, number])));
          doc.text(`ID:${qrEntry.code}`, qrX + qrSize / 2, qrY + qrSize + 2.1, {
            align: 'center',
          });
        } catch {
          // Ignore if QR image decode fails
        }
      }

      if (studentPhotoData) {
        try {
          const photoW = 11.2;
          const photoH = 13.4;
          const photoX = qrEntry?.dataUrl
            ? qrX - photoW - 2.0
            : innerX + innerW - 2.2 - photoW;
          const photoY = headerTopY + (headerH - photoH) / 2;
          doc.setDrawColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([255, 255, 255] as [number, number, number])));
          doc.setLineWidth(0.25);
          doc.setFillColor(255, 255, 255);
          doc.rect(photoX, photoY, photoW, photoH, 'FD');
          doc.addImage(
            studentPhotoData,
            'JPEG',
            photoX + 0.35,
            photoY + 0.35,
            photoW - 0.7,
            photoH - 0.7
          );
        } catch {
          // Ignore if student photo decode fails
        }
      } else if (!qrEntry?.dataUrl) {
        const plaqueW = 19.5;
        const plaqueH = 11.6;
        const plaqueX = innerX + innerW - 2.4 - plaqueW;
        const plaqueY = headerTopY + (headerH - plaqueH) / 2;
        doc.setFillColor(...(isBw ? ([245, 245, 245] as [number, number, number]) : ([255, 255, 255] as [number, number, number])));
        doc.setDrawColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([180, 83, 9] as [number, number, number])));
        doc.setLineWidth(0.3);
        doc.roundedRect(plaqueX, plaqueY, plaqueW, plaqueH, 0.8, 0.8, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.4);
        doc.setTextColor(...(isBw ? ([60, 60, 60] as [number, number, number]) : ([15, 81, 50] as [number, number, number])));
        doc.text('ROLL NO.', plaqueX + plaqueW / 2, plaqueY + 3.8, { align: 'center' });
        doc.setFont('courier', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(...inkRgb);
        doc.text(String(row.student.rollNumber).slice(0, 8), plaqueX + plaqueW / 2, plaqueY + 9.1, {
          align: 'center',
        });
      }

      const hasBothRightBadges = Boolean(qrEntry?.dataUrl && studentPhotoData);
      const headerCenterX = hasBothRightBadges
        ? innerX + innerW / 2 - 4.5
        : innerX + innerW / 2;
      const headerMaxW = hasBothRightBadges ? innerW - 56 : innerW - 44;

      doc.setTextColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([255, 255, 255] as [number, number, number])));
      doc.setFont('helvetica', 'bold');
      const schoolTitleSize = settings.schoolName.length > 44 ? 9.2 : 10.4;
      doc.setFontSize(schoolTitleSize);
      doc.text(settings.schoolName.toUpperCase(), headerCenterX, headerTopY + 6.2, {
        align: 'center',
        maxWidth: headerMaxW,
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...(isBw ? ([45, 45, 45] as [number, number, number]) : ([254, 243, 199] as [number, number, number])));
      doc.text(
        cardDesign === 'royal-seal' ? 'CERTIFICATE OF ACADEMIC PROGRESS' : 'OFFICIAL ACADEMIC RESULT CARD',
        headerCenterX,
        headerTopY + 10.4,
        { align: 'center', maxWidth: headerMaxW }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...(isBw ? ([35, 35, 35] as [number, number, number]) : ([236, 253, 245] as [number, number, number])));
      doc.text(
        `${examSubtitle}  •  Session ${exam.session}`,
        headerCenterX,
        headerTopY + 14.3,
        { align: 'center', maxWidth: headerMaxW }
      );
    }

    // Student Particulars Box (2 structured rows with hairline divider)
    const infoY = headerTopY + headerH + 2.0;
    const infoH = 12.0;
    doc.setFillColor(...zebraRgb);
    doc.setDrawColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([148, 163, 184] as [number, number, number])));
    doc.setLineWidth(0.25);
    doc.roundedRect(innerX, infoY, innerW, infoH, 0.8, 0.8, 'FD');

    // Horizontal hairline between row 1 & row 2
    doc.setDrawColor(...gridLineRgb);
    doc.setLineWidth(0.18);
    doc.line(innerX, infoY + infoH / 2, innerX + innerW, infoY + infoH / 2);

    doc.setFontSize(7.5);
    const infoRow1Y = infoY + 4.2;
    const infoRow2Y = infoY + infoH / 2 + 4.2;

    // Row 1
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...mutedInkRgb);
    doc.text('Student Name:', innerX + 2.2, infoRow1Y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...inkRgb);
    doc.text(row.student.studentName.slice(0, 30), innerX + 24.5, infoRow1Y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...mutedInkRgb);
    doc.text("Father's Name:", innerX + 86, infoRow1Y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...inkRgb);
    doc.text(row.student.fatherName.slice(0, 28), innerX + 109, infoRow1Y);

    // Row 2
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...mutedInkRgb);
    doc.text('Roll No:', innerX + 2.2, infoRow2Y);
    doc.setFont('courier', 'bold');
    doc.setTextColor(...inkRgb);
    doc.text(String(row.student.rollNumber), innerX + 15.5, infoRow2Y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...mutedInkRgb);
    doc.text('Class & Section:', innerX + 50, infoRow2Y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...inkRgb);
    doc.text(`${className} — Sec ${row.student.section}`, innerX + 75, infoRow2Y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...mutedInkRgb);
    doc.text('Exam Date:', innerX + 133, infoRow2Y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...inkRgb);
    doc.text(exam.examDate || exam.session, innerX + 150, infoRow2Y);

    const tableStartY = infoY + infoH + 1.8;

    const headFillPrimary: [number, number, number] = isBw
      ? cardDesign === 'executive-transcript'
        ? [28, 28, 28]
        : [232, 232, 232]
      : [15, 81, 50];
    const headTextPrimary: [number, number, number] = isBw
      ? cardDesign === 'executive-transcript'
        ? [255, 255, 255]
        : [0, 0, 0]
      : [255, 255, 255];

    const summaryYPre = topY + CARD_H - 33.5;
    const maxTableHeight = Math.max(54.0, summaryYPre - tableStartY - 1.6);
    const headerRowH = subCount > 9 ? 5.2 : 6.0;
    const idealRowH = Math.min(
      12.5,
      Math.max(4.0, (maxTableHeight - headerRowH) / Math.max(subCount, 1))
    );
    const tableFontSize = subCount > 11 ? 6.4 : subCount > 8 ? 7.0 : subCount > 6 ? 7.6 : 8.2;
    const cellPad = subCount > 10 ? 0.58 : subCount > 7 ? 0.88 : 1.25;

    if (subCount > 12) {
      const half = Math.ceil(subCount / 2);
      const splitBody: (string | number)[][] = [];
      for (let i = 0; i < half; i++) {
        const left = row.orderedSubjects[i];
        const right = row.orderedSubjects[i + half];
        splitBody.push([
          left ? left.subjectName : '',
          left ? left.totalMax : '',
          left ? (left.isFullyAbsent ? 'AB' : left.totalObtained) : '',
          right ? right.subjectName : '',
          right ? right.totalMax : '',
          right ? (right.isFullyAbsent ? 'AB' : right.totalObtained) : '',
        ]);
      }

      autoTable(doc, {
        startY: tableStartY,
        margin: { left: innerX, right: 210 - (innerX + innerW) },
        tableWidth: innerW,
        head: [['Subject', 'Total', 'Obt.', 'Subject', 'Total', 'Obt.']],
        body: splitBody,
        theme: 'grid',
        styles: {
          fontSize: 6.8,
          cellPadding: 0.78,
          lineColor: gridLineRgb,
          lineWidth: 0.2,
          textColor: inkRgb,
        },
        headStyles: {
          fillColor: headFillPrimary,
          textColor: headTextPrimary,
          fontStyle: 'bold',
          halign: 'center',
        },
        alternateRowStyles: {
          fillColor: zebraRgb,
        },
        columnStyles: {
          1: { halign: 'center', cellWidth: 16 },
          2: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
          4: { halign: 'center', cellWidth: 16 },
          5: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
        },
      });
    } else {
      const tableBody = row.orderedSubjects.map((s, idx) => {
        const pct = s.totalMax > 0 ? ((s.totalObtained / s.totalMax) * 100).toFixed(0) + '%' : '—';
        return [
          idx + 1,
          s.subjectName,
          s.totalMax,
          s.isFullyAbsent ? 'Absent' : s.totalObtained,
          s.isFullyAbsent ? '—' : pct,
        ];
      });

      autoTable(doc, {
        startY: tableStartY,
        margin: { left: innerX, right: 210 - (innerX + innerW) },
        tableWidth: innerW,
        head: [['Sr.', 'Subject', 'Total Marks', 'Obtained Marks', '%']],
        body: tableBody,
        theme: 'grid',
        styles: {
          fontSize: tableFontSize,
          cellPadding: cellPad,
          minCellHeight: idealRowH,
          valign: 'middle',
          lineColor: gridLineRgb,
          lineWidth: 0.2,
          textColor: inkRgb,
        },
        headStyles: {
          fillColor: headFillPrimary,
          textColor: headTextPrimary,
          fontStyle: 'bold',
          halign: 'center',
          minCellHeight: headerRowH,
        },
        alternateRowStyles: {
          fillColor: zebraRgb,
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 11 },
          1: { halign: 'left' },
          2: { halign: 'center', cellWidth: 28 },
          3: { halign: 'center', cellWidth: 32, fontStyle: 'bold' },
          4: { halign: 'center', cellWidth: 22 },
        },
      });
    }

    // Bottom Summary Box (6 tiles)
    const summaryY = topY + CARD_H - 33.5;
    const summaryW = innerW;
    const colW = summaryW / 6;
    const isPass = row.status === 'Pass';
    const metrics = [
      { label: 'Grand Total', value: String(row.grandTotal) },
      { label: 'Obtained Marks', value: row.status === 'Absent' ? 'Absent' : String(row.obtainedTotal) },
      { label: 'Percentage', value: row.status === 'Absent' ? '0.00%' : `${row.percentage.toFixed(2)}%` },
      { label: 'Grade', value: row.grade },
      {
        label: 'Class Position',
        value: row.rank > 0 ? `${formatPosition(row.rank)} / ${totalClassStudents}` : '—',
      },
      { label: 'Result Status', value: row.status.toUpperCase() },
    ];

    doc.setDrawColor(...gridLineRgb);
    doc.setLineWidth(0.25);
    metrics.forEach((m, i) => {
      const bx = innerX + i * colW;
      const isStatusTile = i === 5;
      if (!isBw && isStatusTile) {
        doc.setFillColor(...(isPass ? ([236, 253, 245] as [number, number, number]) : ([254, 242, 242] as [number, number, number])));
      } else if (isStatusTile) {
        doc.setFillColor(235, 235, 235);
      } else {
        doc.setFillColor(...zebraRgb);
      }
      doc.rect(bx, summaryY, colW, 12, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.3);
      doc.setTextColor(...mutedInkRgb);
      doc.text(m.label.toUpperCase(), bx + colW / 2, summaryY + 4, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      if (!isBw && isStatusTile) {
        doc.setTextColor(...(isPass ? ([15, 81, 50] as [number, number, number]) : ([185, 28, 28] as [number, number, number])));
      } else {
        doc.setTextColor(...inkRgb);
      }
      doc.text(m.value, bx + colW / 2, summaryY + 9.5, { align: 'center' });
    });

    // Remarks Line
    const remarksY = summaryY + 17;
    const remarkText = customRemarks[row.student.id] || row.remarks;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...primaryRgb);
    doc.text('Remarks:', innerX + 0.5, remarksY);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(...inkRgb);
    doc.text(remarkText.slice(0, 95), innerX + 16, remarksY);
    doc.setDrawColor(...gridLineRgb);
    doc.setLineWidth(0.2);
    doc.line(innerX + 15, remarksY + 1, innerX + innerW, remarksY + 1);

    // Signature Row
    const sigY = topY + CARD_H - 7.0;
    doc.setDrawColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([100, 116, 139] as [number, number, number])));
    doc.setLineWidth(0.25);
    doc.line(innerX + 4, sigY - 3.3, innerX + 54, sigY - 3.3);
    doc.line(innerX + 67, sigY - 3.3, innerX + 117, sigY - 3.3);
    doc.line(innerX + 130, sigY - 3.3, innerX + 180.8, sigY - 3.3);

    const drawInlineSig = (sig: SignatureAsset | null | undefined, centerX: number, lineY: number) => {
      if (!sig) return;
      try {
        const maxH = 6.2;
        const maxW = 28;
        const ratio = sig.width / Math.max(1, sig.height);
        let drawW = maxH * ratio;
        let drawH = maxH;
        if (drawW > maxW) {
          drawW = maxW;
          drawH = maxW / Math.max(0.1, ratio);
        }
        doc.addImage(sig.dataUrl, 'PNG', centerX - drawW / 2, lineY - drawH - 0.5, drawW, drawH);
      } catch {
        // Ignore invalid signature image
      }
    };

    const classIncharge = getClassInchargeInfo(settings, exam.classId, exam.section);
    drawInlineSig(inchargeSigAsset, innerX + 29, sigY - 3.3);
    drawInlineSig(headSigAsset, innerX + 155.4, sigY - 3.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...inkRgb);
    doc.text(
      classIncharge.name ? `Class Incharge (${classIncharge.name})` : 'Class Teacher Signature',
      innerX + 29,
      sigY,
      { align: 'center', maxWidth: 50 }
    );
    doc.text('Parent / Guardian Signature', innerX + 92, sigY, { align: 'center', maxWidth: 50 });
    doc.text(
      settings.headTeacherName ? `Head Teacher (${settings.headTeacherName})` : "Head Teacher's Signature",
      innerX + 155.4,
      sigY,
      { align: 'center', maxWidth: 52 }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(...mutedInkRgb);
    doc.text('Prepared by Ghulam Murtaza · 03457670878', CARD_X + CARD_W / 2, topY + CARD_H - 2.3, {
      align: 'center',
    });
  };

  // Pair up students: EXACTLY TWO RESULT CARDS PER A4 PORTRAIT PAGE
  for (let i = 0; i < rows.length; i += 2) {
    if (i > 0) {
      doc.addPage('a4', 'portrait');
    }

    // Top Card
    drawSingleCard(rows[i], TOP_Y);

    // Dashed Cutting Line between Top & Bottom Card
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(10, CUT_Y, 200, CUT_Y);
    doc.setLineDashPattern([], 0);

    doc.setFillColor(255, 255, 255);
    doc.rect(86, CUT_Y - 2.2, 38, 4.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    doc.text('CUT ALONG THIS LINE', 105, CUT_Y + 0.8, { align: 'center' });

    // Bottom Card (if second student exists on this page)
    if (rows[i + 1]) {
      drawSingleCard(rows[i + 1], BOTTOM_Y);
    }
  }

  const defaultName =
    rows.length === 1
      ? `Result_Card_${rows[0].student.rollNumber}_${rows[0].student.studentName}`
      : `Class_Result_Cards_2PerA4_${className}_${exam.section}_${exam.name}`;
  const safeName = (filename || defaultName).replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`${safeName.slice(0, 100)}.pdf`);
}

export async function generateSchoolSummaryPdf(
  settings: SchoolSettings,
  summaries: ClassResultSummary[]
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(15, 81, 50);
  doc.rect(0, 0, pageWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 9.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`SCHOOL-WIDE EXAMINATION RESULT SUMMARY  •  Session ${settings.defaultSession}`, pageWidth / 2, 16, {
    align: 'center',
  });

  const body = summaries.map((s, idx) => [
    idx + 1,
    s.exam.name,
    `${s.className} - ${s.exam.section}`,
    s.totalStudents,
    s.appearedStudents,
    s.absentStudents,
    s.passedStudents,
    s.failedStudents,
    `${s.passPercentage.toFixed(1)}%`,
    `${s.averagePercentage.toFixed(1)}%`,
    s.toppers[0] ? `${s.toppers[0].student.studentName} (${s.toppers[0].percentage.toFixed(1)}%)` : '—',
  ]);

  autoTable(doc, {
    startY: 27,
    head: [
      [
        'Sr.',
        'Examination',
        'Class / Sec',
        'Total',
        'Appeared',
        'Absent',
        'Pass',
        'Fail',
        'Pass %',
        'Avg %',
        'Class Topper',
      ],
    ],
    body,
    theme: 'grid',
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 81, 50], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.2 },
  });

  doc.save(`School_Wide_Result_Summary.pdf`);
}

/**
 * Generates a high-resolution A4 Portrait PDF directly in the browser by capturing
 * the rendered `.a4-sheet` DOM elements under the exact print stylesheet (`.pdf-export-mode`),
 * ensuring 1:1 fidelity with the browser print layout (2 Black & White cards per A4 page).
 */
export async function exportPrintSheetsToPdf(params: {
  containerEl: HTMLElement;
  filename: string;
  onProgress?: (current: number, total: number) => void;
}): Promise<number> {
  const { containerEl, filename, onProgress } = params;
  const sheets = Array.from(containerEl.querySelectorAll<HTMLElement>('.a4-sheet'));
  if (sheets.length === 0) {
    throw new Error('No result card sheets are currently visible to export.');
  }

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  // Activate print-identical geometry & hide .no-print placeholders while capturing
  containerEl.classList.add('pdf-export-mode');

  try {
    // Wait two animation frames so browser finishes applying print-mode reflow
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    // ~240 DPI for standard batches; scale gracefully for very large classes to keep mobile memory safe
    const pixelRatio = sheets.length > 20 ? 2 : 2.5;
    const captureFilter = (node: HTMLElement) =>
      !(node instanceof HTMLElement && node.classList.contains('no-print'));

    for (let i = 0; i < sheets.length; i++) {
      onProgress?.(i + 1, sheets.length);
      const sheetEl = sheets[i];

      let canvas: HTMLCanvasElement;
      try {
        canvas = await toCanvas(sheetEl, {
          pixelRatio,
          backgroundColor: '#ffffff',
          cacheBust: false,
          filter: captureFilter,
        });
      } catch {
        // Fallback when offline or external font stylesheets disallow CSS rule inspection
        canvas = await toCanvas(sheetEl, {
          pixelRatio,
          backgroundColor: '#ffffff',
          cacheBust: false,
          skipFonts: true,
          filter: captureFilter,
        });
      }

      const imgData = canvas.toDataURL('image/png');
      if (i > 0) {
        doc.addPage('a4', 'portrait');
      }
      doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');

      // Release backing buffer promptly for large multi-page class exports on mobile devices
      canvas.width = 0;
      canvas.height = 0;

      // Yield to UI thread so progress text stays responsive
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    const safeName = filename.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 100) || 'Result_Cards';
    doc.save(`${safeName}.pdf`);
    return sheets.length;
  } finally {
    containerEl.classList.remove('pdf-export-mode');
  }
}

/**
 * Generates crisp Black & White A4 Portrait Subject-Wise Manual Award Lists for offline/manual marking.
 * - Strictly preserves the EXACT Roll Number order (`naturalCompareRoll`) and column sequence
 *   (`Sr.`, `Roll No.`, `Student Name`, `Father's Name`) used in the Marks Entry Sheet so teachers
 *   can mark offline and enter marks back at the exact same row position.
 * - Starts every subject on its own fresh A4 Portrait page with generous hand-writing cell height.
 */
export async function generateSubjectWiseManualAwardListPdf(params: {
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  students: Student[];
  subjects?: ExamSubjectConfig[];
  includeSavedMarks?: boolean;
  markSheets?: MarkSheet[];
  extraBlankRows?: number;
}) {
  const {
    settings,
    exam,
    className,
    students,
    includeSavedMarks = false,
    markSheets = [],
    extraBlankRows = 0,
  } = params;

  // Strictly match MarksEntryView student sequence (Roll Number natural sort)
  const orderedStudents = students
    .filter((s) => s.classId === exam.classId && s.section === exam.section)
    .sort(compareStudentsByRoll);

  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));
  if (orderedStudents.length === 0 && safeExtraRows === 0) return;

  const baseSubjects = params.subjects && params.subjects.length > 0 ? params.subjects : exam.subjects;
  const targetSubjects = baseSubjects.filter(
    (sub) => (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0) > 0
  );

  if (targetSubjects.length === 0) return;

  const sheetById = new Map<string, MarkSheet>();
  if (includeSavedMarks) {
    for (const ms of markSheets) {
      if (ms.examId === exam.id) {
        sheetById.set(ms.id, ms);
      }
    }
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 10;
  const contentW = pageWidth - marginX * 2; // 190mm
  const logoData = await loadImageAsDataUrl(settings.logoUrl, true);

  targetSubjects.forEach((sub, subIdx) => {
    if (subIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
    const totalMarksLabel = String(subMax);

    const p1Sheet = includeSavedMarks
      ? sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 1))
      : undefined;
    const p2Sheet = includeSavedMarks
      ? sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 2))
      : undefined;

    const headRow: string[] = [
      'Sr.',
      'Roll No.',
      'Student Name',
      "Father's Name",
      'Total\nMarks',
      `Obtained\n(/${subMax})`,
      'Remarks / A',
    ];

    const bodyRows: (string | number)[][] = orderedStudents.map((stu, idx) => {
      let obtainedCell: string | number = '';
      if (includeSavedMarks) {
        const e1 = p1Sheet?.entries?.[stu.id];
        const e2 = p2Sheet?.entries?.[stu.id];
        const has1Num = typeof e1?.obtained === 'number';
        const has2Num = typeof e2?.obtained === 'number';
        if (has1Num || has2Num) {
          obtainedCell = (has1Num ? (e1!.obtained as number) : 0) + (has2Num ? (e2!.obtained as number) : 0);
        } else if (e1?.absent || e2?.absent) {
          obtainedCell = 'A';
        }
      }

      return [
        idx + 1,
        stu.rollNumber,
        stu.studentName,
        stu.fatherName,
        subMax,
        obtainedCell,
        '',
      ];
    });

    for (let extra = 0; extra < safeExtraRows; extra++) {
      const sr = orderedStudents.length + extra + 1;
      bodyRows.push([sr, '', '', '', subMax, '', '']);
    }

    const columnStyles: Record<number, Record<string, unknown>> = {
      0: { halign: 'center', cellWidth: 10 },
      1: { halign: 'center', cellWidth: 19, fontStyle: 'bold' },
      2: { halign: 'left', cellWidth: 48 },
      3: { halign: 'left', cellWidth: 44 },
      4: { halign: 'center', cellWidth: 18 },
      5: { halign: 'center', cellWidth: 27, fontStyle: 'bold' },
      6: { halign: 'center', cellWidth: 24 },
    };

    // Fit comfortably with generous handwriting height on A4 Portrait
    const totalRowCount = bodyRows.length;
    const rowMinHeight = totalRowCount > 34 ? 6.4 : totalRowCount > 26 ? 7.2 : 8.0;
    const bodyFontSize = totalRowCount > 34 ? 8.2 : 8.8;

    const drawSubjectPageHeader = () => {
      // Crisp B&W top banner
      if (logoData) {
        try {
          doc.addImage(logoData, 'JPEG', marginX, 8, 14, 14);
        } catch {
          // Ignore image errors
        }
      }

      doc.setTextColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      const titleSize = settings.schoolName.length > 46 ? 10.5 : 12;
      doc.setFontSize(titleSize);
      doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 13, {
        align: 'center',
        maxWidth: contentW - 28,
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(30, 30, 30);
      doc.text(
        includeSavedMarks
          ? 'SUBJECT-WISE AWARD LIST (ROLL NO. SEQUENCE)'
          : 'SUBJECT-WISE MANUAL AWARD LIST (FOR OFFLINE / MANUAL MARKING)',
        pageWidth / 2,
        18.5,
        { align: 'center' }
      );

      // Horizontal separator
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.5);
      doc.line(marginX, 22.5, pageWidth - marginX, 22.5);

      // Subject & Assessment Info Box
      const boxY = 24.5;
      const boxH = 14.5;
      doc.setFillColor(246, 246, 246);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(marginX, boxY, contentW, boxH, 'FD');

      doc.setFontSize(8.5);
      doc.setTextColor(0, 0, 0);

      // Row 1 inside info box
      doc.setFont('helvetica', 'bold');
      doc.text('Subject:', marginX + 2.5, boxY + 5.2);
      doc.setFontSize(9.5);
      doc.text(sub.subjectName.toUpperCase().slice(0, 28), marginX + 17.5, boxY + 5.2);

      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'bold');
      doc.text('Class / Sec:', marginX + 78, boxY + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.text(`${className} — Sec ${exam.section}`, marginX + 98, boxY + 5.2);

      doc.setFont('helvetica', 'bold');
      doc.text('Session:', marginX + 146, boxY + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.text(exam.session, marginX + 161.5, boxY + 5.2);

      // Row 2 inside info box
      doc.setFont('helvetica', 'bold');
      doc.text('Exam:', marginX + 2.5, boxY + 11.2);
      doc.setFont('helvetica', 'normal');
      doc.text(exam.name.slice(0, 28), marginX + 14.5, boxY + 11.2);

      doc.setFont('helvetica', 'bold');
      doc.text('Total Marks:', marginX + 78, boxY + 11.2);
      doc.setFont('helvetica', 'normal');
      doc.text(totalMarksLabel.slice(0, 32), marginX + 98.5, boxY + 11.2);

      doc.setFont('helvetica', 'bold');
      doc.text('Teacher:', marginX + 146, boxY + 11.2);
      doc.setFont('helvetica', 'normal');
      doc.text('________________', marginX + 160.5, boxY + 11.2);
    };

    const drawSubjectPageFooter = (pageNum: number) => {
      // Manual tally strip
      const tallyY = pageHeight - 23;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      doc.setFillColor(250, 250, 250);
      doc.rect(marginX, tallyY, contentW, 7.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(0, 0, 0);
      doc.text(
        `Total Students: ${orderedStudents.length}     |     Present: _______     |     Absent: _______     |     Pass: _______     |     Fail: _______`,
        pageWidth / 2,
        tallyY + 5,
        { align: 'center' }
      );

      // Signature row
      const sigY = pageHeight - 9.5;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      doc.line(marginX, sigY - 3.2, marginX + 54, sigY - 3.2);
      doc.line(marginX + 68, sigY - 3.2, marginX + 122, sigY - 3.2);
      doc.line(marginX + 136, sigY - 3.2, pageWidth - marginX, sigY - 3.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(0, 0, 0);
      doc.text('Subject Teacher Signature', marginX + 27, sigY, { align: 'center' });
      doc.text('Class Teacher Signature', marginX + 95, sigY, { align: 'center' });
      doc.text(
        settings.headTeacherName
          ? `Head Teacher (${settings.headTeacherName})`
          : 'Head Teacher Signature',
        marginX + 163,
        sigY,
        { align: 'center', maxWidth: 54 }
      );

      // Sequence guarantee micro-footer
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(65, 65, 65);
      doc.text(
        `Roll No. Sequence Matches System Marks Entry Sheet  •  Subject: ${sub.subjectName} (${subIdx + 1}/${targetSubjects.length})  •  Page ${pageNum}  •  Prepared by Ghulam Murtaza · 03457670878`,
        pageWidth / 2,
        pageHeight - 4.2,
        { align: 'center' }
      );
    };

    autoTable(doc, {
      startY: 42,
      head: [headRow],
      body: bodyRows,
      theme: 'grid',
      tableWidth: contentW,
      margin: { top: 42, left: marginX, right: marginX, bottom: 28 },
      styles: {
        fontSize: bodyFontSize,
        cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
        minCellHeight: rowMinHeight,
        valign: 'middle',
        lineColor: [30, 30, 30],
        lineWidth: 0.25,
        textColor: [0, 0, 0],
      },
      headStyles: {
        fillColor: [232, 232, 232],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        lineColor: [0, 0, 0],
        lineWidth: 0.3,
        minCellHeight: 9,
      },
      alternateRowStyles: {
        fillColor: [250, 250, 250],
      },
      columnStyles,
      didDrawPage: (data) => {
        drawSubjectPageHeader();
        drawSubjectPageFooter(data.pageNumber);
      },
    });
  });

  const subjectTag =
    targetSubjects.length === 1 ? targetSubjects[0].subjectName : 'All_Subjects';
  const modeTag = includeSavedMarks ? 'With_Marks' : 'Manual_Blank';
  const safeName = `Subject_Award_List_${className}_${exam.section}_${subjectTag}_${modeTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 95);
  doc.save(`${safeName}.pdf`);
}

/**
 * Generates a crisp Black & White A4/Legal Landscape Class-Wise Empty Award List PDF
 * with blank mark columns for every subject, strictly preserving Roll Number order.
 */
export async function generateClassWiseEmptyAwardListPdf(params: {
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  students: Student[];
  extraBlankRows?: number;
}) {
  const {
    settings,
    exam,
    className,
    students,
    extraBlankRows = 0,
  } = params;

  const orderedStudents = students
    .filter((s) => s.classId === exam.classId && s.section === exam.section)
    .sort(compareStudentsByRoll);

  const scopedSubjects = getActiveSubjectsForScope(exam, 'combined');
  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));

  if (scopedSubjects.length === 0 || (orderedStudents.length === 0 && safeExtraRows === 0)) {
    return;
  }

  const subjectColCount = scopedSubjects.length;

  const format = subjectColCount > 10 ? 'legal' : 'a4';
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const contentW = pageWidth - marginX * 2;
  const logoData = await loadImageAsDataUrl(settings.logoUrl, true);

  const grandTotal = scopedSubjects.reduce(
    (sum, sub) => sum + (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0),
    0
  );

  const headRow1: {
    content: string;
    colSpan?: number;
    rowSpan?: number;
    styles?: Record<string, unknown>;
  }[] = [
    { content: 'Sr.', styles: { halign: 'center', valign: 'middle' } },
    { content: 'Roll\nNo.', styles: { halign: 'center', valign: 'middle' } },
    { content: 'Student Name', styles: { halign: 'left', valign: 'middle' } },
    { content: "Father's Name", styles: { halign: 'left', valign: 'middle' } },
  ];

  for (const sub of scopedSubjects) {
    const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
    headRow1.push({
      content: `${sub.subjectName}\n(/${subMax})`,
      styles: { halign: 'center', valign: 'middle' },
    });
  }

  headRow1.push(
    { content: `Obt.\n(/${grandTotal})`, styles: { halign: 'center', valign: 'middle' } },
    { content: '%', styles: { halign: 'center', valign: 'middle' } },
    { content: 'Grd', styles: { halign: 'center', valign: 'middle' } },
    { content: 'Rank', styles: { halign: 'center', valign: 'middle' } },
    { content: 'Remarks', styles: { halign: 'center', valign: 'middle' } }
  );

  const blankSubjectCells = () => scopedSubjects.map(() => '');

  const bodyRows: (string | number)[][] = orderedStudents.map((stu, idx) => [
    idx + 1,
    stu.rollNumber,
    stu.studentName,
    stu.fatherName,
    ...blankSubjectCells(),
    '',
    '',
    '',
    '',
    '',
  ]);

  for (let extra = 0; extra < safeExtraRows; extra++) {
    bodyRows.push([
      orderedStudents.length + extra + 1,
      '',
      '',
      '',
      ...blankSubjectCells(),
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  const baseFontSize = subjectColCount > 14 ? 6.5 : subjectColCount > 9 ? 7.2 : 8.0;
  const rowMinHeight = bodyRows.length > 26 ? 6.2 : 7.2;

  const drawHeader = () => {
    if (logoData) {
      try {
        doc.addImage(logoData, 'JPEG', marginX, 6, 13, 13);
      } catch {
        // Ignore image errors
      }
    }

    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 10.5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(30, 30, 30);
    doc.text(
      `CLASS-WISE EMPTY AWARD LIST  •  ${exam.name}  •  ${className} (Section ${exam.section})`,
      pageWidth / 2,
      15.8,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(
      `Session: ${exam.session}${exam.examDate ? `  •  Exam Date: ${exam.examDate}` : ''}  •  Grand Total: ${grandTotal}  •  Students: ${orderedStudents.length}  •  Roll No. Sequence`,
      pageWidth / 2,
      20.2,
      { align: 'center' }
    );

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.45);
    doc.line(marginX, 22, pageWidth - marginX, 22);
  };

  autoTable(doc, {
    startY: 24.5,
    head: [headRow1],
    body: bodyRows,
    theme: 'grid',
    tableWidth: contentW,
    margin: { top: 24.5, left: marginX, right: marginX, bottom: 22 },
    styles: {
      fontSize: baseFontSize,
      cellPadding: subjectColCount > 10 ? 1.1 : 1.6,
      minCellHeight: rowMinHeight,
      valign: 'middle',
      lineColor: [30, 30, 30],
      lineWidth: 0.22,
      textColor: [0, 0, 0],
    },
    headStyles: {
      fillColor: [232, 232, 232],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: 0.28,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { halign: 'center', cellWidth: 14, fontStyle: 'bold' },
      2: { halign: 'left', cellWidth: subjectColCount > 10 ? 30 : 38 },
      3: { halign: 'left', cellWidth: subjectColCount > 10 ? 28 : 35 },
    },
    didDrawPage: (data) => {
      drawHeader();

      // Tally bar
      const tallyY = pageHeight - 19;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.22);
      doc.setFillColor(248, 248, 248);
      doc.rect(marginX, tallyY, contentW, 6.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(0, 0, 0);
      doc.text(
        `Total Students: ${orderedStudents.length}     |     Present: _______     |     Absent: _______     |     Passed: _______     |     Failed: _______     |     Pass %: _______`,
        pageWidth / 2,
        tallyY + 4.2,
        { align: 'center' }
      );

      // Signatures
      const sigY = pageHeight - 7.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.text('Class Teacher Signature: _______________________', marginX, sigY);
      doc.text(
        `Head Teacher (${settings.headTeacherName || 'Signature'}): _______________________`,
        pageWidth - marginX,
        sigY,
        { align: 'right' }
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(70, 70, 70);
      doc.text(
        `Page ${data.pageNumber}  •  Prepared by Ghulam Murtaza · 03457670878`,
        pageWidth / 2,
        pageHeight - 3.2,
        { align: 'center' }
      );
    },
  });

  const safeName = `Empty_Class_Award_List_${className}_${exam.section}_${exam.name}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 95);
  doc.save(`${safeName}.pdf`);
}

export interface PortraitRegisterClassEntry {
  exam: Examination;
  className: string;
  subjects?: ExamSubjectConfig[];
}

/**
 * Auto-generates a complete Black & White A4 Portrait Subject-Wise Empty Award List Register PDF
 * across one or multiple classes using registered students and active class subjects.
 * - Strictly NO marks filled in (clean empty boxes ready for pen/register entry).
 * - Starts every subject of every class on a fresh A4 Portrait page.
 * - Optional Register Cover & Index Page listing all classes, assessments, student counts, and subjects.
 */
export async function generatePortraitEmptyRegisterPdf(params: {
  settings: SchoolSettings;
  entries: PortraitRegisterClassEntry[];
  students: Student[];
  extraBlankRows?: number;
  includeCoverPage?: boolean;
  registerTitle?: string;
}) {
  const {
    settings,
    entries,
    students,
    extraBlankRows = 0,
    includeCoverPage = true,
    registerTitle,
  } = params;

  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));

  // Build resolved list of all (class -> subjects -> students) pages
  const preparedEntries = entries
    .map((entry) => {
      const orderedStudents = students
        .filter((s) => s.classId === entry.exam.classId && s.section === entry.exam.section)
        .sort(compareStudentsByRoll);

      const baseSubjects =
        entry.subjects && entry.subjects.length > 0 ? entry.subjects : entry.exam.subjects;
      const targetSubjects = baseSubjects.filter(
        (sub) => (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0) > 0
      );

      return {
        ...entry,
        orderedStudents,
        targetSubjects,
      };
    })
    .filter(
      (e) =>
        e.targetSubjects.length > 0 && (e.orderedStudents.length > 0 || safeExtraRows > 0)
    );

  if (preparedEntries.length === 0) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 10;
  const contentW = pageWidth - marginX * 2; // 190mm
  const logoData = await loadImageAsDataUrl(settings.logoUrl, true);

  let isFirstPage = true;

  // Optional Register Cover & Index Page (great for binding a physical school examination register)
  if (includeCoverPage) {
    isFirstPage = false;

    // Outer double register border
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.9);
    doc.rect(8, 8, pageWidth - 16, pageHeight - 16, 'S');
    doc.setLineWidth(0.3);
    doc.rect(10.5, 10.5, pageWidth - 21, pageHeight - 21, 'S');

    let cursorY = 24;
    if (logoData) {
      try {
        doc.addImage(logoData, 'JPEG', pageWidth / 2 - 12, cursorY, 24, 24);
        cursorY += 29;
      } catch {
        cursorY += 4;
      }
    }

    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(settings.schoolName.length > 44 ? 13 : 15);
    doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, cursorY, {
      align: 'center',
      maxWidth: contentW - 14,
    });
    cursorY += 9;

    doc.setFontSize(12);
    doc.text(
      (registerTitle || 'SUBJECT-WISE EMPTY AWARD LIST REGISTER').toUpperCase(),
      pageWidth / 2,
      cursorY,
      { align: 'center' }
    );
    cursorY += 6.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(40, 40, 40);
    const totalSheets = preparedEntries.reduce((acc, e) => acc + e.targetSubjects.length, 0);
    const totalStudentsAll = preparedEntries.reduce((acc, e) => acc + e.orderedStudents.length, 0);
    doc.text(
      `Academic Session: ${settings.defaultSession}   •   Classes / Sections: ${preparedEntries.length}   •   Subject Sheets: ${totalSheets}   •   Total Students: ${totalStudentsAll}`,
      pageWidth / 2,
      cursorY,
      { align: 'center', maxWidth: contentW - 10 }
    );
    cursorY += 5;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.5);
    doc.line(16, cursorY, pageWidth - 16, cursorY);
    cursorY += 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('REGISTER INDEX (CLASS & SUBJECT SHEETS)', 16, cursorY);
    cursorY += 3;

    const indexBody = preparedEntries.map((entry, idx) => [
      idx + 1,
      `${entry.className} (Sec ${entry.exam.section})`,
      entry.exam.name,
      entry.orderedStudents.length,
      entry.targetSubjects.length,
      entry.targetSubjects.map((s) => s.subjectName).join(', '),
    ]);

    autoTable(doc, {
      startY: cursorY,
      head: [['Sr.', 'Class / Section', 'Assessment', 'Students', 'Sheets', 'Subjects Included']],
      body: indexBody,
      theme: 'grid',
      tableWidth: pageWidth - 32,
      margin: { left: 16, right: 16, bottom: 32 },
      styles: {
        fontSize: 8.2,
        cellPadding: 2,
        lineColor: [30, 30, 30],
        lineWidth: 0.25,
        textColor: [0, 0, 0],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [232, 232, 232],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        lineColor: [0, 0, 0],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { halign: 'left', cellWidth: 32, fontStyle: 'bold' },
        2: { halign: 'left', cellWidth: 34 },
        3: { halign: 'center', cellWidth: 16 },
        4: { halign: 'center', cellWidth: 14 },
        5: { halign: 'left' },
      },
    });

    // Cover footer signatures
    const coverSigY = pageHeight - 20;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.line(20, coverSigY - 3.5, 82, coverSigY - 3.5);
    doc.line(pageWidth - 82, coverSigY - 3.5, pageWidth - 20, coverSigY - 3.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text('Examination In-Charge', 51, coverSigY, { align: 'center' });
    doc.text(
      settings.headTeacherName
        ? `Head Teacher (${settings.headTeacherName})`
        : 'Head Teacher Signature',
      pageWidth - 51,
      coverSigY,
      { align: 'center' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(75, 75, 75);
    doc.text('Prepared by Ghulam Murtaza · 03457670878', pageWidth / 2, pageHeight - 11.5, {
      align: 'center',
    });
  }

  // Render every subject of every class on a fresh A4 Portrait register page (NO marks)
  for (const entry of preparedEntries) {
    const { exam, className, orderedStudents, targetSubjects } = entry;

    targetSubjects.forEach((sub, subIdx) => {
      if (!isFirstPage) {
        doc.addPage('a4', 'portrait');
      }
      isFirstPage = false;

      const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      const totalMarksLabel = String(subMax);

      const headRow: string[] = [
        'Sr.',
        'Roll No.',
        'Student Name',
        "Father's Name",
        'Total\nMarks',
        `Obtained\n(/${subMax})`,
        'Remarks / A',
      ];

      // Always strictly empty mark cells (NO marks)
      const bodyRows: (string | number)[][] = orderedStudents.map((stu, idx) => [
        idx + 1,
        stu.rollNumber,
        stu.studentName,
        stu.fatherName,
        subMax,
        '',
        '',
      ]);

      for (let extra = 0; extra < safeExtraRows; extra++) {
        const sr = orderedStudents.length + extra + 1;
        bodyRows.push([sr, '', '', '', subMax, '', '']);
      }

      const columnStyles: Record<number, Record<string, unknown>> = {
        0: { halign: 'center', cellWidth: 10 },
        1: { halign: 'center', cellWidth: 19, fontStyle: 'bold' },
        2: { halign: 'left', cellWidth: 48 },
        3: { halign: 'left', cellWidth: 44 },
        4: { halign: 'center', cellWidth: 18 },
        5: { halign: 'center', cellWidth: 27 },
        6: { halign: 'center', cellWidth: 24 },
      };

      const totalRowCount = bodyRows.length;
      const rowMinHeight = totalRowCount > 34 ? 6.4 : totalRowCount > 26 ? 7.2 : 8.0;
      const bodyFontSize = totalRowCount > 34 ? 8.2 : 8.8;

      const drawRegisterHeader = () => {
        if (logoData) {
          try {
            doc.addImage(logoData, 'JPEG', marginX, 8, 14, 14);
          } catch {
            // Ignore image errors
          }
        }

        doc.setTextColor(0, 0, 0);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(settings.schoolName.length > 46 ? 10.5 : 12);
        doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 13, {
          align: 'center',
          maxWidth: contentW - 28,
        });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(30, 30, 30);
        doc.text(
          'SUBJECT-WISE EMPTY AWARD LIST REGISTER (PORTRAIT)',
          pageWidth / 2,
          18.5,
          { align: 'center' }
        );

        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.5);
        doc.line(marginX, 22.5, pageWidth - marginX, 22.5);

        const boxY = 24.5;
        const boxH = 14.5;
        doc.setFillColor(246, 246, 246);
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.28);
        doc.rect(marginX, boxY, contentW, boxH, 'FD');

        doc.setFontSize(8.5);
        doc.setTextColor(0, 0, 0);

        // Row 1
        doc.setFont('helvetica', 'bold');
        doc.text('Subject:', marginX + 2.5, boxY + 5.2);
        doc.setFontSize(9.5);
        doc.text(sub.subjectName.toUpperCase().slice(0, 28), marginX + 17.5, boxY + 5.2);

        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        doc.text('Class / Sec:', marginX + 78, boxY + 5.2);
        doc.setFont('helvetica', 'normal');
        doc.text(`${className} — Sec ${exam.section}`, marginX + 98, boxY + 5.2);

        doc.setFont('helvetica', 'bold');
        doc.text('Session:', marginX + 146, boxY + 5.2);
        doc.setFont('helvetica', 'normal');
        doc.text(exam.session, marginX + 161.5, boxY + 5.2);

        // Row 2
        doc.setFont('helvetica', 'bold');
        doc.text('Assessment:', marginX + 2.5, boxY + 11.2);
        doc.setFont('helvetica', 'normal');
        doc.text(exam.name.slice(0, 26), marginX + 22, boxY + 11.2);

        doc.setFont('helvetica', 'bold');
        doc.text('Total Marks:', marginX + 78, boxY + 11.2);
        doc.setFont('helvetica', 'normal');
        doc.text(totalMarksLabel.slice(0, 32), marginX + 98.5, boxY + 11.2);

        doc.setFont('helvetica', 'bold');
        doc.text('Teacher:', marginX + 146, boxY + 11.2);
        doc.setFont('helvetica', 'normal');
        doc.text('________________', marginX + 160.5, boxY + 11.2);
      };

      const drawRegisterFooter = (pageNum: number) => {
        const tallyY = pageHeight - 23;
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.25);
        doc.setFillColor(250, 250, 250);
        doc.rect(marginX, tallyY, contentW, 7.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(0, 0, 0);
        doc.text(
          `Total Students: ${orderedStudents.length}     |     Present: _______     |     Absent: _______     |     Pass: _______     |     Fail: _______`,
          pageWidth / 2,
          tallyY + 5,
          { align: 'center' }
        );

        const sigY = pageHeight - 9.5;
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.25);
        doc.line(marginX, sigY - 3.2, marginX + 54, sigY - 3.2);
        doc.line(marginX + 68, sigY - 3.2, marginX + 122, sigY - 3.2);
        doc.line(marginX + 136, sigY - 3.2, pageWidth - marginX, sigY - 3.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(0, 0, 0);
        doc.text('Subject Teacher Signature', marginX + 27, sigY, { align: 'center' });
        doc.text('Class Teacher Signature', marginX + 95, sigY, { align: 'center' });
        doc.text(
          settings.headTeacherName
            ? `Head Teacher (${settings.headTeacherName})`
            : 'Head Teacher Signature',
          marginX + 163,
          sigY,
          { align: 'center', maxWidth: 54 }
        );

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(65, 65, 65);
        doc.text(
          `${className} (Sec ${exam.section})  •  ${exam.name}  •  ${sub.subjectName} (${subIdx + 1}/${targetSubjects.length})  •  Page ${pageNum}  •  Prepared by Ghulam Murtaza · 03457670878`,
          pageWidth / 2,
          pageHeight - 4.2,
          { align: 'center' }
        );
      };

      autoTable(doc, {
        startY: 42,
        head: [headRow],
        body: bodyRows,
        theme: 'grid',
        tableWidth: contentW,
        margin: { top: 42, left: marginX, right: marginX, bottom: 28 },
        styles: {
          fontSize: bodyFontSize,
          cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
          minCellHeight: rowMinHeight,
          valign: 'middle',
          lineColor: [30, 30, 30],
          lineWidth: 0.25,
          textColor: [0, 0, 0],
        },
        headStyles: {
          fillColor: [232, 232, 232],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center',
          valign: 'middle',
          lineColor: [0, 0, 0],
          lineWidth: 0.3,
          minCellHeight: 9,
        },
        alternateRowStyles: {
          fillColor: [250, 250, 250],
        },
        columnStyles,
        didDrawPage: (data) => {
          drawRegisterHeader();
          drawRegisterFooter(data.pageNumber);
        },
      });
    });
  }

  const tag =
    preparedEntries.length === 1
      ? `${preparedEntries[0].className}_Sec_${preparedEntries[0].exam.section}_${preparedEntries[0].exam.name}`
      : `All_Classes_${preparedEntries.length}_Exams`;
  const safeName = `Empty_Award_Register_Portrait_${tag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 95);
  doc.save(`${safeName}.pdf`);
}

/**
 * Generates an official A4 Portrait PDF Report of Registered & Active Site Users
 * (accessible to all signed-in users, zero PII).
 */
export async function generateSiteUsersReportPdf(params: {
  settings: SchoolSettings;
  stats: SiteUserStats;
}) {
  const { settings, stats } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageWidth - marginX * 2;
  const logoData = await loadImageAsDataUrl(settings.logoUrl, false);

  if (logoData) {
    try {
      doc.addImage(logoData, 'JPEG', marginX, 10, 15, 15);
    } catch {
      // Ignore image errors
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 81, 50);
  doc.text(settings.schoolName.toUpperCase(), pageWidth / 2, 15, {
    align: 'center',
    maxWidth: contentW - 32,
  });

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('SITE USERS & ACTIVITY REPORT', pageWidth / 2, 21.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Generated on ${new Date().toISOString().slice(0, 10)}  •  Active Date Reference: ${stats.activeTodayDate}`,
    pageWidth / 2,
    26.5,
    { align: 'center' }
  );

  doc.setDrawColor(15, 81, 50);
  doc.setLineWidth(0.5);
  doc.line(marginX, 29, pageWidth - marginX, 29);

  // KPI Summary Boxes
  const kpis = [
    { label: 'TOTAL SITE USERS', value: String(stats.totalUsers) },
    { label: 'ACTIVE TODAY', value: String(stats.activeTodayCount) },
    { label: 'ACTIVE LAST 7 DAYS', value: String(stats.activeLast7DaysCount) },
    { label: 'SCHOOL WORKSPACES', value: String(stats.totalWorkspaces) },
  ];
  const cardGap = 4;
  const cardW = (contentW - cardGap * 3) / 4;
  const kpiY = 34;

  kpis.forEach((k, i) => {
    const x = marginX + i * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, kpiY, cardW, 18, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + cardW / 2, kpiY + 6, { align: 'center' });
    doc.setFontSize(14);
    doc.setTextColor(15, 81, 50);
    doc.text(k.value, x + cardW / 2, kpiY + 14, { align: 'center' });
  });

  // Monthly Signups Breakdown Table
  let nextY = 58;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Monthly New User Signups', marginX, nextY);

  const monthRows =
    stats.monthlySignups.length > 0
      ? stats.monthlySignups.map((m, idx) => [idx + 1, m.month, m.count])
      : [[1, stats.activeTodayDate.slice(0, 7), stats.totalUsers]];

  autoTable(doc, {
    startY: nextY + 2.5,
    head: [['Sr.', 'Month (YYYY-MM)', 'New Registered Users']],
    body: monthRows,
    theme: 'grid',
    tableWidth: contentW,
    margin: { left: marginX, right: marginX },
    styles: { fontSize: 8.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 81, 50], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 14 },
      1: { halign: 'center' },
      2: { halign: 'center', cellWidth: 45, fontStyle: 'bold' },
    },
  });

  const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  nextY = (lastTable?.finalY ?? nextY + 30) + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Recent User Activity (Non-PII Summary)', marginX, nextY);

  const activityRows =
    stats.recentActivity.length > 0
      ? stats.recentActivity.map((u, idx) => [
          idx + 1,
          u.name,
          u.accountRole,
          u.joinedDate,
          u.lastActiveDate,
        ])
      : [[1, 'Active School User', 'Teacher', stats.activeTodayDate, stats.activeTodayDate]];

  autoTable(doc, {
    startY: nextY + 2.5,
    head: [['Sr.', 'User Display Name', 'Account Role', 'Joined Date', 'Last Active']],
    body: activityRows,
    theme: 'grid',
    tableWidth: contentW,
    margin: { left: marginX, right: marginX, bottom: 20 },
    styles: { fontSize: 8.2, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 81, 50], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      2: { halign: 'center', cellWidth: 32 },
      3: { halign: 'center', cellWidth: 28 },
      4: { halign: 'center', cellWidth: 28 },
    },
    didDrawPage: (data) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Prepared by Ghulam Murtaza · 03457670878  •  Page ${data.pageNumber}`,
        pageWidth / 2,
        pageHeight - 8,
        { align: 'center' }
      );
    },
  });

  doc.save(`Site_Users_Report_${stats.activeTodayDate}.pdf`);
}

