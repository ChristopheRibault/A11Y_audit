import { execFile } from 'node:child_process';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Modules réellement chargés (URL résolues) quand Node importe `entry`, dans un processus séparé :
 * c'est le graphe à l'exécution, imports de type effacés compris (spec 5.1, point d'entrée léger).
 */
export async function runtimeImports(entry: string): Promise<string[]> {
  const script = `
import { registerHooks } from 'node:module';
const seen = new Set();
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    seen.add(resolved.url);
    return resolved;
  },
});
await import(${JSON.stringify(pathToFileURL(entry).href)});
process.stdout.write(JSON.stringify([...seen]));
`;
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: dirname(entry),
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(stdout) as string[];
}
