import sharp from "sharp";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 20_000_000;
export const MAX_IMAGE_DIMENSION = 12_000;
export const MAX_PROCESSED_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_PROFILE_PHOTOS = 6;

export class PhotoImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PhotoImageValidationError";
  }
}

/**
 * Validate the decoded image format and dimensions, apply EXIF orientation,
 * resize, flatten transparency and re-encode as JPEG. Re-encoding strips
 * EXIF/XMP/IPTC metadata; only the normalized bytes are stored.
 */
export async function normalizeProfileImage(input: Buffer): Promise<Buffer> {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw new PhotoImageValidationError("The image is empty or invalid.");
  }
  if (input.length > MAX_PHOTO_BYTES) {
    throw new PhotoImageValidationError("The original image must be no larger than 2 MB.");
  }

  const options = {
    limitInputPixels: MAX_IMAGE_PIXELS,
    failOn: "error" as const,
    animated: true,
  };

  try {
    const metadata = await sharp(input, options).metadata();
    if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
      throw new PhotoImageValidationError("Use a JPEG, PNG, or WebP image.");
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (
      width <= 0 ||
      height <= 0 ||
      width > MAX_IMAGE_DIMENSION ||
      height > MAX_IMAGE_DIMENSION ||
      width * height > MAX_IMAGE_PIXELS
    ) {
      throw new PhotoImageValidationError("This image's resolution is too large.");
    }
    if ((metadata.pages ?? 1) > 1) {
      throw new PhotoImageValidationError("Animated images are not supported.");
    }

    // Decode/resize the untrusted original only once. If the first JPEG is
    // unusually large, recompress that bounded 1080px result instead of
    // decoding the original image repeatedly.
    let output = await sharp(input, options)
      .rotate()
      .resize({
        width: 1080,
        height: 1080,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();

    if (output.length <= MAX_PROCESSED_PHOTO_BYTES) return output;

    for (const quality of [75, 65, 55]) {
      output = await sharp(output, options)
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      if (output.length <= MAX_PROCESSED_PHOTO_BYTES) return output;
    }

    throw new PhotoImageValidationError("The processed image exceeds 2 MB.");
  } catch (error) {
    if (error instanceof PhotoImageValidationError) throw error;
    throw new PhotoImageValidationError("The file is corrupted or could not be processed.");
  }
}
