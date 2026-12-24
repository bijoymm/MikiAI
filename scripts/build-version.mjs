import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function nextVersion(current, env = {}) {
  const version = env.MIKI_BUILD_VERSION || current;
  const parts = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[\w.-]+)?$/.exec(version);
  if (!parts) throw Error('Invalid MIKI release version');
  if (env.MIKI_BUILD_VERSION) return version;
  // Cloudflare builds the already versioned commit in an ephemeral checkout.
  if (env.CF_PAGES || env.WORKERS_CI) return version;
  const patch = Number(parts[3]) + 1;
  if (patch > 65535) throw Error('Bump the minor version before packaging on Windows.');
  return [parts[1], parts[2], patch].join('.');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const file = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  pkg.version = nextVersion(pkg.version, process.env);
  writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  console.log('MIKI v' + pkg.version);
}
