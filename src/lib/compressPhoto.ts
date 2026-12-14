// Make a photo small enough to upload quickly: at most `maxSide` pixels on its
// longest side, as JPEG. Phones use expo-image-manipulator; the web uses a canvas
// (src/lib/shrinkImage.ts), which reads the browser's blob: URLs reliably.

import { Platform } from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { shrinkForUpload } from './shrinkImage';
import { t } from '../i18n';

/** Returns base64 JPEG without a data: prefix. */
export async function compressPhoto(asset: { uri: string; width: number; height: number }, maxSide = 1600, quality = 0.7): Promise<string> {
  if (Platform.OS === 'web') return shrinkForUpload(asset.uri, maxSide, quality);
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > maxSide) {
    ctx.resize(asset.width >= asset.height ? { width: maxSide, height: null } : { width: null, height: maxSide });
  }
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error(t('food.couldNotReadPhoto'));
  return out.base64;
}
