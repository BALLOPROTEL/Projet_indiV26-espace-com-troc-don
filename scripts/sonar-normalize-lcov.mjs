import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const services = ['catalog-service', 'marketplace-service', 'notification-service', 'commerce-service', 'gateway', 'web'];

function validateCoordinates(root, report) {
  for (const record of report.split('end_of_record')) {
    const source = /^SF:(.+)$/m.exec(record)?.[1]?.trim();
    if (!source) continue;
    const maxLine = readFileSync(resolve(root, source), 'utf8')
      .replace(/\r?\n$/, '').split(/\r?\n/).length;
    for (const match of record.matchAll(/^(DA|FN|BRDA):([^\r\n]*)/gm)) {
      const coordinate = match[2].split(',')[0];
      const line = Number(coordinate);
      if (!/^[1-9]\d*$/.test(coordinate) || !Number.isSafeInteger(line) || line > maxLine) {
        throw new Error('Invalid LCOV ' + match[1] + ' line ' + coordinate + ' in ' + source);
      }
    }
  }
}

export function normalizeReports(root) {
  const output = resolve(root, 'reports/sonar');
  mkdirSync(output, { recursive: true });

  for (const service of services) {
    const report = resolve(root, 'coverage', service, 'lcov.info');
    const app = resolve(root, 'apps', service);
    let sources = 0;
    const normalized = readFileSync(report, 'utf8').replace(/^SF:(.+)$/gm, (_, raw) => {
      const source = raw.trim();
      const candidates = isAbsolute(source) ? [source] : [resolve(app, source), resolve(root, source)];
      const file = candidates.find(candidate => {
        const rel = relative(app, candidate);
        return rel !== '' && !rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel) && existsSync(candidate);
      });
      if (!file) throw new Error('Unresolved or out-of-scope LCOV path for ' + service + ': ' + source);
      if (service === 'gateway' && (!relative(app, file).startsWith('src' + sep) || !file.endsWith('.ts'))) {
        throw new Error('Gateway LCOV must reference TypeScript sources: ' + source);
      }
      const appRelative = relative(app, file).split(sep).join('/');
      const testPath = appRelative.split('/').some(part => ['test', 'tests', '__tests__'].includes(part));
      if (service === 'web' && (!/\.tsx?$/.test(appRelative) || testPath ||
        /\.(?:test|spec)\.tsx?$/.test(appRelative))) {
        throw new Error('Web LCOV must reference production TypeScript sources: ' + source);
      }
      sources++;
      return 'SF:' + relative(root, file).split(sep).join('/');
    });
    if (!sources) throw new Error('No source records in ' + report);
    validateCoordinates(root, normalized);
    writeFileSync(resolve(output, service + '.lcov'), normalized);
    console.log(service + ': ' + sources + ' LCOV source records normalized');
  }
}

export function assertDisjointWebCoverage(root) {
  const sources = name => new Set(
    [...readFileSync(resolve(root, 'reports/sonar', name + '.lcov'), 'utf8')
      .matchAll(/^SF:(.+)$/gm)].map(match => match[1].trim())
  );
  const web = sources('web');
  const tools = sources('tools');
  if (!web.size || !tools.size) throw new Error('Missing LCOV source records for overlap check');
  const duplicates = [...web].filter(source => tools.has(source));
  if (duplicates.length) throw new Error('Duplicate Web LCOV source: ' + duplicates.join(', '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === '--check-web-overlap') assertDisjointWebCoverage(process.cwd());
  else normalizeReports(process.cwd());
}
