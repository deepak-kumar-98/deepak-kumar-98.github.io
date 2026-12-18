const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return value;
});

const UTF8_FLAG = 1 << 11;
const FIRST_DOS_DATE = 0x21;
const ZIP32_LIMIT = 0xffffffff;
const FILE_HEADER_SIZE = 30;
const DIRECTORY_ENTRY_SIZE = 46;
const END_RECORD_SIZE = 22;
const encoder = new TextEncoder();

function crc32(content) {
  let crc = 0xffffffff;
  for (const byte of content) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function fileHeader(name, size, checksum) {
  const header = new Uint8Array(FILE_HEADER_SIZE + name.length);
  const fields = new DataView(header.buffer);
  fields.setUint32(0, 0x04034b50, true);
  fields.setUint16(4, 20, true); // Minimum ZIP version, 2.0.
  fields.setUint16(6, UTF8_FLAG, true);
  fields.setUint16(12, FIRST_DOS_DATE, true);
  fields.setUint32(14, checksum, true);
  fields.setUint32(18, size, true);
  fields.setUint32(22, size, true);
  fields.setUint16(26, name.length, true);
  header.set(name, FILE_HEADER_SIZE);
  return header;
}

function directoryEntry(name, size, checksum, offset) {
  const entry = new Uint8Array(DIRECTORY_ENTRY_SIZE + name.length);
  const fields = new DataView(entry.buffer);
  fields.setUint32(0, 0x02014b50, true);
  fields.setUint16(4, 20, true);
  fields.setUint16(6, 20, true);
  fields.setUint16(8, UTF8_FLAG, true);
  fields.setUint16(14, FIRST_DOS_DATE, true);
  fields.setUint32(16, checksum, true);
  fields.setUint32(20, size, true);
  fields.setUint32(24, size, true);
  fields.setUint16(28, name.length, true);
  fields.setUint32(42, offset, true);
  entry.set(name, DIRECTORY_ENTRY_SIZE);
  return entry;
}

// Store each file uncompressed so archive creation needs no browser dependencies.
export function createZip(files) {
  if (files.length >= 0xffff) {
    throw new Error("Too many files for one ZIP. Convert fewer files at a time.");
  }

  const contents = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    if (!name.length || name.length > 0xffff) {
      throw new Error("A file has an invalid name for a ZIP download.");
    }

    const size = file.content.byteLength;
    const fileOffset = offset;
    offset += FILE_HEADER_SIZE + name.length + size;
    directorySize += DIRECTORY_ENTRY_SIZE + name.length;
    if (offset + directorySize + END_RECORD_SIZE >= ZIP32_LIMIT) {
      throw new Error("The ZIP would be too large. Convert fewer files at a time.");
    }

    const checksum = crc32(file.content);
    contents.push(fileHeader(name, size, checksum), file.content);
    directory.push(directoryEntry(name, size, checksum, fileOffset));
  }

  const end = new Uint8Array(END_RECORD_SIZE);
  const fields = new DataView(end.buffer);
  fields.setUint32(0, 0x06054b50, true);
  fields.setUint16(8, files.length, true);
  fields.setUint16(10, files.length, true);
  fields.setUint32(12, directorySize, true);
  fields.setUint32(16, offset, true);
  return new Blob([...contents, ...directory, end], { type: "application/zip" });
}
