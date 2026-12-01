import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { extname, sep } from 'node:path';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const validSize = size => size >= 64 && size <= MAX_IMAGE_BYTES;

function matchesSignature(header, trailer, extension) {
  const ext = extension.replace(/^\./, '').toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') {
    return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff &&
      trailer[0] === 0xff && trailer[1] === 0xd9;
  }
  if (ext === 'png') {
    return header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      header.toString('ascii', 12, 16) === 'IHDR';
  }
  return ext === 'webp' && header.toString('ascii', 0, 4) === 'RIFF' &&
    header.toString('ascii', 8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(header.toString('ascii', 12, 16));
}

export function checkImageSignature(bytes, extension) {
  return Buffer.isBuffer(bytes) && validSize(bytes.length) &&
    matchesSignature(bytes, bytes.subarray(-2), extension);
}

export function isJuryImageFile(root, path, extension = extname(path)) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || !validSize(opened.size)) return false;

    // Linux runners can resolve the open handle itself. Elsewhere, verify that
    // the canonical directory entry still identifies the file that was opened.
    const realFile = realpathSync(process.platform === 'linux' ? '/proc/self/fd/' + fd : path);
    if (!realFile.startsWith(realpathSync(root) + sep)) return false;
    const entry = lstatSync(path);
    if (!entry.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino) return false;

    const header = Buffer.alloc(16);
    const trailer = Buffer.alloc(2);
    return readSync(fd, header, 0, header.length, 0) === header.length &&
      readSync(fd, trailer, 0, trailer.length, opened.size - trailer.length) === trailer.length &&
      fstatSync(fd).size === opened.size && matchesSignature(header, trailer, extension);
  } finally {
    closeSync(fd);
  }
}
