import assert from 'node:assert/strict';
import { File as NodeFile } from 'node:buffer';
import test from 'node:test';

import {
  ImagePreparationError,
  MAX_DIAGNOSIS_IMAGE_BYTES,
  prepareDiagnosisImage,
} from './imagePreparation.ts';

globalThis.File = NodeFile;

function makeFile(size, name = 'sample-leaf.png', type = 'image/png') {
  return new File([new Uint8Array(size)], name, { type });
}

function installImageMocks({
  width = 4000,
  height = 3000,
  contextAvailable = true,
  encode = ({ canvasWidth, canvasHeight, quality }) => {
    const qualityFactor = 1 + (0.9 - quality);
    const size = Math.max(
      1,
      Math.ceil(canvasWidth * canvasHeight * 0.2 * qualityFactor),
    );
    return new Blob([new Uint8Array(size)], { type: 'image/jpeg' });
  },
  decode = async () => ({ width, height, close() {} }),
} = {}) {
  const originalDocument = globalThis.document;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  let lastCanvas;

  globalThis.createImageBitmap = decode;
  globalThis.document = {
    createElement(name) {
      assert.equal(name, 'canvas');
      const canvas = {
        width: 0,
        height: 0,
        getContext(kind) {
          assert.equal(kind, '2d');
          if (!contextAvailable) return null;
          return {
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            fillStyle: '',
            fillRect() {},
            drawImage() {},
          };
        },
        toBlob(callback, mimeType, quality) {
          assert.equal(mimeType, 'image/jpeg');
          callback(encode({
            canvasWidth: this.width,
            canvasHeight: this.height,
            quality,
          }));
        },
      };
      lastCanvas = canvas;
      return canvas;
    },
  };

  return {
    get canvas() {
      return lastCanvas;
    },
    restore() {
      if (originalDocument === undefined) delete globalThis.document;
      else globalThis.document = originalDocument;
      if (originalCreateImageBitmap === undefined) {
        delete globalThis.createImageBitmap;
      } else {
        globalThis.createImageBitmap = originalCreateImageBitmap;
      }
    },
  };
}

test('files at and below 512,000 bytes pass through unchanged', async () => {
  const mocks = installImageMocks({
    decode: async () => {
      throw new Error('A compliant file should not be decoded.');
    },
  });
  try {
    for (const size of [MAX_DIAGNOSIS_IMAGE_BYTES - 1, MAX_DIAGNOSIS_IMAGE_BYTES]) {
      const original = makeFile(size);
      const prepared = await prepareDiagnosisImage(original);
      assert.strictEqual(prepared, original);
      assert.equal(prepared.size, size);
    }
  } finally {
    mocks.restore();
  }
});

test('512,001-byte input is prepared and output is within the exact limit', async () => {
  let decoded = false;
  let closed = false;
  const mocks = installImageMocks({
    decode: async () => {
      decoded = true;
      return { width: 4000, height: 3000, close() { closed = true; } };
    },
  });
  try {
    const prepared = await prepareDiagnosisImage(makeFile(512_001));
    assert.equal(decoded, true);
    assert.equal(closed, true);
    assert.ok(prepared.size <= 512_000);
    assert.equal(prepared.type, 'image/jpeg');
    assert.equal(prepared.name, 'sample-leaf.jpg');
    assert.ok(mocks.canvas.width >= 200);
    assert.ok(mocks.canvas.height >= 200);
  } finally {
    mocks.restore();
  }
});

test('a Blob below the limit becomes a File without changing its bytes', async () => {
  const original = new Blob([new Uint8Array(64)], { type: 'image/webp' });
  const mocks = installImageMocks();
  try {
    const prepared = await prepareDiagnosisImage(original, {
      filename: 'farmer-photo.webp',
    });
    assert.ok(prepared instanceof File);
    assert.equal(prepared.name, 'farmer-photo.webp');
    assert.equal(prepared.type, 'image/webp');
    assert.deepEqual(
      new Uint8Array(await prepared.arrayBuffer()),
      new Uint8Array(await original.arrayBuffer()),
    );
  } finally {
    mocks.restore();
  }
});

test('an older queued Blob uses its filename format when stored type metadata conflicts', async () => {
  const queuedImage = new Blob([new Uint8Array(128)], { type: '' });
  const mocks = installImageMocks();
  try {
    const prepared = await prepareDiagnosisImage(queuedImage, {
      filename: 'maize-leaf.png',
      mimeType: 'image/jpeg',
    });
    assert.equal(prepared.name, 'maize-leaf.png');
    assert.equal(prepared.type, 'image/png');
    assert.equal(prepared.size, queuedImage.size);
    assert.deepEqual(
      new Uint8Array(await prepared.arrayBuffer()),
      new Uint8Array(await queuedImage.arrayBuffer()),
    );
  } finally {
    mocks.restore();
  }
});

test('undecodable oversized images fail with a clear preparation error', async () => {
  const mocks = installImageMocks({
    decode: async () => {
      throw new Error('decode failure');
    },
  });
  try {
    await assert.rejects(
      prepareDiagnosisImage(makeFile(512_001)),
      (error) => error instanceof ImagePreparationError && /could not be decoded/i.test(error.message),
    );
  } finally {
    mocks.restore();
  }
});

test('missing canvas context and encoder failures fail safely', async (t) => {
  await t.test('missing canvas context', async () => {
    const mocks = installImageMocks({ contextAvailable: false });
    try {
      await assert.rejects(
        prepareDiagnosisImage(makeFile(512_001)),
        (error) => error instanceof ImagePreparationError && /canvas/i.test(error.message),
      );
    } finally {
      mocks.restore();
    }
  });

  await t.test('encoder returns no image', async () => {
    const mocks = installImageMocks();
    globalThis.document.createElement = () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        fillRect() {},
        drawImage() {},
      }),
      toBlob(callback) { callback(null); },
    });
    try {
      await assert.rejects(
        prepareDiagnosisImage(makeFile(512_001)),
        (error) => error instanceof ImagePreparationError && /encode/i.test(error.message),
      );
    } finally {
      mocks.restore();
    }
  });

  await t.test('encoder returns a non-JPEG image despite a JPEG request', async () => {
    const mocks = installImageMocks({
      encode: () => new Blob([new Uint8Array(64)], { type: 'image/png' }),
    });
    try {
      await assert.rejects(
        prepareDiagnosisImage(makeFile(512_001)),
        (error) => error instanceof ImagePreparationError && /instead of JPEG/i.test(error.message),
      );
    } finally {
      mocks.restore();
    }
  });
});

test('image that cannot fit without going below 200 × 200 is rejected', async () => {
  const mocks = installImageMocks({
    width: 200,
    height: 200,
    encode: () => new Blob([new Uint8Array(512_001)], { type: 'image/jpeg' }),
  });
  try {
    await assert.rejects(
      prepareDiagnosisImage(makeFile(512_001)),
      (error) => error instanceof ImagePreparationError && /minimum 200/i.test(error.message),
    );
  } finally {
    mocks.restore();
  }
});

test('small source images are not upscaled during preparation', async () => {
  const mocks = installImageMocks({ width: 199, height: 400 });
  try {
    await assert.rejects(
      prepareDiagnosisImage(makeFile(512_001)),
      (error) => error instanceof ImagePreparationError && /at least 200/i.test(error.message),
    );
  } finally {
    mocks.restore();
  }
});
