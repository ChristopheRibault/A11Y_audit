#!/usr/bin/env node
// Point d'entrée de `a11y-audit` : la logique est dans `runCli` (testée sans processus séparé).
import { runCli } from './cli.ts';

process.exitCode = await runCli(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
