// Tests for the plain-TypeScript part of the Edge Function
// (supabase/functions/extract-objectives/logic.ts).
import {
  buildUserText,
  estimatePdfPageCount,
  looksLikePdf,
  OUTPUT_SCHEMA,
  parseExistingObjectives,
  parseExtraction,
  parseObjectives,
  secretsMatch,
  SYSTEM_PROMPT,
} from '../../../supabase/functions/extract-objectives/logic';

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('parseObjectives', () => {
  it('accepts a well-formed reply', () => {
    const reply = JSON.stringify({
      objectives: [
        { text: ' Explain preload. ', source_page: 2, confidence: 'high' },
        { text: 'List the heart sounds.', source_page: 3, confidence: 'low' },
      ],
    });
    expect(parseObjectives(reply)).toEqual([
      { text: 'Explain preload.', source_page: 2, confidence: 'high' },
      { text: 'List the heart sounds.', source_page: 3, confidence: 'low' },
    ]);
  });

  it('accepts an empty list', () => {
    expect(parseObjectives('{"objectives": []}')).toEqual([]);
  });

  it('tolerates capitalised confidence values and drops blank objectives', () => {
    const reply = JSON.stringify({
      objectives: [
        { text: 'A', source_page: 1, confidence: 'Medium' },
        { text: '   ', source_page: 1, confidence: 'high' },
      ],
    });
    expect(parseObjectives(reply)).toEqual([{ text: 'A', source_page: 1, confidence: 'medium' }]);
  });

  it('never returns a page number below 1', () => {
    const reply = JSON.stringify({ objectives: [{ text: 'A', source_page: 0, confidence: 'high' }] });
    expect(parseObjectives(reply)[0].source_page).toBe(1);
  });

  it('rejects replies with the wrong shape or types, with a readable message', () => {
    expect(() => parseObjectives('not json')).toThrow('not valid JSON');
    expect(() => parseObjectives('null')).toThrow('"objectives" list');
    expect(() => parseObjectives('{"items": []}')).toThrow('"objectives" list');
    expect(() => parseObjectives('{"objectives": ["text"]}')).toThrow('not an object');
    expect(() => parseObjectives('{"objectives": [{"source_page": 1, "confidence": "high"}]}')).toThrow('no text');
    expect(() =>
      parseObjectives('{"objectives": [{"text": "A", "source_page": "2", "confidence": "high"}]}')
    ).toThrow('source_page');
    expect(() =>
      parseObjectives('{"objectives": [{"text": "A", "source_page": 1.5, "confidence": "high"}]}')
    ).toThrow('source_page');
    expect(() =>
      parseObjectives('{"objectives": [{"text": "A", "source_page": 1, "confidence": "certain"}]}')
    ).toThrow('confidence');
  });
});

describe('not repeating existing objectives', () => {
  const existing = [
    { id: 12, text: 'Explain preload.' },
    { id: 40, text: 'List the heart sounds.' },
  ];
  const reply = (objectives: string[], already_covered: unknown) =>
    JSON.stringify({
      objectives: objectives.map((text) => ({ text, source_page: 1, confidence: 'high' })),
      already_covered,
    });

  it('returns the existing objectives the AI recognised, ignoring made-up numbers', () => {
    expect(parseExtraction(reply(['Define afterload.'], [40, 999, 40]), existing)).toEqual({
      objectives: [{ text: 'Define afterload.', source_page: 1, confidence: 'high' }],
      alreadyCovered: [40],
    });
  });

  it('catches exact repeats the AI missed', () => {
    const result = parseExtraction(reply(['explain  preload', 'New one', 'New one.'], []), existing);
    expect(result.objectives.map((o) => o.text)).toEqual(['New one']);
    expect(result.alreadyCovered).toEqual([12]);
  });

  it('puts the numbered list in the message, one line each', () => {
    const text = buildUserText('Cardiology', '', parseExistingObjectives('[{"id":12,"text":"Explain\\npreload."}]'));
    expect(text).toContain('<existing_objectives>\n[12] Explain preload.\n</existing_objectives>');
  });

  it('accepts a missing list and rejects a malformed one', () => {
    expect(parseExistingObjectives('')).toEqual([]);
    expect(() => parseExistingObjectives('nope')).toThrow();
    expect(() => parseExistingObjectives('{"id":1}')).toThrow();
    expect(() => parseExistingObjectives('[{"id":"1","text":"A"}]')).toThrow();
  });
});

describe('PDF checks', () => {
  it('recognises PDFs by their header', () => {
    expect(looksLikePdf(bytes('%PDF-1.7\n...'))).toBe(true);
    expect(looksLikePdf(bytes('hello'))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });

  it('estimates the page count, not counting the /Pages tree', () => {
    const pdf = '%PDF-1.4 <</Type /Catalog>> <</Type /Pages /Count 3>> <</Type /Page>> <</Type/Page >> <</Type /Page/Parent 2 0 R>>';
    expect(estimatePdfPageCount(bytes(pdf))).toBe(3);
  });

  it('returns null when page markers are not visible', () => {
    expect(estimatePdfPageCount(bytes('%PDF-1.5 compressed object streams'))).toBeNull();
  });
});

describe('request helpers', () => {
  it('builds the user text with optional context', () => {
    expect(buildUserText(' Cardiology ', '')).toBe(
      'Course: Cardiology\nExtract the learning objectives from the attached PDF.'
    );
    expect(buildUserText('Cardiology', 'Med school, year 2')).toContain('Context: Med school, year 2');
  });

  it('compares the shared secret exactly', () => {
    expect(secretsMatch('abc123', 'abc123')).toBe(true);
    expect(secretsMatch('abc124', 'abc123')).toBe(false);
    expect(secretsMatch('abc12', 'abc123')).toBe(false);
    expect(secretsMatch('', '')).toBe(false); // an unset secret never matches
  });

  it('keeps the output schema within what structured outputs allow', () => {
    // Every object must list all its properties as required and forbid extras.
    const item = OUTPUT_SCHEMA.properties.objectives.items;
    expect(OUTPUT_SCHEMA.additionalProperties).toBe(false);
    expect(item.additionalProperties).toBe(false);
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
  });

  it('has a static system prompt (no dates or per-request values)', () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\$\{/);
    expect(SYSTEM_PROMPT).toContain('source_page');
  });
});
