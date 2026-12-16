export function jpegExif({ iso = 100, aperture = 8, denominator = 125, flash = 0 } = {}) {
  const tiff = Buffer.alloc(88);
  tiff.write('II'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
  tiff.writeUInt16LE(4, 26);
  const entries = [[0x829a, 5, 72], [0x829d, 5, 80], [0x8827, 3, iso], [0x9209, 3, flash]];
  entries.forEach(([tag, format, value], index) => {
    const offset = 28 + index * 12;
    tiff.writeUInt16LE(tag, offset); tiff.writeUInt16LE(format, offset + 2);
    tiff.writeUInt32LE(1, offset + 4); tiff.writeUInt32LE(value, offset + 8);
  });
  // Entries end at 76, followed by next-IFD pointer and the rational data.
  const full = Buffer.concat([tiff.subarray(0, 80), Buffer.alloc(16)]);
  full.writeUInt32LE(80, 36); full.writeUInt32LE(88, 48);
  full.writeUInt32LE(1, 80); full.writeUInt32LE(denominator, 84);
  full.writeUInt32LE(aperture * 10, 88); full.writeUInt32LE(10, 92);
  const segment = Buffer.concat([Buffer.from('Exif\0\0'), full]);
  const size = Buffer.alloc(2); size.writeUInt16BE(segment.length + 2);
  return Buffer.concat([Buffer.from([255,216,255,225]), size, segment, Buffer.from([255,217])]);
}

