// Obrázky, ZIP a PDF vytvářené pro test na každé platformě.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';

export function storedZip(files) {
  const contents = [];
  const index = [];
  let offset = 0;
  for (const [filename, buffer] of Object.entries(files)) {
    const name = Buffer.from(filename);
    const flags = 0x800;
    const checksum = crc32(buffer);
    const item = Buffer.alloc(30);
    item.writeUInt32LE(0x04034b50, 0);
    item.writeUInt16LE(20, 4);
    item.writeUInt16LE(flags, 6);
    item.writeUInt32LE(checksum, 14);
    item.writeUInt32LE(buffer.length, 18);
    item.writeUInt32LE(buffer.length, 22);
    item.writeUInt16LE(name.length, 26);
    contents.push(item, name, buffer);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(flags, 8);
    record.writeUInt32LE(checksum, 16);
    record.writeUInt32LE(buffer.length, 20);
    record.writeUInt32LE(buffer.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42);
    index.push(record, name);
    offset += item.length + name.length + buffer.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(index.length / 2, 8);
  end.writeUInt16LE(index.length / 2, 10);
  end.writeUInt32LE(index.reduce((size, record) => size + record.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...contents, ...index, end]);
}

export function smallPdf() {
  const data = '0.2 0.4 0.9 rg\n12 14 150 160 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 480] /Contents 4 0 R >>',
    `<< /Length ${data.length} >>\nstream\n${data}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

export async function makeDesktopFixtures(directory) {
  const collection = path.join(directory, 'Snímky a dokumenty');
  await fs.mkdir(collection);
  const image = (width, height, background) => sharp({ create: { width, height, channels: 3, background } });
  const png = await image(640, 400, '#254769').png().toBuffer();
  const jpeg = await image(568, 319, '#ad4a15').jpeg().toBuffer();
  await Promise.all([
    fs.writeFile(path.join(collection, 'fotka1.png'), png),
    fs.writeFile(path.join(collection, 'fotka2.jpg'), jpeg),
    fs.writeFile(path.join(collection, 'fotka10.png'), png),
    fs.writeFile(path.join(collection, 'portfolio.pdf'), smallPdf()),
    fs.writeFile(path.join(collection, 'snímky.zip'), storedZip({ 'vnitřní/foto.png': png })),
  ]);
  return collection;
}
