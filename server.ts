import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase web config to verify caller ID tokens against this project
interface FirebaseAppletConfig {
  projectId?: string;
  apiKey?: string;
}

let firebaseConfig: FirebaseAppletConfig = {};
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseAppletConfig;
  }
} catch {
  firebaseConfig = {};
}

async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<{ uid: string; email?: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) return null;
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    };
    const user = data.users?.[0];
    if (!user?.localId || user.emailVerified === false) return null;
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

interface IncomingStudentRoster {
  id: string;
  rollNumber: string;
  studentName: string;
  fatherName: string;
}

interface IncomingSubjectSpec {
  subjectId: string;
  subjectName: string;
  maxMarks: number;
}

interface ScanAwardListRequestBody {
  imageBase64?: unknown;
  mimeType?: unknown;
  scanMode?: unknown;
  className?: unknown;
  section?: unknown;
  examName?: unknown;
  subjectName?: unknown;
  maxMarks?: unknown;
  paper1Max?: unknown;
  paper2Max?: unknown;
  students?: unknown;
  subjects?: unknown;
}

interface ExtractedSubjectCell {
  subjectId?: string;
  subjectName?: string;
  marksCell?: string;
}

interface ExtractedRow {
  srNo?: string | number;
  studentId?: string;
  rollNumber?: string;
  studentName?: string;
  marksCell?: string;
  totalCell?: string;
  remarksCell?: string;
  subjectCells?: ExtractedSubjectCell[];
  confidence?: string;
  note?: string;
}

interface GeminiScanResponse {
  detectedClass?: string;
  detectedSubject?: string;
  detectedExam?: string;
  detectedSheetType?: string;
  sheetSummary?: string;
  rows?: ExtractedRow[];
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampMarksBound(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(500, Math.round(n * 100) / 100);
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Per-user sliding window rate limiter (30 scans per 10 minutes per verified account)
const SCAN_RATE_WINDOW_MS = 10 * 60 * 1000;
const SCAN_RATE_MAX_REQUESTS = 30;
const userScanTimestamps = new Map<string, number[]>();

function checkUserScanRateLimit(uid: string): boolean {
  const now = Date.now();
  const prev = userScanTimestamps.get(uid) || [];
  const recent = prev.filter((ts) => now - ts < SCAN_RATE_WINDOW_MS);
  if (recent.length >= SCAN_RATE_MAX_REQUESTS) {
    userScanTimestamps.set(uid, recent);
    return false;
  }
  recent.push(now);
  userScanTimestamps.set(uid, recent);
  return true;
}

function normalizeRollDigits(roll: string): string {
  const ascii = toAsciiDigits(roll).trim().toLowerCase();
  const compact = ascii.replace(/[^a-z0-9]/g, '');
  const stripped = compact.replace(/^0+(?=\d)/, '');
  return stripped || compact || ascii;
}

function normalizePersonName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


// Convert Urdu/Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII 0-9
function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

function isAbsentToken(raw: string): boolean {
  const s = raw.trim().toLowerCase().replace(/[.\s_-]+/g, '');
  if (!s) return false;
  return (
    s === 'a' ||
    s === 'ab' ||
    s === 'abs' ||
    s === 'absent' ||
    s === 'غائب' ||
    s === 'غ'
  );
}

function parseHandwrittenCell(raw: string): {
  marks: number | null;
  absent: boolean;
  ambiguousNote: string;
} {
  const trimmed = toAsciiDigits(raw || '').trim();
  if (!trimmed || /^[-–—_./]+$/.test(trimmed)) {
    return { marks: null, absent: false, ambiguousNote: '' };
  }

  if (isAbsentToken(trimmed)) {
    return { marks: null, absent: true, ambiguousNote: '' };
  }

  // Handle slashed marks like "42/50" or "38.5 / 50" -> take obtained numerator
  const slashMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*\/\s*\d+(?:\.\d+)?$/);
  if (slashMatch) {
    const val = parseFloat(slashMatch[1]);
    if (Number.isFinite(val)) {
      return { marks: Math.round(val * 100) / 100, absent: false, ambiguousNote: '' };
    }
  }

  // Standard clean number (e.g. "42", "38.5", "09")
  const cleanNumMatch = trimmed.match(/^(\d+(?:\.\d+)?)$/);
  if (cleanNumMatch) {
    const val = parseFloat(cleanNumMatch[1]);
    if (Number.isFinite(val)) {
      return { marks: Math.round(val * 100) / 100, absent: false, ambiguousNote: '' };
    }
  }

  // Number embedded with minor noise (e.g. "42*" or "42 marks")
  const embeddedMatch = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (embeddedMatch) {
    const val = parseFloat(embeddedMatch[1]);
    if (Number.isFinite(val)) {
      return {
        marks: Math.round(val * 100) / 100,
        absent: false,
        ambiguousNote: `Verify cell text "${trimmed}"`,
      };
    }
  }

  return { marks: null, absent: false, ambiguousNote: `Unrecognized cell text "${trimmed}"` };
}

function extractJsonObject(rawText: string): GeminiScanResponse {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as GeminiScanResponse;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as GeminiScanResponse;
    }
    throw new Error('Invalid JSON response');
  }
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function computeNameSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizePersonName(aRaw);
  const b = normalizePersonName(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const charSim = 1 - levenshteinDistance(a, b) / maxLen;

  const aTokens = a.split(' ').filter((t) => t.length >= 2);
  const bTokens = b.split(' ').filter((t) => t.length >= 2);
  if (aTokens.length === 0 || bTokens.length === 0) return charSim;

  let matchedTokens = 0;
  for (const at of aTokens) {
    if (
      bTokens.some(
        (bt) => bt === at || (at.length >= 3 && bt.length >= 3 && levenshteinDistance(at, bt) <= 1)
      )
    ) {
      matchedTokens++;
    }
  }
  const tokenSim = (2 * matchedTokens) / (aTokens.length + bTokens.length);
  return Math.max(charSim, tokenSim);
}

interface RosterMatchOutcome {
  student?: IncomingStudentRoster;
  note: string;
  forceNeedsReview: boolean;
  mismatchReason?: string;
}

const SUBJECT_ALIAS_PAIRS: [string[], string[]][] = [
  [['math', 'maths', 'mathematics'], ['mathematics', 'math', 'maths']],
  [['eng', 'english'], ['english']],
  [['sci', 'science', 'g sci', 'gen sci', 'gen science', 'general science'], ['general science', 'science']],
  [['comp', 'computer', 'cs', 'comp sci', 'computer sci', 'computer science'], ['computer science', 'computer education', 'computer']],
  [['isl', 'islamiat', 'islamiyat', 'islamic studies', 'islamic st'], ['islamiat', 'islamiyat', 'islamic studies']],
  [['pak', 'pst', 'pak st', 'pak studies', 'pakistan studies'], ['pakistan studies']],
  [['sst', 's st', 'soc st', 'social st', 'social studies'], ['social studies', 'history geography']],
  [['gk', 'g k', 'gen knowledge', 'general knowledge'], ['general knowledge']],
  [['bio', 'biology'], ['biology']],
  [['chem', 'chemistry'], ['chemistry']],
  [['phy', 'physics'], ['physics']],
  [['tarjuma', 'tarjuma tul quran', 'tarjumatul quran', 'quran', 'nazra', 'nazra quran'], ['tarjuma tul quran', 'tarjuma e quran', 'nazra quran', 'islamic studies']],
];

function findMatchingSubjectSpec(
  scId: string,
  scName: string,
  subjectSpecs: IncomingSubjectSpec[],
  subjectById: Map<string, IncomingSubjectSpec>,
  subjectByNormName: Map<string, IncomingSubjectSpec>
): IncomingSubjectSpec | undefined {
  if (scId && subjectById.has(scId)) return subjectById.get(scId);
  const norm = normalizePersonName(scName);
  if (!norm) return undefined;
  if (subjectByNormName.has(norm)) return subjectByNormName.get(norm);

  // Check alias groups uniquely
  for (const [aliases, targets] of SUBJECT_ALIAS_PAIRS) {
    if (aliases.includes(norm) || aliases.some((a) => norm.startsWith(`${a} `) || norm.endsWith(` ${a}`))) {
      const aliasMatches = subjectSpecs.filter((s) => {
        const sn = normalizePersonName(s.subjectName);
        return targets.includes(sn) || aliases.includes(sn) || targets.some((t) => sn.includes(t));
      });
      if (aliasMatches.length === 1) return aliasMatches[0];
    }
  }

  // Unique best fuzzy match
  let best: IncomingSubjectSpec | undefined;
  let bestScore = 0;
  let secondScore = 0;
  for (const s of subjectSpecs) {
    const score = computeNameSimilarity(norm, s.subjectName);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = s;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  if (best && bestScore >= 0.72 && (bestScore >= 0.85 || bestScore - secondScore >= 0.1)) {
    return best;
  }
  return undefined;
}

/**
 * Matches a scanned table row to the official roster WITHOUT blindly trusting
 * LLM-copied studentId (which can shift by 1 row on dense tables) and WITHOUT
 * silently corrupting another class when Roll Numbers collide (1, 2, 3...).
 */
function matchScannedRowToRoster(params: {
  candidateId: string;
  candidateRollRaw: string;
  candidateNameRaw: string;
  srNum: number;
  roster: IncomingStudentRoster[];
  rosterById: Map<string, IncomingStudentRoster>;
  rosterByRoll: Map<string, IncomingStudentRoster>;
  rosterByNormRoll: Map<string, IncomingStudentRoster | null>;
  rosterByNormName: Map<string, IncomingStudentRoster | null>;
}): RosterMatchOutcome {
  const {
    candidateId,
    candidateRollRaw,
    candidateNameRaw,
    srNum,
    roster,
    rosterById,
    rosterByRoll,
    rosterByNormRoll,
    rosterByNormName,
  } = params;

  const candidateRoll = candidateRollRaw.toLowerCase();
  const candidateName = normalizePersonName(candidateNameRaw);

  const idStudent = candidateId ? rosterById.get(candidateId) : undefined;
  const rollStudent =
    (candidateRoll ? rosterByRoll.get(candidateRoll) : undefined) ||
    (candidateRollRaw
      ? rosterByNormRoll.get(normalizeRollDigits(candidateRollRaw)) || undefined
      : undefined);

  // Best unique name candidate (exact or high-confidence fuzzy)
  let nameStudent: IncomingStudentRoster | undefined;
  let nameStudentScore = 0;
  if (candidateName.length >= 3) {
    const exactByName = rosterByNormName.get(candidateName);
    if (exactByName) {
      nameStudent = exactByName;
      nameStudentScore = 1;
    } else {
      let bestStu: IncomingStudentRoster | undefined;
      let bestScore = 0;
      let secondScore = 0;
      for (const st of roster) {
        const score = computeNameSimilarity(candidateName, st.studentName);
        if (score > bestScore) {
          secondScore = bestScore;
          bestScore = score;
          bestStu = st;
        } else if (score > secondScore) {
          secondScore = score;
        }
      }
      if (bestStu && bestScore >= 0.78 && bestScore - secondScore >= 0.1) {
        nameStudent = bestStu;
        nameStudentScore = bestScore;
      }
    }
  }

  // 1. Printed Roll No. matched a student — cross-check against printed Student Name & ID!
  if (rollStudent) {
    if (candidateName.length >= 4) {
      const rollNameSim = computeNameSimilarity(candidateName, rollStudent.studentName);

      // Guard against shared common prefixes (e.g. "Muhammad ...") when printed Name strongly matches a DIFFERENT student!
      if (
        nameStudent &&
        nameStudent.id !== rollStudent.id &&
        nameStudentScore >= 0.85 &&
        nameStudentScore >= rollNameSim + 0.2
      ) {
        return {
          student: nameStudent,
          note: `Aligned to "${nameStudent.studentName}" (Roll on sheet read "${candidateRollRaw}") — verify`,
          forceNeedsReview: true,
        };
      }

      if (idStudent && idStudent.id !== rollStudent.id) {
        const idNameSim = computeNameSimilarity(candidateName, idStudent.studentName);
        if (idNameSim >= 0.85 && idNameSim >= rollNameSim + 0.2) {
          return {
            student: idStudent,
            note: `Aligned to Roll ${idStudent.rollNumber} (${idStudent.studentName}) — verify`,
            forceNeedsReview: true,
          };
        }
      }

      const minRollAgreement = idStudent && idStudent.id === rollStudent.id ? 0.35 : 0.42;
      if (rollNameSim >= minRollAgreement) {
        // Strong Roll + Name agreement (overrides any off-by-1 studentId shift!)
        return {
          student: rollStudent,
          note:
            idStudent && idStudent.id !== rollStudent.id && rollNameSim < 0.75
              ? `Aligned to Roll ${rollStudent.rollNumber} (${rollStudent.studentName})`
              : '',
          forceNeedsReview: false,
        };
      }

      // Name on sheet contradicts the Roll-matched student!
      if (nameStudent && nameStudentScore >= 0.8 && (!idStudent || idStudent.id === nameStudent.id)) {
        return {
          student: nameStudent,
          note: `Matched by name "${candidateNameRaw}" (Roll read "${candidateRollRaw}") — verify`,
          forceNeedsReview: true,
        };
      }

      // Neither name nor ID aligns with Roll-matched student -> likely wrong class or shifted row!
      return {
        note: '',
        forceNeedsReview: true,
        mismatchReason: `Roll ${candidateRollRaw} in class is "${rollStudent.studentName}", sheet shows "${candidateNameRaw}"`,
      };
    }

    // Name was blank/illegible on scan -> trust Roll No.
    return {
      student: rollStudent,
      note: '',
      forceNeedsReview: false,
    };
  }

  // 2. Roll No. didn't match directly — check studentId if name agrees (or is empty)
  if (idStudent) {
    if (candidateName.length >= 4) {
      const idNameSim = computeNameSimilarity(candidateName, idStudent.studentName);
      if (
        nameStudent &&
        nameStudent.id !== idStudent.id &&
        nameStudentScore >= 0.85 &&
        nameStudentScore >= idNameSim + 0.2
      ) {
        return {
          student: nameStudent,
          note: `Matched by name "${candidateNameRaw}" — verify Roll No.`,
          forceNeedsReview: true,
        };
      }
      if (idNameSim >= 0.42) {
        return {
          student: idStudent,
          note: candidateRollRaw
            ? `Verify Roll No. (sheet "${candidateRollRaw}", roster "${idStudent.rollNumber}")`
            : '',
          forceNeedsReview: Boolean(candidateRollRaw),
        };
      }
      if (nameStudent && nameStudentScore >= 0.8) {
        return {
          student: nameStudent,
          note: `Matched by name "${candidateNameRaw}" — verify Roll No.`,
          forceNeedsReview: true,
        };
      }
      return {
        note: '',
        forceNeedsReview: true,
        mismatchReason: `Sheet name "${candidateNameRaw}" does not match roster`,
      };
    }
    return {
      student: idStudent,
      note: candidateRollRaw ? `Verify Roll No. (${idStudent.rollNumber})` : '',
      forceNeedsReview: Boolean(candidateRollRaw),
    };
  }

  // 3. Name-only match
  if (nameStudent) {
    return {
      student: nameStudent,
      note:
        nameStudentScore >= 0.99
          ? 'Matched by student name — verify Roll No.'
          : 'Fuzzy name match — verify Roll No.',
      forceNeedsReview: true,
    };
  }

  // 4. Sr. No. fallback (strictly corroborated by name similarity)
  if (Number.isInteger(srNum) && srNum >= 1 && srNum <= roster.length) {
    const srStudent = roster[srNum - 1];
    if (!candidateName || computeNameSimilarity(candidateName, srStudent.studentName) >= 0.5) {
      return {
        student: srStudent,
        note: `Matched by Sr. ${srNum} — verify Roll No.`,
        forceNeedsReview: true,
      };
    }
  }

  return { note: '', forceNeedsReview: true };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 0;
      const msg = err instanceof Error ? err.message : '';
      const isTransient =
        status === 503 ||
        status === 504 ||
        status === 500 ||
        /UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET|ETIMEDOUT/i.test(msg);
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await sleep(800 * Math.pow(2, attempt));
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '18mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/scan-award-list', async (req: Request, res: Response) => {
    // 1. Authenticate caller via Firebase Auth ID token
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser) {
      res.status(401).json({
        error: 'Please sign in with a verified school account before scanning an award list.',
      });
      return;
    }

    if (!checkUserScanRateLimit(verifiedUser.uid)) {
      res.status(429).json({
        error: 'Too many scan requests in a short period. Please wait a few minutes and try again.',
      });
      return;
    }

    // 2. Ensure Gemini API key is configured server-side
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Scanning service is not configured yet. Please ensure GEMINI_API_KEY is set in Settings > Secrets.',
      });
      return;
    }

    // 3. Validate request body
    const body = (req.body || {}) as ScanAwardListRequestBody;
    const rawMime = clampString(body.mimeType, 60).toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error: 'Unsupported file format. Please upload a JPG, PNG, WebP image, or PDF scan.',
      });
      return;
    }

    if (typeof body.imageBase64 !== 'string' || body.imageBase64.trim().length < 32) {
      res.status(400).json({ error: 'Missing scanned award list image data.' });
      return;
    }

    const cleanBase64 = body.imageBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    // ~10 MB binary limit (~13.5 MB base64)
    if (cleanBase64.length > 13_600_000 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      res.status(400).json({
        error: 'Uploaded scan is too large or invalid. Please use a file under 10 MB.',
      });
      return;
    }

    if (!Array.isArray(body.students) || body.students.length === 0 || body.students.length > 300) {
      res.status(400).json({
        error: 'Please select a class examination with registered students (1–300) before scanning.',
      });
      return;
    }

    const roster: IncomingStudentRoster[] = [];
    const rosterById = new Map<string, IncomingStudentRoster>();
    const rosterByRoll = new Map<string, IncomingStudentRoster>();
    const rosterByNormRoll = new Map<string, IncomingStudentRoster | null>();
    const rosterByNormName = new Map<string, IncomingStudentRoster | null>();

    for (const item of body.students) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = clampString(obj.id, 128);
      const rollNumber = clampString(obj.rollNumber, 40);
      const studentName = clampString(obj.studentName, 120);
      const fatherName = clampString(obj.fatherName, 120);
      if (!id || !rollNumber || !studentName) continue;
      const clean: IncomingStudentRoster = { id, rollNumber, studentName, fatherName };
      roster.push(clean);
      rosterById.set(id, clean);
      rosterByRoll.set(rollNumber.toLowerCase(), clean);

      const normRoll = normalizeRollDigits(rollNumber);
      rosterByNormRoll.set(normRoll, rosterByNormRoll.has(normRoll) ? null : clean);

      const normName = normalizePersonName(studentName);
      rosterByNormName.set(normName, rosterByNormName.has(normName) ? null : clean);
    }

    if (roster.length === 0) {
      res.status(400).json({ error: 'No valid student records found for this class.' });
      return;
    }

    const scanMode: 'subject-wise' | 'class-wise' =
      clampString(body.scanMode, 30) === 'class-wise' ? 'class-wise' : 'subject-wise';
    const className = clampString(body.className, 80) || 'Class';
    const section = clampString(body.section, 40) || 'A';
    const examName = clampString(body.examName, 120) || 'Examination';
    const subjectName = clampString(body.subjectName, 100) || 'Subject';

    const rosterLines = roster
      .map(
        (s, idx) =>
          `Sr=${idx + 1} | studentId="${s.id}" | Roll="${s.rollNumber}" | Name="${s.studentName}" | Father="${s.fatherName}"`
      )
      .join('\n');

    // =========================================================================
    // MODE A: CLASS-WISE MULTI-SUBJECT AWARD LIST (ALL SUBJECTS ON ONE SHEET)
    // =========================================================================
    if (scanMode === 'class-wise') {
      const subjectSpecs: IncomingSubjectSpec[] = [];
      const subjectById = new Map<string, IncomingSubjectSpec>();
      const subjectByNormName = new Map<string, IncomingSubjectSpec>();

      if (Array.isArray(body.subjects)) {
        for (const item of body.subjects.slice(0, 25)) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const subjectId = clampString(obj.subjectId, 128);
          const sName = clampString(obj.subjectName, 100);
          const maxMarks =
            clampMarksBound(obj.maxMarks) ||
            clampMarksBound(obj.paper1Max) + clampMarksBound(obj.paper2Max);
          if (!subjectId || !sName || maxMarks <= 0) continue;
          const cleanSub: IncomingSubjectSpec = {
            subjectId,
            subjectName: sName,
            maxMarks,
          };
          subjectSpecs.push(cleanSub);
          subjectById.set(subjectId, cleanSub);
          subjectByNormName.set(normalizePersonName(sName), cleanSub);
        }
      }

      if (subjectSpecs.length === 0) {
        res.status(400).json({ error: 'No active subjects found for this class.' });
        return;
      }

      const subjectLines = subjectSpecs
        .map((sub) => `subjectId="${sub.subjectId}" | Subject="${sub.subjectName}" | MaxMarks=${sub.maxMarks}`)
        .join('\n');

      const classPromptText = [
        `Read this scanned or photographed printed "Class-Wise Award List" containing MULTIPLE SUBJECTS across columns.`,
        `Note: The photo may be rotated, angled, or photographed on a desk — orient yourself by the printed table headers first.`,
        `Selected Target Context: Class="${className}", Section="${section}", Exam="${examName}".`,
        `Subjects & Total Marks Expected:`,
        subjectLines,
        ``,
        `Extraction Rules:`,
        `1. Set detectedSheetType to "class_wise" if multiple subjects appear as columns across the sheet, or "subject_wise" if only ONE subject is on the sheet.`,
        `2. Read EVERY visible student row in strict visual order from top to bottom along its horizontal row lines (do NOT skip rows even if some cells are blank — keep alignment 100% locked!).`,
        `3. For each student row, extract the exact printed srNo, rollNumber, studentName, and match studentId from the Official Student Roster below.`,
        `4. For each subject column on that student's horizontal row:`,
        `   - Transcribe that subject's handwritten obtained mark into marksCell.`,
        `   - Never copy pre-printed max marks or summary columns (Grand Total, %, Grade, Rank) into subject cells.`,
        `5. Output exact handwritten text ("42", "38.5", "A", "AB", "Absent", or "" if blank).`,
        ``,
        `Official Student Roster (${roster.length} students):`,
        rosterLines,
      ].join('\n');

      try {
        const response = await generateWithTransientRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                { inlineData: { mimeType, data: cleanBase64 } },
                { text: classPromptText },
              ],
            },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              systemInstruction:
                'You are an ultra-accurate school examination OCR specialist. Read handwritten marks from multi-subject Class-Wise Award Lists strictly row by row and column by column without ever shifting marks between rows or subjects. Return strictly valid JSON.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedClass: { type: Type.STRING },
                  detectedSubject: { type: Type.STRING },
                  detectedExam: { type: Type.STRING },
                  detectedSheetType: {
                    type: Type.STRING,
                    description: 'One of: class_wise, subject_wise, unknown.',
                  },
                  sheetSummary: { type: Type.STRING },
                  rows: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        srNo: { type: Type.STRING },
                        studentId: { type: Type.STRING },
                        rollNumber: { type: Type.STRING },
                        studentName: { type: Type.STRING },
                        remarksCell: { type: Type.STRING },
                        confidence: { type: Type.STRING },
                        note: { type: Type.STRING },
                        subjectCells: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              subjectId: { type: Type.STRING },
                              subjectName: { type: Type.STRING },
                              marksCell: { type: Type.STRING },
                            },
                            required: ['subjectId', 'subjectName'],
                          },
                        },
                      },
                      required: ['rollNumber', 'subjectCells', 'confidence'],
                    },
                  },
                },
                required: ['rows'],
              },
            },
          })
        );

        const rawText = (response.text ?? '').trim();
        let parsed: GeminiScanResponse;
        try {
          parsed = extractJsonObject(rawText);
        } catch {
          res.status(502).json({
            error:
              'Could not parse the scanned sheet response. Please retake a clearer, well-lit photo and try again.',
          });
          return;
        }

        const matchedClassRows = new Map<
          string,
          {
            studentId: string;
            rollNumber: string;
            subjects: Record<string, { marks: number | null; absent: boolean }>;
            confidence: 'high' | 'medium' | 'low';
            needsReview: boolean;
            note: string;
          }
        >();

        const unmatchedRows: {
          srNo: string;
          rollNumber: string;
          studentName: string;
          marks: number | null;
          absent: boolean;
          rawText: string;
          note: string;
        }[] = [];

        const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
        for (const r of rawRows) {
          if (!r || typeof r !== 'object') continue;
          const candidateId = clampString(r.studentId, 128);
          const candidateRollRaw = clampString(r.rollNumber, 40);
          const candidateNameRaw = clampString(r.studentName, 120);
          const srNoRaw =
            typeof r.srNo === 'number' ? String(r.srNo) : clampString(r.srNo, 20);
          const srNum = parseInt(toAsciiDigits(srNoRaw), 10);
          const remarksRaw = clampString(r.remarksCell, 60);
          const remarksAbsent = isAbsentToken(remarksRaw);

          const rawCells = Array.isArray(r.subjectCells) ? r.subjectCells : [];
          const subEntries: Record<string, { marks: number | null; absent: boolean }> = {};
          const notes: string[] = [];
          const rawNote = clampString(r.note, 180);
          if (rawNote) notes.push(rawNote);

          const confRaw = clampString(r.confidence, 20).toLowerCase();
          let confidence: 'high' | 'medium' | 'low' =
            confRaw === 'low' ? 'low' : confRaw === 'medium' ? 'medium' : 'high';
          let anySubjectValue = false;
          const rawSnippets: string[] = [];

          const rowHasAnyNumericMarks = rawCells.some((sc) => {
            if (!sc || typeof sc !== 'object') return false;
            return parseHandwrittenCell(clampString(sc.marksCell, 30)).marks !== null;
          });
          const applyRowAbsent = remarksAbsent && !rowHasAnyNumericMarks;

          for (const sc of rawCells) {
            if (!sc || typeof sc !== 'object') continue;
            const scId = clampString(sc.subjectId, 128);
            const scName = clampString(sc.subjectName, 100);
            const spec = findMatchingSubjectSpec(
              scId,
              scName,
              subjectSpecs,
              subjectById,
              subjectByNormName
            );
            if (!spec) continue;

            const cellRaw = clampString(sc.marksCell, 30);
            const parsedCell = parseHandwrittenCell(cellRaw);

            if (parsedCell.ambiguousNote) {
              confidence = 'low';
              notes.push(`${spec.subjectName}: ${parsedCell.ambiguousNote}`);
            }

            let marks: number | null = null;
            const absent = parsedCell.absent || (applyRowAbsent && parsedCell.marks === null);

            if (!absent && parsedCell.marks !== null) {
              if (parsedCell.marks > spec.maxMarks) {
                confidence = 'low';
                notes.push(`${spec.subjectName}: ${parsedCell.marks} > max ${spec.maxMarks}`);
              }
              marks = Math.min(spec.maxMarks, Math.max(0, parsedCell.marks));
            }

            if (absent || marks !== null) {
              anySubjectValue = true;
              subEntries[spec.subjectId] = {
                marks: absent ? null : marks,
                absent,
              };
              if (cellRaw) rawSnippets.push(`${spec.subjectName}:${cellRaw}`);
            }
          }

          if (!anySubjectValue) continue;

          const outcome = matchScannedRowToRoster({
            candidateId,
            candidateRollRaw,
            candidateNameRaw,
            srNum,
            roster,
            rosterById,
            rosterByRoll,
            rosterByNormRoll,
            rosterByNormName,
          });

          if (outcome.note) notes.push(outcome.note);
          if (outcome.forceNeedsReview && confidence === 'high') {
            confidence = 'medium';
          }

          if (!outcome.student) {
            unmatchedRows.push({
              srNo: srNoRaw,
              rollNumber: candidateRollRaw || '?',
              studentName: candidateNameRaw || 'Unknown student',
              marks: null,
              absent: false,
              rawText: rawSnippets.join(' · '),
              note: outcome.mismatchReason || notes.join(' · '),
            });
            continue;
          }

          const existingRow = matchedClassRows.get(outcome.student.id);
          matchedClassRows.set(outcome.student.id, {
            studentId: outcome.student.id,
            rollNumber: outcome.student.rollNumber,
            subjects: { ...(existingRow?.subjects || {}), ...subEntries },
            confidence,
            needsReview: confidence !== 'high' || notes.length > 0,
            note: notes.join(' · '),
          });
        }

        res.json({
          detectedClass: clampString(parsed.detectedClass, 120),
          detectedSubject: clampString(parsed.detectedSubject, 120),
          detectedExam: clampString(parsed.detectedExam, 140),
          detectedSheetType: clampString(parsed.detectedSheetType, 40) || 'class_wise',
          sheetSummary: clampString(parsed.sheetSummary, 240),
          rows: [],
          classRows: Array.from(matchedClassRows.values()),
          unmatchedRows,
        });
        return;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Scanning failed';
        console.error('[scan-award-list class-wise] Error:', msg);
        res.status(500).json({ error: `Failed to scan class-wise award list: ${msg}` });
        return;
      }
    }

    // =========================================================================
    // MODE B: SUBJECT-WISE AWARD LIST (ONE SUBJECT PER PAGE)
    // =========================================================================
    const maxMarks =
      clampMarksBound(body.maxMarks) ||
      clampMarksBound(body.paper1Max) + clampMarksBound(body.paper2Max);

    if (maxMarks <= 0) {
      res.status(400).json({ error: 'Selected subject has no total marks configured.' });
      return;
    }

    const columnInstructions =
      `Expected target column for ONE subject ("${subjectName}"), Total Marks = ${maxMarks}:\n` +
      `- On a subject-wise printed sheet, columns are typically: Sr. | Roll No. | Student Name | Father's Name | Total Marks (PRE-PRINTED "${maxMarks}") | Obtained Marks (HANDWRITTEN) | Remarks / A.\n` +
      `- CRITICAL: NEVER copy the pre-printed "Total Marks" column ("${maxMarks}" printed identically on every row) into "marksCell"!\n` +
      `- Transcribe ONLY the handwritten obtained marks (or "A" / "Absent") into "marksCell". If a Remarks/Absent column has "A" or "Absent", transcribe it into "remarksCell".`;

    const promptText = [
      `Read this scanned or photographed printed "Award List" filled in by hand with student marks.`,
      `Note: The photo may be rotated, angled, or photographed on a desk — orient yourself by the printed table headers first.`,
      `Selected Target Context: Class="${className}", Section="${section}", Exam="${examName}", Subject="${subjectName}", TotalMarks=${maxMarks}.`,
      columnInstructions,
      `Extraction Rules:`,
      `1. Read the printed header at the top of the sheet into detectedClass, detectedSubject, detectedExam. Set detectedSheetType to "class_wise" if the table has MULTIPLE DIFFERENT SUBJECTS across columns (e.g. Urdu, English, Math, Science), or "subject_wise" if it is for a single subject.`,
      `2. Go row by row strictly from top to bottom of the table. Output EVERY visible student row in visual order (even if its mark cell is blank, output "" for marksCell — NEVER skip rows in the middle, because skipping rows causes row misalignment!).`,
      `3. Carefully trace along the horizontal printed row border lines from left (Sr., Roll No., Student Name) to right (marks cell) — NEVER shift marks up or down by even one row!`,
      `4. Read the exact printed rollNumber and studentName from the image row first, and match studentId from the Official Student Roster below. If a row on the scan does not appear in the roster below (for example, wrong class uploaded), output studentId="" and the exact printed rollNumber and studentName.`,
      `5. Transcribe the exact handwritten text visible in marksCell and remarksCell (e.g. "42", "38.5", "A", "AB", "Absent", or "" if blank). Never copy pre-printed max marks into marksCell. Never invent marks for blank cells.`,
      `6. If any digit is messy, overwritten, faint, or crossed out, transcribe your best reading, set confidence="low", and explain briefly in "note". Use confidence="medium" if slightly unclear, or "high" if crisp and unmistakable.`,
      ``,
      `Official Student Roster (${roster.length} students):`,
      rosterLines,
    ].join('\n');

    try {
      const response = await generateWithTransientRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: cleanBase64,
                },
              },
              {
                text: promptText,
              },
            ],
          },
          config: {
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.HIGH,
            },
            systemInstruction:
              'You are an ultra-accurate school examination OCR specialist. Read handwritten marks from printed school award lists strictly row by row without skipping rows, shifting rows, or confusing pre-printed total marks with handwritten obtained marks. Always return strictly valid JSON matching the response schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedClass: {
                  type: Type.STRING,
                  description: 'Class and section printed on the scanned sheet header, if visible.',
                },
                detectedSubject: {
                  type: Type.STRING,
                  description: 'Subject name printed on the scanned sheet header, if visible.',
                },
                detectedExam: {
                  type: Type.STRING,
                  description: 'Examination or test name printed on the sheet header, if visible.',
                },
                detectedSheetType: {
                  type: Type.STRING,
                  description: 'One of: subject_wise, class_wise, unknown.',
                },
                sheetSummary: {
                  type: Type.STRING,
                  description: 'Short 1-sentence summary of scan quality and rows extracted.',
                },
                rows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      srNo: {
                        type: Type.STRING,
                        description: 'Printed Sr. No. on the row, if visible.',
                      },
                      studentId: {
                        type: Type.STRING,
                        description:
                          'Exact studentId from the provided roster, or empty string if not in roster.',
                      },
                      rollNumber: {
                        type: Type.STRING,
                        description: 'Roll number printed on the scanned sheet row.',
                      },
                      studentName: {
                        type: Type.STRING,
                        description: 'Student name printed on the scanned sheet row.',
                      },
                      marksCell: {
                        type: Type.STRING,
                        description:
                          'Exact handwritten text in Obtained Marks column (e.g. "42", "A", or "" if blank). Never copy pre-printed Total Marks.',
                      },
                      totalCell: {
                        type: Type.STRING,
                        description:
                          'Pre-printed Total Marks value on the row if visible (for cross-check), else "".',
                      },
                      remarksCell: {
                        type: Type.STRING,
                        description:
                          'Exact handwritten text in Remarks / A column (e.g. "A", "Absent", or "").',
                      },
                      confidence: {
                        type: Type.STRING,
                        description: 'One of: high, medium, low.',
                      },
                      note: {
                        type: Type.STRING,
                        description:
                          'Short reason if confidence is medium/low (e.g. overwritten digit, faint ink). Empty string otherwise.',
                      },
                    },
                    required: [
                      'studentId',
                      'rollNumber',
                      'marksCell',
                      'confidence',
                    ],
                  },
                },
              },
              required: ['rows'],
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      let parsed: GeminiScanResponse;
      try {
        parsed = extractJsonObject(rawText);
      } catch {
        res.status(502).json({
          error:
            'Could not parse the scanned sheet response. Please retake a clearer, well-lit photo and try again.',
        });
        return;
      }

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const detectedExamStr = clampString(parsed.detectedExam, 140);
      const detectedSubjectStr = clampString(parsed.detectedSubject, 120);

      // Guard against mistakenly copying pre-printed Total Marks into marksCell while putting obtained into totalCell
      let useTotalCellFallback = false;
      if (rawRows.length >= 2) {
        const mVals = rawRows
          .map((r) => parseHandwrittenCell(clampString(r?.marksCell, 40)).marks)
          .filter((v): v is number => v !== null);
        const tVals = rawRows
          .map((r) => parseHandwrittenCell(clampString(r?.totalCell, 40)).marks)
          .filter((v): v is number => v !== null);
        if (
          mVals.length >= 2 &&
          tVals.length >= 2 &&
          mVals.filter((v) => v === maxMarks).length >= mVals.length * 0.85 &&
          new Set(tVals).size > 1 &&
          tVals.every((v) => v >= 0 && v <= maxMarks)
        ) {
          useTotalCellFallback = true;
        }
      }

      // Sanitize, match against known roster, parse handwritten cells, and validate bounds server-side
      const matchedMap = new Map<
        string,
        {
          studentId: string;
          rollNumber: string;
          marks: number | null;
          absent: boolean;
          confidence: 'high' | 'medium' | 'low';
          needsReview: boolean;
          note: string;
        }
      >();

      const unmatchedRows: {
        srNo: string;
        rollNumber: string;
        studentName: string;
        marks: number | null;
        absent: boolean;
        rawText: string;
        note: string;
      }[] = [];

      for (const r of rawRows) {
        if (!r || typeof r !== 'object') continue;
        const candidateId = clampString(r.studentId, 128);
        const candidateRollRaw = clampString(r.rollNumber, 40);
        const candidateNameRaw = clampString(r.studentName, 120);
        const srNoRaw =
          typeof r.srNo === 'number'
            ? String(r.srNo)
            : clampString(r.srNo, 20);
        const srNum = parseInt(toAsciiDigits(srNoRaw), 10);

        const marksRaw = useTotalCellFallback
          ? clampString(r.totalCell, 40)
          : clampString(r.marksCell, 40);
        const remarksRaw = clampString(r.remarksCell, 60);

        const parsedMarks = parseHandwrittenCell(marksRaw);
        const remarksAbsent = isAbsentToken(remarksRaw);

        const confRaw = clampString(r.confidence, 20).toLowerCase();
        let confidence: 'high' | 'medium' | 'low' =
          confRaw === 'low' ? 'low' : confRaw === 'medium' ? 'medium' : 'high';
        const notes: string[] = [];
        const rawNote = clampString(r.note, 180);
        if (rawNote) notes.push(rawNote);
        if (parsedMarks.ambiguousNote) {
          confidence = 'low';
          notes.push(parsedMarks.ambiguousNote);
        }

        const absent = parsedMarks.absent || (remarksAbsent && parsedMarks.marks === null);
        let marks: number | null = null;
        if (!absent && parsedMarks.marks !== null) {
          if (parsedMarks.marks < 0 || parsedMarks.marks > maxMarks) {
            confidence = 'low';
            notes.push(`Read ${parsedMarks.marks} (max ${maxMarks})`);
            marks = Math.min(maxMarks, Math.max(0, parsedMarks.marks));
          } else {
            marks = parsedMarks.marks;
          }
        }

        const hasAnyValue = absent || marks !== null;
        if (!hasAnyValue) continue;

        const outcome = matchScannedRowToRoster({
          candidateId,
          candidateRollRaw,
          candidateNameRaw,
          srNum,
          roster,
          rosterById,
          rosterByRoll,
          rosterByNormRoll,
          rosterByNormName,
        });

        if (outcome.note) notes.push(outcome.note);
        if (outcome.forceNeedsReview && confidence === 'high') {
          confidence = 'medium';
        }

        if (!outcome.student) {
          unmatchedRows.push({
            srNo: srNoRaw,
            rollNumber: candidateRollRaw || '?',
            studentName: candidateNameRaw || 'Unknown student',
            marks,
            absent,
            rawText: [marksRaw, remarksRaw].filter(Boolean).join(' | '),
            note: outcome.mismatchReason || notes.join(' · '),
          });
          continue;
        }

        const prev = matchedMap.get(outcome.student.id);
        const mergedAbsent = absent || (prev?.absent ?? false);
        const mergedMarks = marks !== null ? marks : (prev?.marks ?? null);
        const mergedNotes = Array.from(
          new Set([...(prev?.note ? prev.note.split(' · ') : []), ...notes].filter(Boolean))
        ).join(' · ');

        matchedMap.set(outcome.student.id, {
          studentId: outcome.student.id,
          rollNumber: outcome.student.rollNumber,
          marks: mergedAbsent ? null : mergedMarks,
          absent: mergedAbsent,
          confidence,
          needsReview: confidence !== 'high' || mergedNotes.length > 0,
          note: mergedNotes,
        });
      }

      res.json({
        detectedClass: clampString(parsed.detectedClass, 120),
        detectedSubject: detectedSubjectStr,
        detectedExam: detectedExamStr,
        detectedSheetType: clampString(parsed.detectedSheetType, 40) || 'subject_wise',
        sheetSummary: clampString(parsed.sheetSummary, 240),
        rows: Array.from(matchedMap.values()),
        classRows: [],
        unmatchedRows,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Scanning failed';
      console.error('[scan-award-list] Error:', msg);
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        res.status(403).json({
          error:
            'Gemini API key is invalid or unauthorized. Please check your API key in Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
        res.status(429).json({
          error:
            'Scanning rate limit reached. Please wait a moment and try again, or select a billing-enabled key in Settings > Secrets.',
        });
        return;
      }
      res.status(500).json({
        error: `Failed to scan award list: ${msg}`,
      });
    }
  });

  // Return JSON 404 for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Clean JSON error handler for oversized payloads or malformed JSON bodies
  app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 400;
    if (status === 413) {
      res.status(413).json({
        error: 'Uploaded scan is too large. Please upload a smaller image or PDF (under 10 MB).',
      });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 400).json({
      error: 'Invalid request payload.',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const setNoStoreHeaders = (res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };

    app.use((req: Request, res: Response, next) => {
      const p = req.path;
      if (
        p === '/' ||
        p === '/index.html' ||
        p === '/sw.js' ||
        p === '/registerSW.js' ||
        p === '/manifest.webmanifest' ||
        /^\/workbox-[^/]+\.js$/.test(p)
      ) {
        setNoStoreHeaders(res);
      }
      next();
    });

    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            /\.(?:html|webmanifest)$/.test(filePath) ||
            /(?:^|[\\/])(?:sw|registerSW)\.js$/.test(filePath)
          ) {
            setNoStoreHeaders(res);
          } else if (/[\\/]assets[\\/]/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    app.get('*', (_req: Request, res: Response) => {
      setNoStoreHeaders(res);
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
