import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';

const musicDirectory = join(process.cwd(), 'public', 'music');
const manifestPath = join(musicDirectory, 'playlist.generated.json');
const supportedExtensions = new Set(['.mp3', '.ogg', '.m4a', '.wav', '.webm']);

function titleFromFilename(filename) {
  const withoutExtension = parse(filename).name;
  const withoutTrackNumber = withoutExtension.replace(/^\s*\d+\s*[._)\]-]*\s*/, '');
  return withoutTrackNumber.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || withoutExtension;
}

// Vite's history fallback treats an encoded comma (%2C) as an unknown route on Windows.
// Keep commas literal while encoding every character that could change URL semantics.
function encodeStaticFilename(filename) {
  return encodeURIComponent(filename).replace(/%2C/gi, ',');
}

await mkdir(musicDirectory, { recursive: true });
const entries = await readdir(musicDirectory, { withFileTypes: true });
const files = entries
  .filter((entry) => entry.isFile() && supportedExtensions.has(extname(entry.name).toLowerCase()))
  .map((entry) => entry.name)
  .sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }));

const manifest = `${JSON.stringify({
  version: 1,
  tracks: files.map((file) => ({
    file,
    title: titleFromFilename(file),
    src: `music/${encodeStaticFilename(file)}`
  }))
}, null, 2)}\n`;

let previous = '';
try {
  previous = await readFile(manifestPath, 'utf8');
} catch {
  // The first run creates the manifest.
}

if (manifest !== previous) await writeFile(manifestPath, manifest, 'utf8');
console.log(`Music manifest: ${files.length} track${files.length === 1 ? '' : 's'}`);
