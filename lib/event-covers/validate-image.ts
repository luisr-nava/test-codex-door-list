import "server-only";

import { Buffer } from "node:buffer";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { EventCoverError } from "./errors";
import { maxEventCoverBytes } from "./limits";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegEnd = Buffer.from([0xff, 0xd9]);
const pngAnimationChunks = new Set(["acTL", "fcTL", "fdAT"]);

export async function readCoverBody(request: Request, limit: number, overflowStatus: number) {
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) throw new EventCoverError(400);
  if (length !== null && Number(length) > limit) throw new EventCoverError(overflowStatus);
  if (!request.body) throw new EventCoverError(400);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new EventCoverError(overflowStatus);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof EventCoverError) throw error;
    throw new EventCoverError(400);
  } finally {
    reader.releaseLock();
  }

  if (!size) throw new EventCoverError(400);
  return Buffer.concat(chunks, size);
}

function validatePng(bytes: Buffer) {
  for (let offset = pngSignature.length; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataEnd = offset + 8 + length;
    if (dataEnd + 4 > bytes.length) break;
    if (pngAnimationChunks.has(type)) throw new EventCoverError(415);
    if (crc32(bytes.subarray(offset + 4, dataEnd)) !== bytes.readUInt32BE(dataEnd)) break;
    if (type === "IEND" && length === 0 && dataEnd + 4 === bytes.length) return;
    offset = dataEnd + 4;
  }
  throw new EventCoverError(422);
}

function validateWebp(bytes: Buffer) {
  const containerLength = bytes.readUInt32LE(4) + 8;
  if (containerLength !== bytes.length) throw new EventCoverError(422);

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (dataStart + length > bytes.length) throw new EventCoverError(422);
    if (type === "ANIM" || type === "ANMF" || (type === "VP8X" && length > 0 && (bytes[dataStart] & 2))) {
      throw new EventCoverError(415);
    }
    offset = dataStart + length + (length % 2);
  }
  if (offset !== bytes.length) throw new EventCoverError(422);
}

export async function validateCoverImage(request: Request) {
  const bytes = await readCoverBody(request, maxEventCoverBytes, 413);
  let contentType: "image/jpeg" | "image/png" | "image/webp";

  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    if (bytes.lastIndexOf(jpegEnd) < 2) throw new EventCoverError(422);
    contentType = "image/jpeg";
  } else if (bytes.subarray(0, 8).equals(pngSignature)) {
    validatePng(bytes);
    contentType = "image/png";
  } else if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    validateWebp(bytes);
    contentType = "image/webp";
  } else {
    throw new EventCoverError(415);
  }

  try {
    // Bound the decoded allocation independently of the compressed upload size.
    await sharp(bytes, { failOn: "warning", limitInputPixels: 32_000_000 })
      .timeout({ seconds: 10 }).raw().toBuffer();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    throw new EventCoverError(/timeout|pixel limit|out of memory|unable to allocate/i.test(message) ? 503 : 422);
  }
  return { bytes, contentType };
}
