/**
 * The pre-commit hook and the unit test scripts must not rewrite the
 * developer's .env.local. They used to run `scripts/env-config.mjs localhost`,
 * which overwrote its URLs on every commit and failed when the file was
 * missing. The unit config (next/jest) runs with NODE_ENV=test, where Next
 * does not load .env.local at all, so the rewrite never reached the tests.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// Scripts that run Jest with the unit config (jest.config.cjs).
const UNIT_SCRIPTS = ['test', 'test:watch', 'test:unit', 'test:coverage', 'test:coverage:watch'];

describe('unit tests leave .env.local alone', () => {
  it('pre-commit hook does not run env-config', () => {
    const commands = readFileSync(join(root, '.husky/pre-commit'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');

    expect(commands).not.toContain('env-config');
    expect(commands).toContain('jest --changedSince=HEAD');
  });

  it.each(UNIT_SCRIPTS)('pnpm %s does not run env-config', (name) => {
    expect(packageJson.scripts[name]).toMatch(/^jest\b/);
    expect(packageJson.scripts[name]).not.toContain('env-config');
  });

  it('manual env commands still switch the environment', () => {
    expect(packageJson.scripts['env:localhost']).toBe('node scripts/env-config.mjs localhost');
    expect(packageJson.scripts['env:localip']).toBe('node scripts/env-config.mjs localip');
    expect(packageJson.scripts['env:development']).toBe('node scripts/env-config.mjs development');
  });
});
