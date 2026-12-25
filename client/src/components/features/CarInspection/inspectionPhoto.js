const MAX_BYTES = 2 * 1024 * 1024;
const MAX_EDGE = 1920;

/**
 * Phone photos are often larger than the 2 MB server limit. Resize those in the
 * browser. The whole frame is kept: cropping could remove the damage shown.
 */
export async function prepareInspectionPhoto(file) {
  if (file.size <= MAX_BYTES) return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MAX_BYTES) return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  }
  throw new Error(`${file.name} is too large. Choose a smaller photo.`);
}
