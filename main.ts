// main.ts — hands Senja Speedway in. It copies game/ and screenshots/ from
// this repository into the output directory (MAKEFUN_OUTPUT_DIR, or /output)
// and writes /output/dossier.json with buildDossier from the kit's library.
// Node 22, standard library only; running it twice writes the same bytes.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)));
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// Never copy the repository into itself: an output directory inside the
// repo would make cpSync copy game/ into its own destination forever.
if (outDir === repoRoot || outDir.startsWith(repoRoot + '/')) {
  fail(`MAKEFUN_OUTPUT_DIR must be outside the repository, not ${outDir}`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// One refusal, as lines: what went wrong and which cap (if any) it broke.
export function dossierRefusals(error: unknown): string[] {
  if (error instanceof DossierError) {
    const lines = [`dossier refused: ${error.message}`];
    if (error.limit) lines.push(`cap broken: ${error.limit}`);
    return lines;
  }
  if (error instanceof Error) return [`failed: ${error.message}`];
  return [`failed: ${String(error)}`];
}

// The whole refusal report, for printing to stderr before exiting 1.
export function refusalReport(error: unknown): string {
  const lines = dossierRefusals(error);
  return ['Senja Speedway could not be handed in:', ...lines.map((l) => `  - ${l}`)].join('\n');
}

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outDir, name);
  if (!existsSync(from) || !statSync(from).isDirectory()) {
    fail(`missing ${name}/ in ${repoRoot}`);
  }
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

function main(): void {
  mkdirSync(outDir, { recursive: true });
  copyTree('game');
  copyTree('screenshots');
  rmSync(join(outDir, 'dossier.json'), { force: true });

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(outDir, CAPS);
  } catch (error) {
    console.error(refusalReport(error));
    process.exit(1);
  }
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const gameFiles = readdirSync(join(outDir, 'game'), { recursive: true }).length;
  const shotFiles = readdirSync(join(outDir, 'screenshots')).filter((f) => !f.startsWith('.'));
  console.log(`Senja Speedway handed in to ${outDir}`);
  console.log(`  game/: ${gameFiles} entries`);
  console.log(`  screenshots/: ${shotFiles.join(', ')}`);
  console.log(`  dossier.json: ${dossier.length} bytes`);
}

main();
