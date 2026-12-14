// Shrink a photo in the browser before uploading it (receipts don't need 12 megapixels,
// and the server accepts up to ~6 MB). Web only; the phone picker already compresses.

import { t } from '../i18n';

/** Returns base64 JPEG (no data: prefix) at most `maxSide` pixels on its longest side. */
export async function shrinkForUpload(uri: string, maxSide = 2000, quality = 0.8): Promise<string> {
  const img = new Image();
  img.decoding = 'async';
  img.src = uri;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('food.couldNotReadPhoto'));
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1];
}
