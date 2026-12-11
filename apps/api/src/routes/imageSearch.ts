import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { fetchSellableStockMap, stockForProduct } from '../lib/inventoryModel.js';
import {
  embedSingleImage,
  formatVectorLiteral,
  isImageSearchConfigured,
} from '../lib/imageEmbeddings.js';
import { rateLimit } from '../middleware/rateLimit.js';

function db(supabase: ReturnType<typeof getSupabaseAdmin>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any;
}

const imageSearchSchema = z.object({
  image: z.string().min(32).max(2_800_000).optional(),
  barcode: z.string().trim().min(2).max(120).optional(),
  limit: z.number().int().min(1).max(36).optional(),
});

interface MatchedProductRow {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  wholesale_price: number | null;
  category: string | null;
  company_id: string | null;
  image_url?: string | null;
  description?: string | null;
  is_online_listing?: boolean;
}

async function hydrateMatchedProducts(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  orderedMatches: Array<{ productId: string; similarity?: number }>,
) {
  if (orderedMatches.length === 0) return [];

  const productIds = orderedMatches.map((m) => m.productId);
  const similarityById = new Map(orderedMatches.map((m) => [m.productId, m.similarity]));

  let { data: rows, error } = await db(supabase)
    .from('products')
    .select('id, name, sku, price, wholesale_price, category, company_id, image_url, description, is_online_listing')
    .in('id', productIds)
    .eq('is_online_listing', true);

  if (error && error.code === '42703') {
    const fallback = await db(supabase)
      .from('products')
      .select('id, name, sku, price, wholesale_price, category, company_id, image_url')
      .in('id', productIds);
    rows = fallback.data;
    error = fallback.error;
  }

  if (error) throw error;

  const productList = (rows ?? []) as MatchedProductRow[];
  if (productList.length === 0) return [];

  const companyIds = [...new Set(productList.map((p) => p.company_id).filter((id): id is string => Boolean(id)))];

  const [companiesRes, stockMap, ratingsRes, mediaRes] = await Promise.all([
    companyIds.length > 0
      ? supabase
          .from('companies')
          .select('id, name, status')
          .in('id', companyIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; status: string | null }>, error: null }),
    fetchSellableStockMap(supabase, companyIds),
    db(supabase)
      .from('product_ratings')
      .select('product_id, rating')
      .in('product_id', productIds),
    db(supabase)
      .from('product_media')
      .select('id, product_id, url, media_type, sort_order')
      .in('product_id', productIds)
      .order('sort_order'),
  ]);

  const activeCompanyMap = new Map<string, string>();
  for (const c of companiesRes.data ?? []) {
    if (!c.status || c.status.toLowerCase() === 'active') {
      activeCompanyMap.set(c.id, c.name);
    }
  }

  const ratingTotals = new Map<string, { sum: number; count: number }>();
  for (const row of (ratingsRes.data ?? []) as Array<{ product_id: string; rating: number }>) {
    const prev = ratingTotals.get(row.product_id) ?? { sum: 0, count: 0 };
    ratingTotals.set(row.product_id, { sum: prev.sum + row.rating, count: prev.count + 1 });
  }

  const mediaMap = new Map<string, Array<{ id: string; url: string; media_type: 'image' | 'video'; sort_order: number }>>();
  for (const row of (mediaRes.data ?? []) as Array<{
    id: string;
    product_id: string;
    url: string;
    media_type: 'image' | 'video';
    sort_order: number;
  }>) {
    const list = mediaMap.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      url: row.url,
      media_type: row.media_type,
      sort_order: row.sort_order,
    });
    mediaMap.set(row.product_id, list);
  }

  const byId = new Map(productList.map((p) => [p.id, p]));

  return productIds
    .map((id) => {
      const p = byId.get(id);
      if (!p || !p.company_id || !activeCompanyMap.has(p.company_id)) return null;
      const stock = stockForProduct(stockMap, p.company_id, p.id);
      const r = ratingTotals.get(p.id);
      const media = mediaMap.get(p.id) ?? [];
      const firstImage = media.find((m) => m.media_type === 'image')?.url ?? p.image_url ?? null;
      const similarity = similarityById.get(p.id);
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        price: p.price,
        wholesale_price: p.wholesale_price,
        category: p.category,
        company_id: p.company_id,
        company_name: activeCompanyMap.get(p.company_id) ?? 'Store',
        description: p.description ?? null,
        is_online_listing: p.is_online_listing ?? true,
        stock,
        in_stock: stock > 0,
        average_rating: r && r.count > 0 ? r.sum / r.count : 0,
        rating_count: r?.count ?? 0,
        image_url: firstImage,
        media,
        ...(typeof similarity === 'number' ? { similarity } : {}),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

async function lookupByBarcode(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  code: string,
): Promise<string[]> {
  const safe = code.replace(/[,()]/g, '').trim();
  if (!safe) return [];

  let { data, error } = await db(supabase)
    .from('products')
    .select('id')
    .eq('is_online_listing', true)
    .or(`barcode.eq.${safe},sku.ilike.${safe}`)
    .limit(12);

  if (error && error.code === '42703') {
    const fallback = await db(supabase)
      .from('products')
      .select('id')
      .ilike('sku', safe)
      .limit(12);
    data = fallback.data;
    error = fallback.error;
  }

  if (error) return [];
  return ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
}

const imageSearchLimiter = rateLimit({
  windowMs: 60_000,
  max: 25,
  prefix: 'image-search',
  message: 'Too many image searches, please wait a minute',
});

export const imageSearchRouter = Router();

const MIN_VISUAL_SIMILARITY = 0.75;

/** Public: visual product search (free barcode pre-check + Jina CLIP v2 + pgvector) */
imageSearchRouter.post('/search/image', imageSearchLimiter, async (req, res) => {
  const parsed = imageSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid product image to search.',
    });
  }

  const { image, barcode, limit = 24 } = parsed.data;
  if (!image && !barcode) {
    return res.status(400).json({
      success: false,
      error: 'Image or barcode is required.',
    });
  }

  try {
    const supabase = getSupabaseAdmin();

    // 1. Free instant barcode / SKU match first (0 AI latency & $0 cost)
    if (barcode) {
      const barcodeIds = await lookupByBarcode(supabase, barcode);
      if (barcodeIds.length > 0) {
        const products = await hydrateMatchedProducts(
          supabase,
          barcodeIds.map((productId) => ({ productId, similarity: 1 })),
        );
        if (products.length > 0) {
          return res.json({
            success: true,
            data: {
              match_type: 'barcode' as const,
              detected_barcode: barcode,
              products,
            },
          });
        }
      }
    }

    if (!image) {
      return res.json({
        success: true,
        data: {
          match_type: 'barcode' as const,
          detected_barcode: barcode ?? null,
          products: [],
        },
      });
    }

    // 2. Visual similarity search via Jina CLIP v2 + Supabase pgvector
    if (!isImageSearchConfigured()) {
      return res.status(503).json({
        success: false,
        error:
          'Visual image search is not configured yet. Add JINA_API_KEY on the API server to enable photo search.',
      });
    }

    const queryEmbedding = await embedSingleImage(image);

    const { data: matches, error: rpcError } = await db(supabase).rpc('match_products_by_image', {
      query_embedding: formatVectorLiteral(queryEmbedding),
      match_count: limit,
      match_threshold: MIN_VISUAL_SIMILARITY,
    });

    if (rpcError) {
      if (rpcError.code === '42883' || String(rpcError.message ?? '').includes('match_products_by_image')) {
        return res.status(503).json({
          success: false,
          error:
            'Visual search database index is not set up yet. Run the product_image_embeddings migration in Supabase.',
        });
      }
      throw rpcError;
    }

    const rawMatches = ((matches ?? []) as Array<{
      product_id: string;
      company_id: string;
      image_url: string;
      similarity: number;
    }>).filter((m) => m.similarity >= MIN_VISUAL_SIMILARITY);

    const products = await hydrateMatchedProducts(
      supabase,
      rawMatches.map((m) => ({ productId: m.product_id, similarity: m.similarity })),
    );

    let indexedCount: number | undefined;
    if (products.length === 0) {
      const { count } = await db(supabase)
        .from('product_image_embeddings')
        .select('id', { count: 'exact', head: true });
      indexedCount = typeof count === 'number' ? count : undefined;
    }

    return res.json({
      success: true,
      data: {
        match_type: 'visual' as const,
        detected_barcode: barcode ?? null,
        products,
        indexed_count: indexedCount,
      },
    });
  } catch (error) {
    console.error('[imageSearch] error:', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Image search failed',
    });
  }
});
