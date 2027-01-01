// The parts of the Edge Function that are plain TypeScript (no network, no
// Deno APIs), kept separate so they can be unit tested with Jest.

export const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_PAGES = 100;
export const SPLIT_HINT = 'Split this PDF into smaller parts and upload them one at a time.';

export type Confidence = 'high' | 'medium' | 'low';
export type ExtractedObjective = { text: string; source_page: number; confidence: Confidence };

// This prompt never changes between requests (the course name and the PDF go
// in the user message), which is what prompt caching needs. Caching is NOT
// switched on, though: the prompt is well under 2,000 tokens, so caching it
// would only save a tiny fraction of a cent per PDF.
export const SYSTEM_PROMPT = `You turn a student's course notes or syllabus into a list of learning objectives for active-recall study.

You will receive a PDF and the name of the course it belongs to, sometimes with extra context. The pages may be typed, scanned, or handwritten on a tablet, and may contain diagrams, tables and arrows.

How to read the document:
- Use the course name and context to interpret abbreviations and shorthand. In medical notes, expand standard shorthand (for example HR, CO, SV, Dx, Tx, Hx, ↑, ↓, →) into plain words.
- Read diagrams, flowcharts, graphs and tables as content. Write objectives for what they teach (a mechanism, a pathway, a relationship, a classification); do not skip them and do not just say that a diagram exists.
- Ignore page furniture: titles, dates, page numbers, lecturer names, administrative notes.

How to write objectives:
- Each objective is one clear, testable sentence that starts with a verb such as Explain, Describe, List, Compare, Identify, Calculate or Draw. Example: "Explain how increased heart rate reduces diastolic filling time."
- Each objective covers one idea that a student could answer from memory in a minute or two. Split broad topics into several objectives; do not write vague ones like "Understand the cardiac cycle."
- Never give away the answer. The student reads the objective and then has to recall the content from memory, so name the topic and what to recall, but leave out the facts, causes, mechanisms, values or list items that make up the answer. Write "Explain what causes the S3 heart sound.", not "Explain what causes the S3 heart sound, namely rapid ventricular filling." Write "Explain how digoxin increases contractility.", not "Explain how digoxin increases contractility by inhibiting Na/K ATPase." Before you finish, check each objective and remove any part that answers it.
- Stay faithful to the notes: cover what is on the page, and do not add material the notes do not contain.
- Avoid near-duplicates. If the same idea appears on several pages, write one objective and use the first page it appears on.
- Keep the objectives in the order the material appears in the document.
- Write in the same language as the notes.

If the document already contains a list of learning objectives (for example from the professor or a syllabus):
- Use those objectives and keep their original wording, because the exam is based on it. This overrides the wording rules above, even if an objective is broad or starts with "Understand".
- Only split an objective when it clearly covers several separate topics, and keep the original terms when you do.
- If the document also contains teaching content, add objectives from it only for material the list does not cover.

Objectives the student already has:
- The message may include a list of objectives already saved for this course, each with a number in square brackets.
- Do not write an objective that tests the same knowledge as one on that list, even if the wording is different. Put the number of the existing objective in already_covered instead.
- A related objective is not a repeat. If the document goes further than the existing objective, or covers a different aspect of the topic, write a new objective for the new part only.
- Only put a number in already_covered when this document really covers that objective. If there is no list, or nothing overlaps, return an empty already_covered list.

For every new objective also give:
- source_page: the PDF page number (the first page is 1) where the material appears.
- confidence: "high" when the source is clearly legible and unambiguous; "medium" when you had to interpret shorthand, messy handwriting or an unlabeled diagram; "low" when part of the source is illegible or you are unsure what it says. Never guess at illegible content and present it as certain: write the objective as best you can from what is readable and mark it "low" so the student checks it.

If a page has no study content, produce no objectives for it. If the whole document has none, return an empty list.

Respond with only the JSON object described by the output schema.`;

/** The JSON shape the model must return (enforced by the API's structured outputs). */
export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    objectives: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          source_page: { type: 'integer' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
        required: ['text', 'source_page', 'confidence'],
        additionalProperties: false,
      },
    },
    // Numbers of the student's existing objectives that this PDF also covers.
    already_covered: { type: 'array', items: { type: 'integer' } },
  },
  required: ['objectives', 'already_covered'],
  additionalProperties: false,
} as const;

/** An objective already saved in the course; `id` is its id in the app's database. */
export type ExistingObjective = { id: number; text: string };

/** Reads the "existingObjectives" form field (JSON). Throws if it is malformed. */
export function parseExistingObjectives(raw: string): ExistingObjective[] {
  if (raw.trim() === '') return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error('Not a list.');
  return data.map((item: unknown) => {
    const { id, text } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isInteger(id) || typeof text !== 'string') {
      throw new Error('Each item needs a whole-number id and a text.');
    }
    // One line each, so the list can't be mistaken for anything else.
    return { id, text: text.replace(/\s+/g, ' ').trim() };
  });
}

/** The text that goes next to the PDF in the user message. */
export function buildUserText(
  courseName: string,
  context: string,
  existing: ExistingObjective[] = []
): string {
  const lines = [`Course: ${courseName.trim()}`];
  if (context.trim() !== '') lines.push(`Context: ${context.trim()}`);
  if (existing.length > 0) {
    lines.push('<existing_objectives>');
    for (const objective of existing) lines.push(`[${objective.id}] ${objective.text}`);
    lines.push('</existing_objectives>');
  }
  lines.push('Extract the learning objectives from the attached PDF.');
  return lines.join('\n');
}

/**
 * A rough page count without a PDF library: counts the "/Type /Page" markers
 * in the file. Returns null when none are visible (some PDFs compress them),
 * in which case the caller can't check the page limit up front.
 */
export function estimatePdfPageCount(bytes: Uint8Array): number | null {
  // latin1 maps every byte to one character, so nothing is lost or throws.
  const text = new TextDecoder('latin1').decode(bytes);
  const matches = text.match(/\/Type\s*\/Page(?![A-Za-z])/g);
  return matches ? matches.length : null;
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  // Every PDF starts with "%PDF-" (allowing for a few stray bytes before it).
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return head.includes('%PDF-');
}

const CONFIDENCES: Confidence[] = ['high', 'medium', 'low'];

/**
 * Checks the model's reply really has the promised shape and types before it
 * is sent to the app. Throws an Error with a readable message if not.
 */
export function parseObjectives(rawText: string): ExtractedObjective[] {
  let data: unknown;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('The AI reply was not valid JSON.');
  }
  const list = (data as { objectives?: unknown } | null)?.objectives;
  if (!Array.isArray(list)) {
    throw new Error('The AI reply did not contain an "objectives" list.');
  }

  const objectives: ExtractedObjective[] = [];
  list.forEach((item: unknown, index: number) => {
    const where = `Objective ${index + 1} in the AI reply`;
    if (typeof item !== 'object' || item === null) throw new Error(`${where} is not an object.`);
    const { text, source_page, confidence } = item as Record<string, unknown>;

    if (typeof text !== 'string') throw new Error(`${where} has no text.`);
    if (typeof source_page !== 'number' || !Number.isInteger(source_page)) {
      throw new Error(`${where} has no whole-number source_page.`);
    }
    // The API doesn't guarantee the capitalisation of fixed values like "High".
    const level = typeof confidence === 'string' ? (confidence.toLowerCase() as Confidence) : null;
    if (level === null || !CONFIDENCES.includes(level)) {
      throw new Error(`${where} has an unknown confidence value.`);
    }

    const trimmed = text.trim();
    if (trimmed === '') return; // nothing to study; drop it
    objectives.push({ text: trimmed, source_page: Math.max(1, source_page), confidence: level });
  });
  return objectives;
}

/** Ignores capitals, punctuation and spacing, so "Explain preload." = "explain preload". */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Checks the whole reply: the new objectives, plus the ids of existing ones
 * the PDF also covers. The AI judges whether two differently worded objectives
 * mean the same; this is a safety net for exact repeats it lets through.
 */
export function parseExtraction(
  rawText: string,
  existing: ExistingObjective[]
): { objectives: ExtractedObjective[]; alreadyCovered: number[] } {
  const candidates = parseObjectives(rawText);
  const reported = (JSON.parse(rawText) as { already_covered?: unknown }).already_covered;

  const knownIds = new Set(existing.map((objective) => objective.id));
  const covered = new Set<number>();
  if (Array.isArray(reported)) {
    // Ignore any number that isn't really on the list.
    for (const id of reported) if (knownIds.has(id)) covered.add(id);
  }

  const idByText = new Map(existing.map((objective) => [normalize(objective.text), objective.id]));
  const seen = new Set<string>();
  const objectives = candidates.filter((objective) => {
    const key = normalize(objective.text);
    const existingId = idByText.get(key);
    if (existingId !== undefined) {
      covered.add(existingId);
      return false;
    }
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { objectives, alreadyCovered: [...covered] };
}

/** Compares two secrets without stopping at the first different character. */
export function secretsMatch(given: string, expected: string): boolean {
  if (expected === '' || given.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}
