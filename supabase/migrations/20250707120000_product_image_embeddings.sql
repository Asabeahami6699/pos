-- Visual product search: pgvector embeddings (Jina CLIP v2, 512-dim)

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.product_image_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  embedding vector(512) NOT NULL,
  model TEXT NOT NULL DEFAULT 'jina-clip-v2',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, image_url)
);

CREATE INDEX IF NOT EXISTS idx_product_image_embeddings_product_id
  ON public.product_image_embeddings (product_id);

CREATE INDEX IF NOT EXISTS idx_product_image_embeddings_company_id
  ON public.product_image_embeddings (company_id);

CREATE INDEX IF NOT EXISTS idx_product_image_embeddings_hnsw
  ON public.product_image_embeddings
  USING hnsw (embedding vector_cosine_ops);

ALTER TABLE public.product_image_embeddings ENABLE ROW LEVEL SECURITY;

-- Match online-listed marketplace products by visual cosine similarity.
-- Deduplicates per product_id keeping its best-matching gallery image.
CREATE OR REPLACE FUNCTION public.match_products_by_image(
  query_embedding vector(512),
  match_count INT DEFAULT 24,
  match_threshold FLOAT DEFAULT 0.75
)
RETURNS TABLE (
  product_id UUID,
  company_id UUID,
  image_url TEXT,
  similarity FLOAT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH scored AS (
    SELECT
      e.product_id,
      e.company_id,
      e.image_url,
      (1 - (e.embedding <=> query_embedding))::FLOAT AS similarity
    FROM public.product_image_embeddings e
    INNER JOIN public.products p ON p.id = e.product_id
    INNER JOIN public.companies c ON c.id = e.company_id
    WHERE p.is_online_listing = true
      AND (c.status IS NULL OR LOWER(c.status) = 'active')
      AND (1 - (e.embedding <=> query_embedding)) >= match_threshold
  ),
  deduped AS (
    SELECT DISTINCT ON (s.product_id)
      s.product_id,
      s.company_id,
      s.image_url,
      s.similarity
    FROM scored s
    ORDER BY s.product_id, s.similarity DESC
  )
  SELECT d.product_id, d.company_id, d.image_url, d.similarity
  FROM deduped d
  ORDER BY d.similarity DESC
  LIMIT GREATEST(1, LEAST(match_count, 50));
$$;

REVOKE ALL ON FUNCTION public.match_products_by_image(vector(512), INT, FLOAT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_products_by_image(vector(512), INT, FLOAT) TO service_role;
