// @polsia:user-owned — P0: la build di Vercel non deve MAI scrivere sul database.
// @vitest-environment node
// Lo schema arriva al database solo dal workflow manuale .github/workflows/db-schema.yml.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf-8');

describe('build Vercel senza scritture sul database', () => {
  const vercel = JSON.parse(read('vercel.json')) as {
    buildCommand?: string;
    services?: Record<string, { buildCommand?: string; installCommand?: string }>;
  };
  const commands = [
    vercel.buildCommand,
    ...Object.values(vercel.services ?? {}).flatMap((s) => [s.buildCommand, s.installCommand]),
  ].filter((c): c is string => typeof c === 'string');

  it('nessun comando di build o installazione applica lo schema', () => {
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expect(command).not.toMatch(/db\s+push|migrate\s+(deploy|dev|reset)|db\s+execute/);
      expect(command).not.toMatch(/accept-data-loss|force-reset/);
    }
  });

  it('gli script npm usati dalla build non toccano il database', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> })
      .scripts;
    for (const name of ['build', 'postinstall', 'prebuild', 'postbuild', 'db:generate']) {
      const script = scripts[name];
      if (script) expect(script).not.toMatch(/db\s+push|migrate\s+deploy|db\s+execute/);
    }
  });

  it('il workflow dello schema non usa mai --accept-data-loss e applica solo a mano', () => {
    const workflow = read('.github/workflows/db-schema.yml');
    // Solo i comandi: commenti e nomi dei passi possono citare il flag per dire che non si usa.
    const commands = workflow
      .split('\n')
      .filter((line) => !/^\s*(#|- name:|name:)/.test(line))
      .join('\n');
    expect(commands).not.toMatch(/accept-data-loss|force-reset/);
    expect(workflow).toMatch(/if: inputs\.applica && steps\.anteprima\.outputs\.code == '2'/);
    expect(workflow).toMatch(/environment: database-produzione/);
  });
});
