import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  MAX_PHOTO_BYTES,
  normalizeProfileImage,
  PhotoImageValidationError,
} from "./profile-image.ts";

test("normalizes PNG to bounded JPEG and limits dimensions", async () => {
  const source = await sharp({
    create: {
      width: 1600,
      height: 900,
      channels: 3,
      background: { r: 220, g: 80, b: 100 },
    },
  }).png().toBuffer();

  const result = await normalizeProfileImage(source);
  const metadata = await sharp(result).metadata();

  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.width, 1080);
  assert.equal(metadata.height, 608);
  assert.ok(result.length <= MAX_PHOTO_BYTES);
});

test("rejects input larger than 2 MB before decoding", async () => {
  await assert.rejects(
    normalizeProfileImage(Buffer.alloc(MAX_PHOTO_BYTES + 1)),
    PhotoImageValidationError
  );
});

test("rejects unsupported formats", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>');
  await assert.rejects(normalizeProfileImage(svg), PhotoImageValidationError);
});

test("rejects corrupt image bytes", async () => {
  await assert.rejects(
    normalizeProfileImage(Buffer.from("not an image")),
    PhotoImageValidationError
  );
});

test("rejects images above the pixel budget from metadata", async () => {
  const oversized = await sharp({
    create: {
      width: 5000,
      height: 5000,
      channels: 3,
      background: { r: 10, g: 20, b: 30 },
    },
  }).png().toBuffer();

  await assert.rejects(
    normalizeProfileImage(oversized),
    PhotoImageValidationError
  );
});
