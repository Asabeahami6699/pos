import { create } from 'zustand';
import { shopApi } from '../lib/shopApi';
import { prepareSearchImage } from '../lib/imageSearchUtils';
import type { ShopProduct } from './ecommerceCatalogStore';

export type VisualSearchProduct = ShopProduct & { similarity?: number };

interface ImageSearchState {
  previewUrl: string | null;
  results: VisualSearchProduct[];
  matchType: 'barcode' | 'visual' | null;
  detectedBarcode: string | null;
  indexedCount?: number;
  loading: boolean;
  error: string | null;
  runImageSearch: (file: File) => Promise<void>;
  clear: () => void;
}

export const useImageSearchStore = create<ImageSearchState>((set) => ({
  previewUrl: null,
  results: [],
  matchType: null,
  detectedBarcode: null,
  indexedCount: undefined,
  loading: false,
  error: null,

  runImageSearch: async (file: File) => {
    set({
      loading: true,
      error: null,
      results: [],
      matchType: null,
      detectedBarcode: null,
      indexedCount: undefined,
    });

    try {
      const prepared = await prepareSearchImage(file);
      set({
        previewUrl: prepared.previewUrl,
        detectedBarcode: prepared.barcode,
      });

      const res = await shopApi.searchByImage({
        image: prepared.dataUrl,
        ...(prepared.barcode ? { barcode: prepared.barcode } : {}),
        limit: 24,
      });

      set({
        results: res.data.products ?? [],
        matchType: res.data.match_type,
        detectedBarcode: res.data.detected_barcode ?? prepared.barcode,
        indexedCount: res.data.indexed_count,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Image search failed. Please try again.',
      });
    }
  },

  clear: () =>
    set({
      previewUrl: null,
      results: [],
      matchType: null,
      detectedBarcode: null,
      indexedCount: undefined,
      loading: false,
      error: null,
    }),
}));
