// Supabase Edge Function: POST /functions/v1/extract-objectives
//
// Receives a PDF (multipart/form-data) from the app, sends it to the Claude
// API, and returns a list of learning objectives as JSON. It exists so the
// Anthropic API key stays on the server and never ships inside the app.
//
// Secrets (set with `supabase secrets set NAME=value`):
//   ANTHROPIC_API_KEY  your Anthropic API key
//   APP_SECRET         must equal the app's EXPO_PUBLIC_APP_SECRET
//   CLAUDE_MODEL       optional; which Claude model to use (default below)
//
// This file runs on Deno (Supabase's runtime), not in the phone app.
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

import {
  buildUserText,
  type ExistingObjective,
  estimatePdfPageCount,
  looksLikePdf,
  MAX_FILE_BYTES,
  MAX_PAGES,
  OUTPUT_SCHEMA,
  parseExistingObjectives,
  parseExtraction,
  secretsMatch,
  SPLIT_HINT,
  SYSTEM_PROMPT,
} from './logic.ts';

const DEFAULT_MODEL = 'claude-haiku-5-5';

// Supabase cuts a request off if no response has started after 150 seconds,
// so give up on Claude a little before that and return a readable error.
const CLAUDE_TIMEOUT_MS = 140_000;

/** Reads a secret. Trimmed, because pasting into the dashboard can add a line break. */
function readSecret(name: string): string {
  return (Deno.env.get(name) ?? '').trim();
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fail(status: number, error: string): Response {
  return json(status, { error });
}

Deno.serve(async (request) => {
  const startedAt = Date.now();

  if (request.method !== 'POST') return fail(405, 'Use POST.');

  // ---- Shared secret: stops casual abuse of the endpoint ----
  const appSecret = readSecret('APP_SECRET');
  if (!secretsMatch(request.headers.get('x-app-secret') ?? '', appSecret)) {
    return fail(401, 'Missing or wrong x-app-secret header.');
  }

  // DO NOT type the API key into this file. This line fetches it, each time
  // the function runs, from Supabase's secret storage (dashboard: Edge
  // Functions → Secrets, name ANTHROPIC_API_KEY). The key never appears in code.
  const apiKey = readSecret('ANTHROPIC_API_KEY');
  if (!apiKey) return fail(500, 'The server is missing its ANTHROPIC_API_KEY secret.');
  const model = readSecret('CLAUDE_MODEL') || DEFAULT_MODEL;

  // ---- Read the upload ----
  // Reject oversized uploads before reading them into memory (the form adds a
  // little on top of the file itself, hence the extra megabyte).
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > MAX_FILE_BYTES + 1024 * 1024) {
    return fail(413, `That file is larger than 20 MB. ${SPLIT_HINT}`);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, 'Expected a multipart/form-data upload.');
  }

  const file = form.get('file');
  const courseName = String(form.get('courseName') ?? '').trim();
  const context = String(form.get('context') ?? '').trim();
  // The course's current objectives, so Claude doesn't write them again.
  let existing: ExistingObjective[];
  try {
    existing = parseExistingObjectives(String(form.get('existingObjectives') ?? ''));
  } catch {
    return fail(400, 'The "existingObjectives" form field is not valid.');
  }
  if (!(file instanceof File)) return fail(400, 'No PDF was uploaded (form field "file").');
  if (courseName === '') return fail(400, 'Missing the "courseName" form field.');
  if (file.size === 0) return fail(400, 'The uploaded file is empty.');
  if (file.size > MAX_FILE_BYTES) return fail(413, `That file is larger than 20 MB. ${SPLIT_HINT}`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePdf(bytes)) return fail(400, 'That file is not a PDF.');

  const estimatedPages = estimatePdfPageCount(bytes);
  if (estimatedPages !== null && estimatedPages > MAX_PAGES) {
    return fail(413, `That PDF has about ${estimatedPages} pages; the limit is ${MAX_PAGES}. ${SPLIT_HINT}`);
  }

  // ---- Ask Claude ----
  const client = new Anthropic({ apiKey, timeout: CLAUDE_TIMEOUT_MS, maxRetries: 0 });

  let message: Anthropic.Message;
  try {
    // Streaming keeps the connection to Claude alive during long requests;
    // finalMessage() just waits for the complete reply.
    message = await client.messages
      .stream({
        model,
        max_tokens: 32000,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: [
              // The PDF goes first. Claude reads both its text layer and an
              // image of every page, which is why handwriting works.
              {
                type: 'document',
                source: { type: 'base64', media_type: 'application/pdf', data: encodeBase64(bytes) },
              },
              { type: 'text', text: buildUserText(courseName, context, existing) },
            ],
          },
        ],
        // Structured outputs: the API constrains the reply to this JSON shape.
        output_config: { format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
      })
      .finalMessage();
  } catch (error) {
    return claudeErrorResponse(error);
  }

  // Token usage goes to the function logs, to estimate cost per PDF.
  console.log(
    JSON.stringify({
      event: 'extract-objectives',
      model: message.model,
      file_bytes: file.size,
      estimated_pages: estimatedPages,
      existing_objectives: existing.length,
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      cache_read_input_tokens: message.usage.cache_read_input_tokens,
      cache_creation_input_tokens: message.usage.cache_creation_input_tokens,
      stop_reason: message.stop_reason,
      duration_ms: Date.now() - startedAt,
    })
  );

  if (message.stop_reason === 'refusal') {
    return fail(422, 'The AI declined to process this document.');
  }
  if (message.stop_reason === 'max_tokens') {
    return fail(422, `This PDF produced more objectives than fit in one reply. ${SPLIT_HINT}`);
  }

  const replyText = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');

  try {
    const { objectives, alreadyCovered } = parseExtraction(replyText, existing);
    return json(200, {
      objectives,
      already_covered: alreadyCovered,
      model: message.model,
      usage: { input_tokens: message.usage.input_tokens, output_tokens: message.usage.output_tokens },
    });
  } catch (error) {
    console.error('Could not parse the AI reply:', (error as Error).message, replyText.slice(0, 500));
    return fail(502, `${(error as Error).message} Please try again.`);
  }
});

/** Turns an Anthropic SDK error into a response the app can show to the user. */
function claudeErrorResponse(error: unknown): Response {
  console.error('Claude API call failed:', error);

  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return fail(504, `Reading this PDF took too long. ${SPLIT_HINT}`);
  }
  if (error instanceof Anthropic.BadRequestError) {
    // Usually the PDF itself: too many pages, too large, encrypted or damaged.
    return fail(400, `The AI could not read this PDF (${error.message}). If it is long, ${SPLIT_HINT.toLowerCase()}`);
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return fail(500, 'The server could not sign in to the AI service. Check the ANTHROPIC_API_KEY secret.');
  }
  if (error instanceof Anthropic.NotFoundError) {
    return fail(500, 'The AI model was not found. Check the CLAUDE_MODEL secret.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return fail(429, 'The AI service is busy or the spend limit was reached. Try again in a minute.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return fail(502, 'Could not reach the AI service. Please try again.');
  }
  if (error instanceof Anthropic.APIError) {
    return fail(502, `The AI service returned an error (${error.status ?? 'unknown'}). Please try again.`);
  }
  return fail(500, 'Something went wrong on the server. Please try again.');
}
