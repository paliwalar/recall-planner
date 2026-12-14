// Phase 0 smoke test: proves Jest + TypeScript + the "@/..." import alias work.
// The real scheduler tests arrive in Phase 2.
import { MAX_CONTENT_WIDTH } from '@/components/Screen';

describe('test setup', () => {
  it('runs TypeScript tests and resolves the @/ alias', () => {
    expect(MAX_CONTENT_WIDTH).toBe(700);
  });
});
