import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const outputDir = path.resolve('dist');

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walk(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

try {
  const files = await walk(outputDir);
  const maps = files.filter((file) => file.endsWith('.map'));
  const references = [];
  const sourceMapMarkers = [
    '//# sourceMappingURL=',
    '//@ sourceMappingURL=',
    '/*# sourceMappingURL=',
    '/*@ sourceMappingURL='
  ];

  for (const file of files.filter((item) => item.endsWith('.js') || item.endsWith('.css'))) {
    const content = await readFile(file, 'utf8');
    if (sourceMapMarkers.some((marker) => content.includes(marker))) {
      references.push(path.relative(outputDir, file));
    }
  }

  if (maps.length || references.length) {
    console.error('Production source-map check failed.');
    for (const file of maps) console.error(`Source map file: ${path.relative(outputDir, file)}`);
    for (const file of references) console.error(`Source map reference: ${file}`);
    process.exitCode = 1;
  } else {
    console.log(`Production source-map check passed (${files.length} output files inspected).`);
  }
} catch (error) {
  console.error(`Production source-map check could not complete: ${error.message}`);
  process.exitCode = 1;
}
