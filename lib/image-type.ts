export type ImageType = {
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  ext: string;
};

/**
 * Detects an image's real format from its first bytes. Don't trust labels:
 * AI Gateway's Flux returns JPEG, and Claude rejects a declared media type
 * that doesn't match the bytes.
 */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  const at = (i: number) => bytes[i];
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff)
    return { mediaType: "image/jpeg", ext: "jpg" };
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47)
    return { mediaType: "image/png", ext: "png" };
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46)
    return { mediaType: "image/gif", ext: "gif" };
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    return { mediaType: "image/webp", ext: "webp" };
  return null;
}
