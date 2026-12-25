import { describe, expect, it } from "vitest";
import { detectImageType } from "./image-type";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("detectImageType", () => {
  it.each([
    [bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg", "jpg"],
    [bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a), "image/png", "png"],
    [bytes(0x47, 0x49, 0x46, 0x38), "image/gif", "gif"],
    [new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "), "image/webp", "webp"],
  ])("detects %#", (input, mediaType, ext) => {
    expect(detectImageType(input)).toEqual({ mediaType, ext });
  });

  it("returns null for anything else", () => {
    expect(detectImageType(bytes(1, 2, 3, 4))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });
});
