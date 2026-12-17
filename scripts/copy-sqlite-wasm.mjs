import { copyFile, mkdir } from 'node:fs/promises';

const source = 'node_modules/sql.js/dist/sql-wasm.wasm';
const destinationDirectory = 'public/assets';
const destination = `${destinationDirectory}/sql-wasm.wasm`;

await mkdir(destinationDirectory, { recursive: true });
await copyFile(source, destination);
process.stdout.write(`Prepared SQLite WASM asset: ${destination}\n`);
