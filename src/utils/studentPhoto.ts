/**
 * Utilities for capturing and compressing student passport photos (3:4 portrait aspect ratio)
 * into lightweight JPEG data URLs safe for Firestore storage and crisp printing on Result Cards.
 */

const TARGET_WIDTH = 240;
const TARGET_HEIGHT = 300;
const MAX_DATA_URL_LENGTH = 76000;

function drawCenterCroppedToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = TARGET_WIDTH;
  canvas.height = TARGET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize image canvas.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  const targetRatio = TARGET_WIDTH / TARGET_HEIGHT;
  const srcRatio = srcWidth / Math.max(1, srcHeight);

  let cropW = srcWidth;
  let cropH = srcHeight;
  let cropX = 0;
  let cropY = 0;

  if (srcRatio > targetRatio) {
    cropW = Math.round(srcHeight * targetRatio);
    cropX = Math.round((srcWidth - cropW) / 2);
  } else {
    cropH = Math.round(srcWidth / targetRatio);
    // Bias slightly upward so faces stay nicely framed in portrait shots
    cropY = Math.round((srcHeight - cropH) * 0.25);
  }

  ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  for (const quality of [0.82, 0.72, 0.62, 0.5]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
      return dataUrl;
    }
  }

  return canvas.toDataURL('image/jpeg', 0.45);
}

export async function compressStudentPhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected photo.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to decode selected image.'));
    image.src = rawDataUrl;
  });

  return drawCenterCroppedToCanvas(
    img,
    img.naturalWidth || TARGET_WIDTH,
    img.naturalHeight || TARGET_HEIGHT
  );
}

export function captureStudentPhotoFromVideo(video: HTMLVideoElement): string {
  const vw = video.videoWidth || TARGET_WIDTH;
  const vh = video.videoHeight || TARGET_HEIGHT;
  return drawCenterCroppedToCanvas(video, vw, vh);
}
