import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Barcode,
  Camera,
  ImagePlus,
  Search,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { useImageSearchStore } from '../../stores/imageSearchStore';
import { ShopProductCard } from '../../components/shop/ShopProductCard';
import { CameraCaptureModal } from '../../components/shop/CameraCaptureModal';
import { Button } from '../../components/Button';
import { shopRoutes } from '../../lib/roleRedirect';

export const ImageSearchPage: React.FC = () => {
  const navigate = useNavigate();
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);

  const previewUrl = useImageSearchStore((s) => s.previewUrl);
  const results = useImageSearchStore((s) => s.results);
  const matchType = useImageSearchStore((s) => s.matchType);
  const visibleResults =
    matchType === 'barcode'
      ? results
      : results.filter((p) => typeof p.similarity !== 'number' || p.similarity >= 0.75);
  const detectedBarcode = useImageSearchStore((s) => s.detectedBarcode);
  const indexedCount = useImageSearchStore((s) => s.indexedCount);
  const loading = useImageSearchStore((s) => s.loading);
  const error = useImageSearchStore((s) => s.error);
  const runImageSearch = useImageSearchStore((s) => s.runImageSearch);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runImageSearch(file);
  };

  return (
    <div className="max-w-5xl mx-auto w-full space-y-5 pb-6">
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <CameraCaptureModal
        isOpen={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(file) => void runImageSearch(file)}
        onOpenGallery={() => galleryInputRef.current?.click()}
      />

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <Link
          to={shopRoutes.home}
          className="text-xs font-medium text-primary hover:underline"
        >
          Browse all products
        </Link>
      </div>

      {/* Captured photo + actions card */}
      {previewUrl && (
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-border bg-secondary shrink-0 mx-auto sm:mx-0">
              <img
                src={previewUrl}
                alt="Searched product"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <h1 className="text-lg font-bold text-foreground">Visual Search</h1>
                {matchType === 'barcode' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                    <Barcode className="w-3.5 h-3.5" />
                    Exact barcode match
                    {detectedBarcode ? ` · ${detectedBarcode}` : ''}
                  </span>
                )}
                {matchType === 'visual' && !loading && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary">
                    <Sparkles className="w-3.5 h-3.5" />
                    {visibleResults.length} visual {visibleResults.length === 1 ? 'match' : 'matches'}
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-muted-foreground">
                {loading
                  ? 'Scanning your photo and matching visually similar items across stores…'
                  : 'For best results, center the product in good lighting or photograph its barcode.'}
              </p>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCameraModalOpen(true)}
                  disabled={loading}
                  className="gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  Take another photo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={loading}
                  className="gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" />
                  Choose from gallery
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="rounded-xl border border-border bg-card overflow-hidden animate-pulse"
            >
              <div className="aspect-square bg-secondary" />
              <div className="p-3 space-y-2">
                <div className="h-3.5 bg-secondary rounded w-4/5" />
                <div className="h-3 bg-secondary rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">Could not complete photo search</p>
            <p className="text-xs sm:text-sm text-muted-foreground">{error}</p>
          </div>
        </div>
      )}

      {/* Results grid */}
      {!loading && !error && visibleResults.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {visibleResults.map((product) => {
            const pct =
              typeof product.similarity === 'number'
                ? Math.min(99, Math.max(1, Math.round(product.similarity * 100)))
                : null;
            return (
              <div key={product.id} className="relative">
                {pct !== null && (
                  <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-full bg-black/70 text-white text-[10px] font-semibold px-2 py-0.5 backdrop-blur-sm">
                    {matchType === 'barcode' ? 'Exact match' : `${pct}% match`}
                  </span>
                )}
                <ShopProductCard
                  product={product}
                  companyId={product.company_id ?? ''}
                  companyName={product.company_name ?? 'Store'}
                  showStoreName
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Empty state after a completed search */}
      {!loading && !error && previewUrl && visibleResults.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center space-y-3">
          <Search className="w-8 h-8 mx-auto text-muted-foreground/60" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">No close visual matches found</p>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {indexedCount === 0
                ? 'Store product photos have not been indexed for visual search yet. Admins can sync them from Online Items.'
                : 'Try snapping closer to the product with brighter lighting, or search by product name.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              onClick={() => setCameraModalOpen(true)}
              className="gap-1.5"
            >
              <Camera className="w-4 h-4" />
              Try another photo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => navigate(shopRoutes.home)}
            >
              Search by text
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
