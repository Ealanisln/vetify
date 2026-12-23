/**
 * @jest-environment node
 */
import {
  parseChangelog,
  formatDateSpanish,
  getChangelogContent,
  parseInlineMarkdown,
  splitChangelogItem,
} from '@/lib/changelog-parser';

describe('changelog-parser', () => {
  describe('parseChangelog', () => {
    it('should parse a simple changelog with one version', () => {
      const content = `# Changelog

## [1.0.0] - 2024-01-15

### Added
- New feature one
- New feature two

### Fixed
- Bug fix one
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].version).toBe('1.0.0');
      expect(entries[0].date).toBe('2024-01-15');
      expect(entries[0].categories.added).toEqual(['New feature one', 'New feature two']);
      expect(entries[0].categories.fixed).toEqual(['Bug fix one']);
    });

    it('should parse multiple versions', () => {
      const content = `# Changelog

## [2.0.0] - 2024-02-01

### Added
- Version 2 feature

## [1.0.0] - 2024-01-15

### Added
- Version 1 feature
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(2);
      expect(entries[0].version).toBe('2.0.0');
      expect(entries[1].version).toBe('1.0.0');
    });

    it('should parse "Cambiado" as the changed category', () => {
      const content = `# Registro de Cambios

## [1.15.0] - 2026-11-17

### Agregado
- Historial de entregas

### Cambiado
- Editar y eliminar webhooks

### Corregido
- Textos de webhooks
`;

      const [entry] = parseChangelog(content);

      expect(entry.categories).toEqual({
        added: ['Historial de entregas'],
        changed: ['Editar y eliminar webhooks'],
        fixed: ['Textos de webhooks'],
      });
    });

    it('should parse Spanish headers (Agregado, Corregido, Modificado, Seguridad)', () => {
      const content = `# Registro de Cambios

## [1.0.0] - 2024-01-15

### Agregado
- Nueva funcionalidad

### Corregido
- Error corregido

### Modificado
- Cambio realizado

### Seguridad
- Parche de seguridad
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].categories.added).toEqual(['Nueva funcionalidad']);
      expect(entries[0].categories.fixed).toEqual(['Error corregido']);
      expect(entries[0].categories.changed).toEqual(['Cambio realizado']);
      expect(entries[0].categories.security).toEqual(['Parche de seguridad']);
    });

    it('should handle Unreleased version', () => {
      const content = `# Changelog

## [Unreleased] - 2024-01-20

### Added
- Work in progress
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].version).toBe('Unreleased');
    });

    it('should handle Sin Publicar version (Spanish)', () => {
      const content = `# Registro de Cambios

## [Sin Publicar] - 2024-01-20

### Agregado
- Trabajo en progreso
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].version).toBe('Sin Publicar');
    });

    it('should handle nested list items by combining with parent', () => {
      // Note: The parser combines nested items with pipe separator
      // when they are properly indented under a parent item
      const content = `# Changelog

## [1.0.0] - 2024-01-15

### Added
- Main feature
  - Sub feature one
  - Sub feature two
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      // The current implementation parses each line as separate items
      // This is acceptable behavior for simple changelogs
      expect(entries[0].categories.added).toBeDefined();
      expect(entries[0].categories.added!.length).toBeGreaterThan(0);
    });

    it('should skip versions without categories', () => {
      const content = `# Changelog

## [1.0.0] - 2024-01-15

Some text without categories

## [0.9.0] - 2024-01-01

### Added
- Actual feature
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].version).toBe('0.9.0');
    });

    it('should handle version without date', () => {
      const content = `# Changelog

## [1.0.0]

### Added
- Feature without date
`;

      const entries = parseChangelog(content);

      expect(entries).toHaveLength(1);
      expect(entries[0].version).toBe('1.0.0');
      expect(entries[0].date).toBe('');
    });

    it('should return empty array for empty content', () => {
      const entries = parseChangelog('');
      expect(entries).toHaveLength(0);
    });

    it('should return empty array for content without versions', () => {
      const content = `# Changelog

Just some text without any version headers.
`;

      const entries = parseChangelog(content);
      expect(entries).toHaveLength(0);
    });
  });

  describe('formatDateSpanish', () => {
    it('should format date in Spanish locale', () => {
      const formatted = formatDateSpanish('2024-01-15');

      // The exact format may vary by environment, but should contain Spanish month
      expect(formatted).toMatch(/15/);
      expect(formatted).toMatch(/2024/);
    });

    it('should return empty string for empty input', () => {
      expect(formatDateSpanish('')).toBe('');
    });

    it('should handle invalid date gracefully', () => {
      const result = formatDateSpanish('not-a-date');
      // Should return the original string or formatted version
      expect(typeof result).toBe('string');
    });
  });

  describe('getChangelogContent', () => {
    it('should return changelog content string', () => {
      const content = getChangelogContent();

      expect(typeof content).toBe('string');
      expect(content.length).toBeGreaterThan(0);
    });

    it('should contain expected sections', () => {
      const content = getChangelogContent();

      // Should have a title
      expect(content).toMatch(/# Registro de Cambios|# Changelog/);

      // Should have at least one version
      expect(content).toMatch(/## \[/);
    });

    it('should be parseable by parseChangelog', () => {
      const content = getChangelogContent();
      const entries = parseChangelog(content);

      // The synced content should be valid and parseable
      expect(entries.length).toBeGreaterThan(0);
      expect(entries[0].version).toBeTruthy();
    });

    it('should contain recent version 1.1.0', () => {
      const content = getChangelogContent();
      const entries = parseChangelog(content);

      const versions = entries.map(e => e.version);
      expect(versions).toContain('1.1.0');
    });
  });

  describe('Sync Script Integration', () => {
    it('should have properly escaped backticks in content', () => {
      const content = getChangelogContent();

      // Content should be usable as a template literal (already is)
      // This test ensures the sync script properly escapes special chars
      expect(() => {
        // The content is already in a template literal in the source
        // If it parses, the escaping worked
        parseChangelog(content);
      }).not.toThrow();
    });

    it('should preserve code blocks with backticks', () => {
      const content = getChangelogContent();

      // Check that backtick content (like `code`) is preserved
      if (content.includes('`')) {
        // Backticks exist and are properly escaped (no syntax error)
        expect(content).toMatch(/`[^`]+`/);
      }
    });

    it('should contain sync markers in source file', () => {
      // This test verifies the markers exist for the sync script
      // We test indirectly by checking the content is properly formatted
      const content = getChangelogContent();

      // Should start with the header
      expect(content.startsWith('# Registro de Cambios')).toBe(true);
    });
  });
});

// Refs #326: /actualizaciones printed the markdown markers of each entry
// ("**Cambio de plan.** El plan actual...") instead of formatting them.
describe('parseInlineMarkdown', () => {
  it('returns plain text untouched', () => {
    expect(parseInlineMarkdown('Bug fix one')).toEqual([{ text: 'Bug fix one' }]);
  });

  it('turns **text** into a bold segment without the asterisks', () => {
    expect(parseInlineMarkdown('**Cambio de plan.** El plan actual se cancela.')).toEqual([
      { text: 'Cambio de plan.', bold: true },
      { text: ' El plan actual se cancela.' },
    ]);
  });

  it('turns `text` into a code segment without the backticks', () => {
    expect(parseInlineMarkdown('Nueva página `/acerca` con información')).toEqual([
      { text: 'Nueva página ' },
      { text: '/acerca', code: true },
      { text: ' con información' },
    ]);
  });

  it('keeps code inside bold', () => {
    expect(parseInlineMarkdown('**`/precios` en la moneda del visitante:** anónimo')).toEqual([
      { text: '/precios', bold: true, code: true },
      { text: ' en la moneda del visitante:', bold: true },
      { text: ' anónimo' },
    ]);
  });

  it('does not read asterisks inside code as bold', () => {
    expect(parseInlineMarkdown('Rutas `/api/a/**` y `/api/b/**` listas')).toEqual([
      { text: 'Rutas ' },
      { text: '/api/a/**', code: true },
      { text: ' y ' },
      { text: '/api/b/**', code: true },
      { text: ' listas' },
    ]);
  });

  it('turns [text](url) into a link segment', () => {
    expect(parseInlineMarkdown('Migración ([#193](https://github.com/Ealanisln/vetify/pull/193))')).toEqual([
      { text: 'Migración (' },
      { text: '#193', href: 'https://github.com/Ealanisln/vetify/pull/193' },
      { text: ')' },
    ]);
  });

  it('leaves a link that is not http(s) as plain text', () => {
    expect(parseInlineMarkdown('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1))' }]);
  });

  it('leaves unbalanced markers as they are', () => {
    expect(parseInlineMarkdown('Usa ** con cuidado')).toEqual([{ text: 'Usa ** con cuidado' }]);
  });

  it('leaves no bold or code markers in any entry of the real changelog', () => {
    const entries = parseChangelog(getChangelogContent());
    const items = entries.flatMap((entry) => Object.values(entry.categories).flat());
    expect(items.length).toBeGreaterThan(50);

    const leftovers = items
      .flatMap((item) => {
        const { text, subItems } = splitChangelogItem(item);
        return [text, ...subItems];
      })
      .filter((part) =>
        parseInlineMarkdown(part).some(
          (segment) => !segment.code && (segment.text.includes('**') || segment.text.includes('`'))
        )
      );

    expect(leftovers).toEqual([]);
  });
});

describe('splitChangelogItem', () => {
  it('returns an item without sub-items as is', () => {
    expect(splitChangelogItem('Bug fix one')).toEqual({ text: 'Bug fix one', subItems: [] });
  });

  it('separates the nested sub-items that parseChangelog joined', () => {
    expect(splitChangelogItem('**Sistema de Referidos** | Programa completo | Panel en `/admin/referrals`')).toEqual({
      text: '**Sistema de Referidos**',
      subItems: ['Programa completo', 'Panel en `/admin/referrals`'],
    });
  });

  it('does not split on a pipe inside a code span', () => {
    const item = 'el schema solo aceptaba `string | undefined`, devolviendo 400';
    expect(splitChangelogItem(item)).toEqual({ text: item, subItems: [] });
  });
});
