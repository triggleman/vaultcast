// Turns a .zip into a .tar.gz (the format the in-app speech engine reads). Small and dependency-free:
// reads the zip's central directory, inflates each file and writes plain ustar entries.
import fs from 'node:fs';
import zlib from 'node:zlib';

function tarHeader(name, size, dir) {
  const h = Buffer.alloc(512);
  let prefix = '';
  if (Buffer.byteLength(name) > 100) { const cut = name.lastIndexOf('/', 154); prefix = name.slice(0, cut); name = name.slice(cut + 1); }
  h.write(name, 0, 100); h.write(dir ? '0000755\0' : '0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124); h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136);
  h.write('        ', 148); h.write(dir ? '5' : '0', 156); h.write('ustar\0', 257); h.write('00', 263); h.write(prefix, 345, 155);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}

export function zipToTarGz(zipPath, outPath) {
  const z = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = z.length - 22; i >= Math.max(0, z.length - 66000); i--) if (z.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = z.readUInt16LE(eocd + 10);
  let p = z.readUInt32LE(eocd + 16);
  const parts = [];
  for (let n = 0; n < count; n++) {
    if (z.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip');
    const method = z.readUInt16LE(p + 10), csize = z.readUInt32LE(p + 20), nameLen = z.readUInt16LE(p + 28),
      extraLen = z.readUInt16LE(p + 30), commentLen = z.readUInt16LE(p + 32), local = z.readUInt32LE(p + 42);
    const name = z.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const dataAt = local + 30 + z.readUInt16LE(local + 26) + z.readUInt16LE(local + 28);
    if (name.endsWith('/')) { parts.push(tarHeader(name, 0, true)); continue; }
    const raw = z.subarray(dataAt, dataAt + csize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error('Unsupported zip compression');
    parts.push(tarHeader(name, data.length, false), data);
    if (data.length % 512) parts.push(Buffer.alloc(512 - (data.length % 512)));
  }
  parts.push(Buffer.alloc(1024));
  fs.writeFileSync(outPath, zlib.gzipSync(Buffer.concat(parts), { level: 1 }));
}
