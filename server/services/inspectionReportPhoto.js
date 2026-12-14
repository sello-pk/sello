import { getIdentityImageType } from "./profileVerificationRules.js";

const pngCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

export const getInspectionReportPhotoType = (bytes) => {
  const type = getIdentityImageType(bytes);
  if (type !== "image/png") return type;

  let hasImageData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (end + 4 > bytes.length) return null;
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end; index++) {
      crc = (crc >>> 8) ^ pngCrcTable[(crc ^ bytes[index]) & 0xff];
    }
    if ((~crc >>> 0) !== bytes.readUInt32BE(end)) return null;
    const chunk = bytes.toString("ascii", offset + 4, offset + 8);
    if (chunk === "IDAT" && length) hasImageData = true;
    if (chunk === "IEND") return hasImageData && length === 0 && end + 4 === bytes.length ? type : null;
    offset = end + 4;
  }
  return null;
};
