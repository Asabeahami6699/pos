import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, ScanLine, Zap } from 'lucide-react';
import { Modal } from '../Modal';
import { Input } from '../Input';
import { Select } from '../Select';
import { Button } from '../Button';
import { BarcodeScannerInput } from '../BarcodeScannerInput';
import { usePhysicalBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { supabase } from '../../lib/supabase';
import { toast } from 'sonner';
import type { Branch, Product } from '../../hooks/useDashboardData';

type Mode = 'restock' | 'new';
type Destination = 'warehouse' | 'branch';

interface QuickAddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  inventoryModel: 'warehouse' | 'branch_only';
  branches: Branch[];
  products: Product[];
  defaultBranchId?: string;
  onAddBranchStock: (
    branchId: string,
    productId: string,
    quantity: number,
    notes?: string,
  ) => Promise<boolean>;
  onCreateBranchProduct: (payload: {
    branchId: string;
    name: string;
    sku: string;
    price: number;
    wholesale_price: number | null;
    low_stock_threshold: number;
    quantity: number;
    notes?: string;
  }) => Promise<boolean>;
  onSuccess: (result: { productId: string; name: string; mode: Mode }) => void;
  onOpenFullSetup?: () => void;
  onEditProduct?: (productId: string) => void;
}

function makeSku(): string {
  const random = Math.floor(Math.random() * 10000)
    .toString()
    .padStart(4, '0');
  return `PROD-${random}`;
}

async function upsertWarehouseStock(
  companyId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  const { data: existing, error: fetchError } = await supabase
    .from('warehouse_inventory')
    .select('id, quantity, min_stock_level')
    .eq('company_id', companyId)
    .eq('product_id', productId)
    .maybeSingle();

  if (fetchError) throw fetchError;

  if (existing) {
    const nextQty = (existing.quantity || 0) + quantity;
    const { error } = await supabase
      .from('warehouse_inventory')
      .update({
        quantity: nextQty,
        low_stock: nextQty <= (existing.min_stock_level || 10),
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from('warehouse_inventory').insert({
    company_id: companyId,
    product_id: productId,
    quantity,
    min_stock_level: 10,
    low_stock: quantity <= 10,
    warehouse_location: 'Main Warehouse',
    date_received: new Date().toISOString().split('T')[0],
  });
  if (error) throw error;
}

export const QuickAddProductModal: React.FC<QuickAddProductModalProps> = ({
  isOpen,
  onClose,
  companyId,
  inventoryModel,
  branches,
  products,
  defaultBranchId,
  onAddBranchStock,
  onCreateBranchProduct,
  onSuccess,
  onOpenFullSetup,
  onEditProduct,
}) => {
  const isBranchOnly = inventoryModel === 'branch_only';
  const [mode, setMode] = useState<Mode>('new');
  const [destination, setDestination] = useState<Destination>(
    isBranchOnly ? 'branch' : 'warehouse',
  );
  const [branchId, setBranchId] = useState('');
  const [productId, setProductId] = useState('');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [saving, setSaving] = useState(false);
  const [scanHint, setScanHint] = useState<string | null>(null);

  const reset = useCallback(() => {
    setMode('new');
    setDestination(isBranchOnly ? 'branch' : 'warehouse');
    setBranchId(
      defaultBranchId && defaultBranchId !== 'all'
        ? defaultBranchId
        : branches[0]?.id ?? '',
    );
    setProductId('');
    setName('');
    setSku('');
    setPrice('');
    setQuantity('1');
    setScanHint(null);
  }, [branches, defaultBranchId, isBranchOnly]);

  useEffect(() => {
    if (isOpen) reset();
  }, [isOpen, reset]);

  const productOptions = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: `${p.name}${p.sku ? ` (${p.sku})` : ''}`,
      })),
    [products],
  );

  const branchOptions = useMemo(
    () => branches.map((b) => ({ value: b.id, label: b.name })),
    [branches],
  );

  const applyExisting = useCallback((product: Product) => {
    setMode('restock');
    setProductId(product.id);
    setName(product.name || '');
    setSku(product.sku || '');
    setPrice(product.price != null ? String(product.price) : '');
    setScanHint(`Restocking ${product.name}`);
    toast.success('Product found', { description: product.name });
  }, []);

  const handleScan = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      const normalized = trimmed.toLowerCase();

      const local = products.find(
        (p) =>
          p.sku?.toLowerCase() === normalized ||
          (p as Product & { barcode?: string | null }).barcode?.toLowerCase() ===
            normalized,
      );
      if (local) {
        applyExisting(local);
        return;
      }

      const { data: bySku } = await supabase
        .from('products')
        .select('*')
        .eq('company_id', companyId)
        .ilike('sku', trimmed)
        .limit(1);

      if (bySku?.[0]) {
        applyExisting(bySku[0] as Product);
        return;
      }

      const { data: byBarcode } = await supabase
        .from('products')
        .select('*')
        .eq('company_id', companyId)
        .ilike('barcode', trimmed)
        .limit(1);

      if (byBarcode?.[0]) {
        applyExisting(byBarcode[0] as Product);
        return;
      }

      setMode('new');
      setProductId('');
      setSku(trimmed);
      setName('');
      setPrice('');
      setScanHint(`New product — SKU set to ${trimmed}`);
      toast.info('Not in catalog', { description: 'Enter name, price, and qty.' });
    },
    [applyExisting, companyId, products],
  );

  usePhysicalBarcodeScanner(
    (code) => {
      if (isOpen) void handleScan(code);
    },
    { enabled: isOpen, minLength: 3 },
  );

  const handleProductSelect = (id: string) => {
    const product = products.find((p) => p.id === id);
    if (!product) {
      setProductId('');
      return;
    }
    applyExisting(product);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseInt(quantity, 10);
    if (!qty || qty <= 0) {
      toast.error('Enter a valid quantity');
      return;
    }

    const needsBranch = isBranchOnly || destination === 'branch';
    if (needsBranch && !branchId) {
      toast.error('Select a branch');
      return;
    }

    if (mode === 'restock' && !productId) {
      toast.error('Select a product to restock');
      return;
    }
    if (mode === 'new' && (!name.trim() || !price.trim())) {
      toast.error('Name and retail price are required');
      return;
    }

    const finalSku = sku.trim() || makeSku();
    const retail = mode === 'new' ? parseFloat(price) : Number(price) || 0;
    if (mode === 'new' && (Number.isNaN(retail) || retail < 0)) {
      toast.error('Enter a valid price');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'restock') {
        if (needsBranch) {
          const ok = await onAddBranchStock(branchId, productId, qty);
          if (!ok) return;
        } else {
          await upsertWarehouseStock(companyId, productId, qty);
          toast.success('Stock added to warehouse', {
            description: `${qty} units · ${name || 'Product'}`,
          });
        }

        onSuccess({ productId, name: name || 'Product', mode: 'restock' });
        onClose();
        return;
      }

      if (needsBranch) {
        const ok = await onCreateBranchProduct({
          branchId,
          name: name.trim(),
          sku: finalSku,
          price: retail,
          wholesale_price: null,
          low_stock_threshold: 5,
          quantity: qty,
        });
        if (!ok) return;

        const { data: createdRow } = await supabase
          .from('products')
          .select('id')
          .eq('company_id', companyId)
          .eq('sku', finalSku)
          .maybeSingle();

        onSuccess({
          productId: createdRow?.id || '',
          name: name.trim(),
          mode: 'new',
        });
        onClose();
        return;
      }

      const { data: created, error: createError } = await supabase
        .from('products')
        .insert({
          company_id: companyId,
          name: name.trim(),
          sku: finalSku,
          barcode: finalSku,
          price: retail,
          wholesale_price: null,
          low_stock_threshold: 5,
        })
        .select('id, name')
        .single();

      if (createError || !created) throw createError ?? new Error('Failed to create product');

      await upsertWarehouseStock(companyId, created.id, qty);
      toast.success('Product added', {
        description: `${created.name} · ${qty} units in warehouse`,
      });
      onSuccess({ productId: created.id, name: created.name, mode: 'new' });
      onClose();
    } catch (err) {
      toast.error('Quick add failed', {
        description: err instanceof Error ? err.message : 'Try again',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Quick Add"
      size="md"
      scrollable
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full">
          {onOpenFullSetup ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullSetup();
              }}
              className="text-xs font-medium text-muted-foreground hover:text-primary text-left"
            >
              Need photos / online listing? Use Full setup →
            </button>
          ) : (
            <span />
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="quick-add-product-form" loading={saving}>
              <Zap className="w-4 h-4 mr-1.5" />
              {mode === 'restock' ? 'Add stock' : 'Add product'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="quick-add-product-form" onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Fast path — scan or enter the basics. You can edit photos, category, and online details later.
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('new');
              setProductId('');
              setScanHint(null);
            }}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              mode === 'new'
                ? 'border-primary bg-primary/5 text-foreground'
                : 'border-border text-muted-foreground hover:bg-secondary/50'
            }`}
          >
            New product
          </button>
          <button
            type="button"
            onClick={() => setMode('restock')}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              mode === 'restock'
                ? 'border-primary bg-primary/5 text-foreground'
                : 'border-border text-muted-foreground hover:bg-secondary/50'
            }`}
          >
            Restock existing
          </button>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-500/5 p-3 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ScanLine className="w-4 h-4 text-indigo-600" />
            Scan barcode / SKU
          </div>
          <BarcodeScannerInput
            onScan={(code) => void handleScan(code)}
            placeholder="Click here, then scan or type SKU…"
            autoFocus={isOpen}
          />
          {scanHint && <p className="text-xs font-medium text-indigo-700">{scanHint}</p>}
        </div>

        {!isBranchOnly && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDestination('warehouse')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                destination === 'warehouse'
                  ? 'border-primary bg-primary/5 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-secondary/50'
              }`}
            >
              To warehouse
            </button>
            <button
              type="button"
              onClick={() => setDestination('branch')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                destination === 'branch'
                  ? 'border-primary bg-primary/5 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-secondary/50'
              }`}
            >
              Straight to branch
            </button>
          </div>
        )}

        {(isBranchOnly || destination === 'branch') && (
          <Select
            label="Branch"
            value={branchId}
            onChange={setBranchId}
            options={branchOptions}
            required
          />
        )}

        {mode === 'restock' ? (
          <div className="space-y-3">
            <Select
              label="Product"
              value={productId}
              onChange={handleProductSelect}
              options={[{ value: '', label: 'Choose a product…' }, ...productOptions]}
              required
            />
            {productId && (
              <div className="rounded-lg border border-border/70 bg-secondary/20 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{name}</span>
                {sku ? ` · ${sku}` : ''}
                {price ? ` · ₵${Number(price).toFixed(2)}` : ''}
                {onEditProduct && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="text-primary font-medium hover:underline"
                      onClick={() => onEditProduct(productId)}
                    >
                      Edit details
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Product name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="sm:col-span-2"
              placeholder="What are you stocking?"
            />
            <Input
              label="SKU (optional)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="Auto if empty"
            />
            <Input
              label="Retail price (₵)"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </div>
        )}

        <Input
          label="Quantity"
          type="number"
          min="1"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          required
        />

        {branches.length === 0 && (isBranchOnly || destination === 'branch') && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800">
            <Package className="w-4 h-4 shrink-0" />
            Create a branch first before adding stock.
          </div>
        )}
      </form>
    </Modal>
  );
};
