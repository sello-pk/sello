/**
 * Makes a photo smaller before upload: the longest side becomes 1600 pixels at most.
 * The whole photo is kept. Lists show the middle of it, the vehicle page shows all of it.
 */
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.82;

export async function compressImageFile(file) {
  if (!file || !file.type.startsWith("image/")) return file;

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;

      if (width > MAX_EDGE || height > MAX_EDGE) {
        const scale = Math.min(MAX_EDGE / width, MAX_EDGE / height, 1);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
          resolve(new File([blob], name, { type: "image/jpeg" }));
        },
        "image/jpeg",
        JPEG_QUALITY
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export async function compressImageFiles(files) {
  if (!files || !files.length) return files;
  return Promise.all(files.map((f) => compressImageFile(f)));
}
