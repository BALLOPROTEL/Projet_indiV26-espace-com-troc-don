import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isJuryImageFile, MAX_IMAGE_BYTES } from './jury-image.mjs';
import { verifyExistingFile } from './jury-assets-fetch.mjs';

function fixtures(t) {
  const parent = mkdtempSync(join(tmpdir(), 'jury-image-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, 'assets');
  mkdirSync(root);
  return { root, parent };
}

function writeImage(root, name, header, trailer = '') {
  const bytes = Buffer.alloc(64);
  Buffer.from(header, 'hex').copy(bytes);
  Buffer.from(trailer, 'hex').copy(bytes, bytes.length - trailer.length / 2);
  const path = join(root, name);
  writeFileSync(path, bytes);
  return path;
}

test('reads signatures for all supported formats from regular files, including partial downloads', t => {
  const { root } = fixtures(t);
  const jpg = writeImage(root, '01.jpeg', 'ffd8ff', 'ffd9');
  assert.equal(verifyExistingFile(root, jpg), true);
  assert.equal(isJuryImageFile(root, writeImage(root, '02.png', '89504e470d0a1a0a0000000d49484452')), true);
  const partial = writeImage(root, '03.part', '52494646000000005745425056503858');
  assert.equal(isJuryImageFile(root, partial, '.webp'), true);
  assert.equal(isJuryImageFile(root, partial, '.png'), false);
  assert.equal(isJuryImageFile(root, partial), false);
});

test('rejects directories, truncated images and oversized files and distinguishes missing files', t => {
  const { root } = fixtures(t);
  assert.equal(verifyExistingFile(root, join(root, 'absent.jpg')), false);
  assert.equal(isJuryImageFile(root, root), false);
  const file = writeImage(root, '01.jpg', 'ffd8ff');
  assert.throws(() => verifyExistingFile(root, file), /invalid/);
  truncateSync(file, 63);
  assert.equal(isJuryImageFile(root, file), false);
  truncateSync(file, MAX_IMAGE_BYTES + 1);
  assert.equal(isJuryImageFile(root, file), false);
});

test('limits reads to regular entries within the media directory', t => {
  const { root, parent } = fixtures(t);
  const elsewhere = writeImage(parent, 'elsewhere.jpg', 'ffd8ff', 'ffd9');
  assert.equal(isJuryImageFile(root, elsewhere), false);
  const file = writeImage(root, '01.jpg', 'ffd8ff', 'ffd9');
  const alias = join(root, 'alias.jpg');
  symlinkSync(file, alias);
  assert.throws(() => verifyExistingFile(root, alias));
});
