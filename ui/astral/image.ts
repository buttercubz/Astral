/** The models look at images at about this size. Sending more only takes longer. */
const MOST = 1568;

/** In JPEG, or PNG if it has transparent parts or is a small drawing. It also turns the iPhone's HEIC into something they know. */
export async function shrink(file: File): Promise<File> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MOST / Math.max(image.width, image.height));
  if (scale === 1 && /^image\/(png|jpeg|webp)$/.test(file.type) && file.size < 2_000_000) {
    image.close();
    return file;
  }
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  const context = canvas.getContext("2d")!, png = file.type === "image/png";
  // A JPEG has nothing transparent: what was in a WebP came out black.
  if (!png) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close(); // several photos of a phone, without shrinking, are hundreds of megabytes
  const small = await canvas.convertToBlob(png ? { type: "image/png" } : { type: "image/jpeg", quality: .9 });
  return new File([small], file.name.replace(/(\.[^.]*)?$/, png ? ".png" : ".jpg"), { type: small.type });
}
