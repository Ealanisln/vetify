/**
 * #306: the app said "Subscripción" in Configuración (title, menu, notices)
 * and "Suscribirse" everywhere else. The Spanish word is "suscripción"; this
 * guard keeps the anglicism from coming back in user-facing copy.
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.join(process.cwd(), 'src');
// Past release notes are quoted as they were published
const IGNORED = new Set([path.join(SRC, 'lib', 'changelog-parser.ts')]);

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) && !IGNORED.has(full) ? [full] : [];
  });
}

describe('copy: "suscripción", not "subscripción"', () => {
  it('has no "subscripción" in src', () => {
    const offenders = sourceFiles(SRC).flatMap((file) =>
      fs
        .readFileSync(file, 'utf-8')
        .split('\n')
        .flatMap((line, index) =>
          /subscripci[oó]n/i.test(line) ? [`${path.relative(process.cwd(), file)}:${index + 1}`] : []
        )
    );

    expect(offenders).toEqual([]);
  });
});
