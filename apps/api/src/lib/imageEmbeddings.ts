import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabaseAdmin } from './supabase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JINA_EMBEDDINGS_URL = 'https://api.jina.ai/v1/embeddings';
export const IMAGE_EMBEDDING_MODEL = 'jina-clip-v2';
export const IMAGE_EMBEDDING_DIMENSIONS = 512;

function db(supabase: ReturnType<typeof getSupabaseAdmin>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any;
}

function getJinaApiKey(): string | null {
  let key = process.env.JINA_API_KEY?.trim();
  if (!key) {
    // Pick up newly added keys in apps/api/.env without requiring a manual dev restart
    dotenv.config({ path: path.resolve(__dirname, '../../.env') });
    key = process.env.JINA_API_KEY?.trim();
  }
  return key ? key : null;
}

export function isImageSearchConfigured(): boolean {
  return Boolean(getJinaApiKey());
}

/** Normalize either an https URL or a data-URL / raw base64 string for Jina CLIP v2 */
function normalizeImageInput(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const dataUriMatch = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/s.exec(trimmed);
  if (dataUriMatch) return dataUriMatch[1].replace(/\s+/g, '');
  return trimmed.replace(/\s+/g, '');
}

export function formatVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

interface JinaEmbeddingResponse {
  data?: Array<{ index: number; embedding: number[] }>;
  detail?: unknown;
  error?: unknown;
}

/** Generate normalized 512-dim CLIP embeddings for one or more images (URLs or base64). */
export async function embedImages(images: string[]): Promise<number[][]> {
  const apiKey = getJinaApiKey();
  if (!apiKey) {
    throw new Error('JINA_API_KEY is not configured');
  }
  if (images.length === 0) return [];

  const input = images.map((img) => ({ image: normalizeImageInput(img) }));

  const response = await fetch(JINA_EMBEDDINGS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: IMAGE_EMBEDDING_MODEL,
      dimensions: IMAGE_EMBEDDING_DIMENSIONS,
      normalized: true,
      input,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const payload = (await response.json().catch(() => ({}))) as JinaEmbeddingResponse;

  if (!response.ok || !Array.isArray(payload.data)) {
    const detail =
      typeof payload.detail === 'string'
        ? payload.detail
        : typeof payload.error === 'string'
          ? payload.error
          : `Jina embeddings failed (${response.status})`;
    throw new Error(detail);
  }

  const ordered = [...payload.data].sort((a, b) => a.index - b.index);
  return ordered.map((item) => item.embedding);
}

export async function embedSingleImage(image: string): Promise<number[]> {
  const [embedding] = await embedImages([image]);
  if (!embedding || embedding.length !== IMAGE_EMBEDDING_DIMENSIONS) {
    throw new Error('Invalid embedding returned by Jina API');
  }
  return embedding;
}

/**
 * Non-throwing helper to embed and store up to 3 images for a product.
 * Safe to invoke asynchronously after uploading media or updating cover image.
 */
export async function indexProductImages(
  productId: string,
  companyId: string,
  imageUrls: string[],
): Promise<{ indexed: number; skipped: boolean }> {
  if (!isImageSearchConfigured()) {
    return { indexed: 0, skipped: true };
  }

  const uniqueUrls = [...new Set(imageUrls.map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)))].slice(
    0,
    3,
  );
  if (uniqueUrls.length === 0) {
    return { indexed: 0, skipped: false };
  }

  try {
    const vectors = await embedImages(uniqueUrls);
    const supabase = getSupabaseAdmin();
    const now = new Date().toISOString();

    const rows = uniqueUrls
      .map((url, idx) => {
        const vec = vectors[idx];
        if (!vec || vec.length !== IMAGE_EMBEDDING_DIMENSIONS) return null;
        return {
          product_id: productId,
          company_id: companyId,
          image_url: url,
          embedding: formatVectorLiteral(vec),
          model: IMAGE_EMBEDDING_MODEL,
          updated_at: now,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    if (rows.length === 0) return { indexed: 0, skipped: false };

    const { error } = await db(supabase)
      .from('product_image_embeddings')
      .upsert(rows, { onConflict: 'product_id,image_url' });

    if (error) {
      console.warn('[imageEmbeddings] upsert failed:', error.message ?? error);
      return { indexed: 0, skipped: false };
    }

    return { indexed: rows.length, skipped: false };
  } catch (err) {
    console.warn(
      '[imageEmbeddings] failed to index product images:',
      err instanceof Error ? err.message : err,
    );
    return { indexed: 0, skipped: false };
  }
}

export interface BackfillResult {
  configured: boolean;
  indexed: number;
  failed: number;
  alreadyIndexed: number;
  remaining: number;
}

/** Backfill missing embeddings for online-listed products (batched for speed). */
export async function backfillProductImageEmbeddings(options: {
  companyId?: string;
  limit?: number;
}): Promise<BackfillResult> {
  if (!isImageSearchConfigured()) {
    return { configured: false, indexed: 0, failed: 0, alreadyIndexed: 0, remaining: 0 };
  }

  const supabase = getSupabaseAdmin();
  const limit = Math.max(1, Math.min(options.limit ?? 40, 100));

  let prodQuery = db(supabase)
    .from('products')
    .select('id, company_id, image_url')
    .eq('is_online_listing', true)
    .not('image_url', 'is', null);

  if (options.companyId) {
    prodQuery = prodQuery.eq('company_id', options.companyId);
  }

  const { data: products, error: prodError } = await prodQuery;
  if (prodError) throw prodError;

  const productList = (products ?? []) as Array<{
    id: string;
    company_id: string;
    image_url: string;
  }>;

  if (productList.length === 0) {
    return { configured: true, indexed: 0, failed: 0, alreadyIndexed: 0, remaining: 0 };
  }

  // Check existing embeddings so we only compute missing ones
  let existingQuery = db(supabase)
    .from('product_image_embeddings')
    .select('product_id, image_url');

  if (options.companyId) {
    existingQuery = existingQuery.eq('company_id', options.companyId);
  }

  const { data: existingRows, error: existingError } = await existingQuery;
  if (existingError) throw existingError;

  const existingSet = new Set(
    ((existingRows ?? []) as Array<{ product_id: string; image_url: string }>).map(
      (r) => `${r.product_id}::${r.image_url}`,
    ),
  );

  const pending = productList.filter(
    (p) =>
      typeof p.image_url === 'string' &&
      /^https?:\/\//i.test(p.image_url.trim()) &&
      !existingSet.has(`${p.id}::${p.image_url.trim()}`),
  );

  const alreadyIndexed = productList.length - pending.length;
  const batchSlice = pending.slice(0, limit);
  const remaining = Math.max(0, pending.length - batchSlice.length);

  let indexed = 0;
  let failed = 0;
  const CHUNK_SIZE = 8;

  for (let i = 0; i < batchSlice.length; i += CHUNK_SIZE) {
    const chunk = batchSlice.slice(i, i + CHUNK_SIZE);
    const urls = chunk.map((p) => p.image_url.trim());

    try {
      const vectors = await embedImages(urls);
      const now = new Date().toISOString();
      const rows = chunk
        .map((p, idx) => {
          const vec = vectors[idx];
          if (!vec || vec.length !== IMAGE_EMBEDDING_DIMENSIONS) return null;
          return {
            product_id: p.id,
            company_id: p.company_id,
            image_url: p.image_url.trim(),
            embedding: formatVectorLiteral(vec),
            model: IMAGE_EMBEDDING_MODEL,
            updated_at: now,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      if (rows.length > 0) {
        const { error: upsertError } = await db(supabase)
          .from('product_image_embeddings')
          .upsert(rows, { onConflict: 'product_id,image_url' });
        if (upsertError) throw upsertError;
        indexed += rows.length;
      }
    } catch {
      // Fall back to one-by-one inside this chunk so one broken URL doesn't spoil the rest
      for (const item of chunk) {
        const res = await indexProductImages(item.id, item.company_id, [item.image_url]);
        if (res.indexed > 0) indexed += 1;
        else failed += 1;
      }
    }
  }

  return { configured: true, indexed, failed, alreadyIndexed, remaining };
}
