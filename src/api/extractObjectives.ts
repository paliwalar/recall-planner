// Talks to the Supabase Edge Function that turns a PDF into learning objectives.
// (The function's own code is in supabase/functions/extract-objectives/.)
import { fetch } from 'expo/fetch';
import { File } from 'expo-file-system';

export type ExtractedObjective = {
  text: string;
  source_page: number;
  confidence: 'high' | 'medium' | 'low';
};

export const MAX_PDF_BYTES = 20 * 1024 * 1024; // keep in step with the Edge Function

// Extraction can take a minute or more for long handwritten notes. The server
// gives up after about 150 seconds, so wait a little longer than that.
const TIMEOUT_MS = 170_000;

// EXPO_PUBLIC_ values come from the .env file and are built into the app.
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const APP_SECRET = process.env.EXPO_PUBLIC_APP_SECRET ?? '';

/** False until .env has been filled in (see docs/supabase-setup.md). */
export function isExtractionConfigured(): boolean {
  return SUPABASE_URL !== '' && APP_SECRET !== '';
}

type Input = {
  uri: string; // local file URI from the document picker
  courseName: string;
  context: string; // optional extra hint, e.g. "Med school, cardiology block"
  existing: { id: number; text: string }[]; // the course's current objectives, so they aren't repeated
};

export type Extraction = {
  objectives: ExtractedObjective[]; // new ones
  alreadyCovered: number[]; // ids of existing objectives this PDF also covers
};

/**
 * Uploads the PDF and returns the extracted objectives.
 * Throws an Error whose message can be shown to the user as it is.
 */
export async function extractObjectives({ uri, courseName, context, existing }: Input): Promise<Extraction> {
  if (!isExtractionConfigured()) {
    throw new Error('PDF extraction is not set up yet. Fill in the .env file (see docs/supabase-setup.md).');
  }

  const file = new File(uri);
  if (!file.exists) throw new Error('The chosen file could not be read. Please choose it again.');
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('That file is larger than 20 MB. Split this PDF into smaller parts and upload them one at a time.');
  }

  // multipart/form-data: the file is streamed from disk, so the whole PDF is
  // never held in JavaScript memory as one huge string.
  const form = new FormData();
  form.append('file', file);
  form.append('courseName', courseName);
  if (context.trim() !== '') form.append('context', context.trim());
  if (existing.length > 0) form.append('existingObjectives', JSON.stringify(existing));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Awaited<ReturnType<typeof fetch>>;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/extract-objectives`, {
      method: 'POST',
      headers: { 'x-app-secret': APP_SECRET },
      body: form,
      signal: controller.signal,
    });
  } catch {
    throw new Error(
      controller.signal.aborted
        ? 'This is taking too long. Try again, or split the PDF into smaller parts.'
        : 'Could not reach the server. Check your internet connection and try again.'
    );
  } finally {
    clearTimeout(timer);
  }

  let body: { objectives?: unknown; already_covered?: unknown; error?: unknown } | null = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (e.g. a gateway timeout page); handled below.
  }

  if (!response.ok) {
    if (typeof body?.error === 'string') throw new Error(body.error);
    if (response.status === 504 || response.status === 546) {
      throw new Error('Reading this PDF took too long. Split it into smaller parts and upload them one at a time.');
    }
    throw new Error(`The server returned an error (${response.status}). Please try again.`);
  }

  if (!Array.isArray(body?.objectives)) {
    throw new Error('The server sent an unexpected reply. Please try again.');
  }
  return {
    objectives: body.objectives as ExtractedObjective[],
    alreadyCovered: Array.isArray(body.already_covered) ? (body.already_covered as number[]) : [],
  };
}
