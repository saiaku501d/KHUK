// Whether a module was started directly (`node scripts/x.mjs`) rather than imported, on Windows too: there the
// module's URL is «file:///E:/…» and the script's path «E:\…», so comparing them as text never matches.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function isMain(moduleUrl, script = process.argv[1], windows = process.platform === 'win32') {
  if (!script) return false;
  const paths = windows ? path.win32 : path.posix;
  const own = paths.resolve(fileURLToPath(moduleUrl, { windows }));
  const started = paths.resolve(script);
  // Windows paths ignore case («e:\» and «E:\» are the same drive).
  return windows ? own.toLowerCase() === started.toLowerCase() : own === started;
}
