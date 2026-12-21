/**
 * Prepares diagnosis images for the backend's 512,000-byte per-image limit.
 *
 * The 200-pixel minimum follows the existing server-side ImageValidator
 * requirement. JPEG quality does not go below 0.8, matching the lower bound
 * already used by offline sync; if the image cannot fit above these floors,
 * preparation fails rather than returning an unusably small or oversized file.
 */
export const MAX_DIAGNOSIS_IMAGE_BYTES = 512_000;

const MIN_IMAGE_WIDTH = 200;
const MIN_IMAGE_HEIGHT = 200;
const MAX_IMAGE_DIMENSION = 4096;
const MAX_IMAGE_PIXELS = 12_000_000;
const JPEG_QUALITIES = [0.9, 0.85, 0.8] as const;
const RESIZE_FACTOR = 0.85;

export class ImagePreparationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ImagePreparationError';
  }
}

export interface ImagePreparationOptions {
  /** A meaningful fallback name for Blob values, which do not have a name. */
  filename?: string;
  /** Stored queue metadata used only when the Blob has no MIME type. */
  mimeType?: string;
}

function isFile(image: Blob | File): image is File {
  return typeof File !== 'undefined' && image instanceof File;
}

function sourceFilename(
  image: Blob | File,
  fallback?: string,
): string {
  if (isFile(image) && image.name.trim()) return image.name;
  if (fallback?.trim()) return fallback;
  return 'diagnosis-image';
}

function supportedMimeType(value?: string): string | undefined {
  const mimeType = value?.trim().toLowerCase();
  return mimeType === 'image/jpeg' ||
    mimeType === 'image/png' ||
    mimeType === 'image/webp'
    ? mimeType
    : undefined;
}

function mimeTypeFromFilename(filename: string): string | undefined {
  const extension = filename.match(/\.(jpe?g|png|webp)$/i)?.[1]?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  return undefined;
}

function resolveMimeType(
  image: Blob | File,
  filename: string,
  fallbackMimeType?: string,
): string {
  const declaredMimeType = supportedMimeType(image.type);
  const filenameMimeType = mimeTypeFromFilename(filename);
  const metadataMimeType = supportedMimeType(fallbackMimeType);
  const resolved = declaredMimeType || filenameMimeType || metadataMimeType;
  if (!resolved) {
    throw new ImagePreparationError(
      'The image type could not be determined safely. Choose a JPEG, PNG, or WEBP image.',
    );
  }
  return resolved;
}

function filenameForMimeType(filename: string, mimeType: string): string {
  const extension = filename.match(/\.[^.]+$/)?.[0].toLowerCase();
  const isCompatible = mimeType === 'image/jpeg'
    ? extension === '.jpg' || extension === '.jpeg'
    : mimeType === 'image/png'
      ? extension === '.png'
      : extension === '.webp'
        ? extension === '.webp'
        : false;
  if (isCompatible) return filename;

  const stem = filename.replace(/\.[^.]*$/, '') || 'diagnosis-image';
  const canonicalExtension = mimeType === 'image/jpeg'
    ? '.jpg'
    : mimeType === 'image/png'
      ? '.png'
      : '.webp';
  return `${stem}${canonicalExtension}`;
}

function jpegFilename(filename: string): string {
  const trimmed = filename.trim();
  const stem = trimmed.replace(/\.[^.]*$/, '') || 'diagnosis-image';
  return `${stem}.jpg`;
}

function createFile(
  contents: Blob,
  filename: string,
  lastModified: number,
  mimeType: string,
): File {
  if (typeof File === 'undefined') {
    throw new ImagePreparationError(
      'This browser cannot create the prepared diagnosis image.',
    );
  }

  return new File([contents], filename, {
    type: mimeType,
    lastModified,
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size === 0) {
            reject(
              new ImagePreparationError(
                'The browser could not encode the prepared diagnosis image.',
              ),
            );
            return;
          }
          if (blob.type.toLowerCase() !== 'image/jpeg') {
            reject(
              new ImagePreparationError(
                'The browser returned an unsupported image format instead of JPEG.',
              ),
            );
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        quality,
      );
    } catch (error) {
      reject(
        new ImagePreparationError(
          'The browser could not encode the prepared diagnosis image.',
          { cause: error },
        ),
      );
    }
  });
}

/**
 * Return a File suitable for either diagnosis endpoint. Files already within
 * the limit retain object identity; oversized files are encoded as JPEG and
 * returned only after the encoded byte size has been checked.
 */
export async function prepareDiagnosisImage(
  image: Blob | File,
  options: ImagePreparationOptions = {},
): Promise<File> {
  if (image.size <= MAX_DIAGNOSIS_IMAGE_BYTES) {
    const originalFilename = sourceFilename(image, options.filename);
    const mimeType = resolveMimeType(image, originalFilename, options.mimeType);
    const filename = filenameForMimeType(originalFilename, mimeType);
    if (
      isFile(image) &&
      image.name === filename &&
      image.type.toLowerCase() === mimeType
    ) {
      return image;
    }

    const prepared = createFile(
      image,
      filename,
      isFile(image) ? image.lastModified : Date.now(),
      mimeType,
    );
    if (prepared.size > MAX_DIAGNOSIS_IMAGE_BYTES) {
      throw new ImagePreparationError(
        `The prepared image exceeds the ${MAX_DIAGNOSIS_IMAGE_BYTES.toLocaleString()}-byte diagnosis limit.`,
      );
    }
    return prepared;
  }

  if (typeof createImageBitmap !== 'function') {
    throw new ImagePreparationError(
      'This browser cannot decode images for diagnosis preparation.',
    );
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image);
  } catch (error) {
    throw new ImagePreparationError(
      'The selected image could not be decoded for diagnosis.',
      { cause: error },
    );
  }

  try {
    if (
      bitmap.width < MIN_IMAGE_WIDTH ||
      bitmap.height < MIN_IMAGE_HEIGHT
    ) {
      throw new ImagePreparationError(
        `The image must be at least ${MIN_IMAGE_WIDTH} × ${MIN_IMAGE_HEIGHT} pixels to prepare it for diagnosis.`,
      );
    }

    const minimumScale = Math.max(
      MIN_IMAGE_WIDTH / bitmap.width,
      MIN_IMAGE_HEIGHT / bitmap.height,
    );
    const maximumSafeScale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(MAX_IMAGE_PIXELS / (bitmap.width * bitmap.height)),
    );
    if (minimumScale > maximumSafeScale) {
      throw new ImagePreparationError(
        'The image dimensions are too extreme to prepare safely for diagnosis.',
      );
    }
    let scale = maximumSafeScale;

    const canvas = document.createElement('canvas');

    const filename = jpegFilename(sourceFilename(image, options.filename));
    const lastModified = isFile(image) ? image.lastModified : Date.now();

    while (true) {
      canvas.width = Math.max(
        MIN_IMAGE_WIDTH,
        Math.round(bitmap.width * scale),
      );
      canvas.height = Math.max(
        MIN_IMAGE_HEIGHT,
        Math.round(bitmap.height * scale),
      );

      // Resizing the canvas resets its context state, so set these on each pass.
      const resizeContext = canvas.getContext('2d');
      if (!resizeContext) {
        throw new ImagePreparationError(
          'The browser could not create a canvas to prepare the image.',
        );
      }
      resizeContext.imageSmoothingEnabled = true;
      resizeContext.imageSmoothingQuality = 'high';
      resizeContext.fillStyle = '#ffffff';
      resizeContext.fillRect(0, 0, canvas.width, canvas.height);
      resizeContext.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of JPEG_QUALITIES) {
        const encoded = await encodeCanvas(canvas, quality);
        if (encoded.size <= MAX_DIAGNOSIS_IMAGE_BYTES) {
          const prepared = createFile(
            encoded,
            filename,
            lastModified,
            'image/jpeg',
          );
          if (prepared.size <= MAX_DIAGNOSIS_IMAGE_BYTES) return prepared;
        }
      }

      if (scale <= minimumScale) break;
      scale = Math.max(minimumScale, scale * RESIZE_FACTOR);
    }

    throw new ImagePreparationError(
      `This image could not be reduced to ${MAX_DIAGNOSIS_IMAGE_BYTES.toLocaleString()} bytes while preserving the minimum ${MIN_IMAGE_WIDTH} × ${MIN_IMAGE_HEIGHT} diagnosis size and JPEG quality of 0.8. Choose a smaller or simpler image.`,
    );
  } catch (error) {
    if (error instanceof ImagePreparationError) throw error;
    throw new ImagePreparationError(
      'The browser encountered an error while preparing this image for diagnosis.',
      { cause: error },
    );
  } finally {
    bitmap.close();
  }
}
