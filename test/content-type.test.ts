import { describe, expect, it } from "vitest";
import {
  displayFileName,
  isActiveDocumentType,
  previewKind,
  resolveContentType,
  sniffContentType,
  typeFromName,
} from "../src/shared/content-type.js";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);

describe("content types", () => {
  it("prefers a specific declared type, then the name, then the bytes", () => {
    expect(resolveContentType("image/png", "x.mp4", bytes())).toBe("image/png");
    expect(resolveContentType("application/octet-stream", "clip.MP4", bytes())).toBe("video/mp4");
    expect(resolveContentType("", "134e45", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(resolveContentType("", "blob", bytes(0, 1, 2, 3, 0xfe))).toBe("application/octet-stream");
  });

  it("sniffs common formats", () => {
    expect(sniffContentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffContentType(text("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffContentType(text("\0\0\0\x20ftypisom"))).toBe("video/mp4");
    expect(sniffContentType(text("\0\0\0\x20ftypM4A "))).toBe("audio/mp4");
    expect(sniffContentType(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("video/webm");
    expect(sniffContentType(text("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffContentType(text("ID3\x04"))).toBe("audio/mpeg");
  });

  it("sniffs text, markup, and JSON", () => {
    expect(sniffContentType(text("hello world\n"))).toBe("text/plain");
    expect(sniffContentType(text("  <!DOCTYPE html><html>"))).toBe("text/html");
    expect(sniffContentType(text('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">'))).toBe("image/svg+xml");
    expect(sniffContentType(text('{"a": [1, 2'))).toBe("application/json");
    // A UTF-8 character cut at the end of the sample is still text.
    expect(sniffContentType(text("café").subarray(0, 4))).toBe("text/plain");
  });

  it("maps names and preview kinds", () => {
    expect(typeFromName("Report.PDF")).toBe("application/pdf");
    expect(typeFromName("noextension")).toBeUndefined();
    expect(previewKind("video/webm")).toBe("video");
    expect(previewKind("application/json")).toBe("text");
    expect(previewKind("application/zip")).toBe("none");
  });

  it("flags types that would run script as documents", () => {
    for (const type of ["text/html", "application/xhtml+xml", "image/svg+xml", "text/xml", "text/javascript"]) {
      expect(isActiveDocumentType(type)).toBe(true);
    }
    for (const type of ["image/png", "video/mp4", "application/pdf", "text/plain", "application/json"]) {
      expect(isActiveDocumentType(type)).toBe(false);
    }
  });
});

describe("displayFileName", () => {
  it("gives a generic name the extension of its detected type", () => {
    expect(displayFileName("public-file-711c7e20006ff3e0.bin", "image/jpeg")).toBe("public-file-711c7e20006ff3e0.jpg");
    expect(displayFileName("public-file-41852ea4.bin", "video/mp4")).toBe("public-file-41852ea4.mp4");
  });

  it("keeps a name that already says what it is, or a type without an extension", () => {
    expect(displayFileName("lucky.jpg", "image/jpeg")).toBe("lucky.jpg");
    expect(displayFileName("data.bin", "application/octet-stream")).toBe("data.bin");
    expect(displayFileName("notes", "text/plain")).toBe("notes");
  });
});
