// Get the written recipe for a YouTube video or Instagram post, trying in order:
//   1. the description / caption itself (free, no AI)
//   2. a recipe page the creator links to (their blog's structured recipe data)
//   3. Claude reading the description / caption (only copies what's written)
// The video link is always kept so the app can send you to watch it.

import { Platform } from 'react-native';
import type { InventoryItem, Profile, Recipe, RecipeIngredient } from '../domain/types';
import { recipeFromHtml } from '../domain/recipeImport';
import { parseIngredientLine } from '../domain/ingredientLine';
import { normalizeName } from '../domain/normalize';
import {
  cleanVideoTitle,
  inspiredByVideo,
  instagramPostUrl,
  parseCaption,
  recipeFromCaption,
  socialRecipeId,
  titleFromCaption,
  withVideo,
  youtubeWatchUrl,
  type SocialLink,
  type VideoMeta,
} from '../domain/social';
import { t } from '../i18n';
import { aiConfigured, fetchRecipeHtml, getInstagramPost, getYoutubeVideo, readRecipeText, recipeFromIdea, type ReadRecipe } from './client';

/** Instagram didn't show us the caption: ask the person to paste it. */
export class NeedCaptionError extends Error {
  constructor(public author?: string) {
    super(t('library.socialImport.needCaption'));
  }
}

/** The video or post has no written recipe we could find. Carries the video so AI can write one for its dish. */
export class NoRecipeError extends Error {
  constructor(public video: VideoMeta) {
    super(t(video.platform === 'youtube' ? 'library.socialImport.noRecipeVideo' : 'library.socialImport.noRecipePost'));
  }
}

/**
 * No written recipe: AI writes one for the dish the person names (the video's title,
 * or what they changed it to). Marked as AI-written, never as the creator's recipe.
 */
export async function writeForVideo(
  video: VideoMeta,
  dish: string,
  ctx: { inventory: InventoryItem[]; profile: Profile },
): Promise<Recipe> {
  const where = video.platform === 'youtube' ? 'YouTube video' : 'Instagram post';
  const r = await recipeFromIdea({
    dish: dish.trim().slice(0, 200),
    notes: `From the ${where} "${video.title}"${video.creator ? ` by ${video.creator}` : ''}.`.slice(0, 500),
    inventory: ctx.inventory,
    profile: ctx.profile,
  });
  return inspiredByVideo(r, video);
}

/** A web page's HTML: straight from the phone, or through the server on the web (browsers block reading other sites). */
export async function fetchPageHtml(url: string): Promise<string> {
  if (Platform.OS === 'web') {
    if (!aiConfigured()) throw new Error(t('library.socialImport.webNeedsServer'));
    return (await fetchRecipeHtml(url)).html;
  }
  const res = await fetch(url, { headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(t('library.socialImport.siteAnswered', { status: res.status }));
  return res.text();
}

/** Look up the video/post, then find its recipe. */
export async function importSocial(link: SocialLink, opts: { caption?: string } = {}): Promise<Recipe> {
  if (link.platform === 'youtube') {
    const v = await getYoutubeVideo(link.videoId);
    const meta: VideoMeta = {
      platform: 'youtube',
      id: link.videoId,
      url: youtubeWatchUrl(link.videoId),
      title: cleanVideoTitle(v.title),
      creator: v.channelTitle || undefined,
      thumbnail: v.thumbnail,
    };
    return recipeFromText(opts.caption?.trim() || v.description, meta);
  }

  let caption = opts.caption?.trim() ?? '';
  let author: string | undefined;
  if (!caption) {
    const post = await getInstagramPost(link.code, link.kind);
    caption = post.caption;
    author = post.author;
    if (!caption) throw new NeedCaptionError(author);
  }
  const meta: VideoMeta = {
    platform: 'instagram',
    id: link.code,
    url: instagramPostUrl(link.code, link.kind),
    title: titleFromCaption(caption, author ? `Recipe from @${author}` : 'Instagram recipe'),
    creator: author ? `@${author}` : undefined,
  };
  return recipeFromText(caption, meta);
}

async function recipeFromText(text: string, meta: VideoMeta): Promise<Recipe> {
  // 1. Written right there.
  const direct = recipeFromCaption(text, meta);
  if (direct) return direct;

  // 2. "Full recipe: https://their-blog.com/…"
  for (const url of parseCaption(text).links.slice(0, 2)) {
    try {
      const r = recipeFromHtml(await fetchPageHtml(url), url);
      if (r) return withVideo(r, meta, 'site');
    } catch {
      // Try the next link, then AI.
    }
  }

  // 3. Let Claude read it (it only copies what's written).
  if (aiConfigured() && text.trim().length >= 40) {
    const read = await readRecipeText({ text, title: meta.title, creator: meta.creator, platform: meta.platform });
    const r = fromRead(read, meta);
    if (r) return r;
  }

  throw new NoRecipeError(meta);
}

function fromRead(read: ReadRecipe, meta: VideoMeta): Recipe | null {
  if (!read.found) return null;
  const ingredients: RecipeIngredient[] = [];
  for (const i of read.ingredients) {
    const name = normalizeName(i.name) || i.name.toLowerCase().trim();
    if (!name || ingredients.some((x) => x.name === name)) continue;
    const use = parseIngredientLine(`${i.amount} ${i.name}`)?.use ?? 'all';
    ingredients.push({ name, use, ...(i.optional ? { optional: true } : {}), ...(i.amount ? { amount: i.amount } : {}) });
  }
  if (ingredients.length < 2) return null;
  const base: Recipe = {
    id: socialRecipeId(meta),
    title: read.title.trim() || meta.title,
    minutes: read.minutes > 0 ? Math.round(read.minutes) : 30,
    kind: 'recipe',
    tags: ['imported'],
    ingredients,
    steps: read.steps.slice(0, 30),
    servings: read.servings > 0 ? Math.min(24, Math.round(read.servings)) : undefined,
    source: 'user',
  };
  return withVideo(base, meta, 'ai');
}
