import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const sandboxImageDirectory = fileURLToPath(new URL(
  "../node_modules/.sello-featured-sandbox/listing-images/", import.meta.url,
));

export const saveSandboxListingImages = async (files) => {
  const names = files.map(({ buffer }) => {
    let extension;
    if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) extension = "png";
    else if (buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) extension = "jpg";
    else if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") extension = "webp";
    else throw Object.assign(new Error("Upload JPG, PNG, or WebP listing photos."), { statusCode: 400 });
    return `${randomUUID()}.${extension}`;
  });
  await mkdir(sandboxImageDirectory, { recursive: true });
  await Promise.all(files.map(({ buffer }, index) => writeFile(join(sandboxImageDirectory, names[index]), buffer)));
  return names.map((name) => `http://localhost:5173/api/sandbox-listing-images/${name}`);
};
