/**
 * Photos are made smaller in the browser before they are uploaded: a phone photo is 3 to 8 MB,
 * and a listing shows it at most 1600 px wide. Sending the full file costs the owner's mobile
 * data on the way up and every visitor's on the way down.
 */
const MAX_SIDE = 1600;

/** A phone photo scaled down to 1600 px JPEG; small or unreadable files go as they are. */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size < 600_000 || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
