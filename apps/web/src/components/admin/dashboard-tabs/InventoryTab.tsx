import React, { useState, useMemo } from 'react';
import { DashboardHeader } from '../DashboardHeader';
import { ProductCard } from '../ProductCard';
import { Select } from '../../Select';
import { Button } from '../../Button';
import { Input } from '../../Input';
import {
  Search,
  AlertTriangle,
  Package,
  Store,
  Warehouse,
  X,
  MinusCircle,
  Plus,
  RefreshCw,
  ExternalLink,
  Zap,
  Layers,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';

interface InventoryTabProps {
  products: any[];
  branches: any[];
  branchInventory: any[];
  warehouseInventory: any[];
  loading: boolean;
  selectedBranchFilter: string;
  setSelectedBranchFilter: (branchId: string) => void;
  setIsStockAllocateModalOpen: (open: boolean) => void;
  setIsAddWarehouseProductModalOpen: (open: boolean) => void;
  setStockAllocation: (allocation: any) => void;
  handleDeleteProduct: (productId: string) => void;
  setEditingProduct: (product: any) => void;
  setIsEditProductModalOpen: (open: boolean) => void;
  toast: typeof toast;
  getProductStock: (productId: string) => { retail: number; wholesale: number; total: number };
  getSalesTypeLabel: (type: 'retail' | 'wholesale' | 'both') => string;
  refreshing?: boolean;
  onRefresh?: () => void;
  openStockAllocationModal?: (allocationData?: any) => void;
  // ✅ ADD THIS:
  removeAllocatedStock?: (branchId: string, productId: string, quantity: number, reason: string) => Promise<boolean>;
  companyId?: string | null;
  onOpenOnlineOrders?: () => void;
  inventoryModel?: 'warehouse' | 'branch_only';
  setIsAddBranchStockModalOpen?: (open: boolean) => void;
  setIsQuickAddProductModalOpen?: (open: boolean) => void;
}

export const InventoryTab: React.FC<InventoryTabProps> = ({
  products,
  branches,
  branchInventory,
  warehouseInventory,
  loading,
  selectedBranchFilter,
  setSelectedBranchFilter,
  setIsStockAllocateModalOpen,
  setIsAddWarehouseProductModalOpen,
  setStockAllocation,
  handleDeleteProduct,
  setEditingProduct,
  setIsEditProductModalOpen,
  toast,
  getProductStock,
  getSalesTypeLabel,
  refreshing = false,
  onRefresh,
  openStockAllocationModal,
  removeAllocatedStock,
  companyId,
  onOpenOnlineOrders,
  inventoryModel = 'warehouse',
  setIsAddBranchStockModalOpen,
  setIsQuickAddProductModalOpen,
}) => {
  const isBranchOnly = inventoryModel === 'branch_only';
  const [searchQuery, setSearchQuery] = useState('');
  const [transferModal, setTransferModal] = useState<{
    productId: string;
    productName: string;
    fromBranchId: string;
    maxQty: number;
  } | null>(null);
  const [transferTo, setTransferTo] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferBusy, setTransferBusy] = useState(false);
  const [stocktakeBusy, setStocktakeBusy] = useState(false);
  const [activeStocktakeId, setActiveStocktakeId] = useState<string | null>(null);
  const [stocktakeLines, setStocktakeLines] = useState<
    Array<{
      product_id: string;
      product_name?: string;
      system_qty: number;
      counted_qty: number | null;
      variance: number | null;
    }>
  >([]);
  
  // ✅ ADD STATE FOR REMOVE STOCK MODAL
  const [removeStockModal, setRemoveStockModal] = useState<{
    isOpen: boolean;
    branchId: string;
    productId: string;
    productName: string;
    currentStock: number;
    maxQuantity: number;
  }>({
    isOpen: false,
    branchId: '',
    productId: '',
    productName: '',
    currentStock: 0,
    maxQuantity: 0
  });
  
  // ✅ ADD STATE FOR REMOVAL FORM
  const [removalQuantity, setRemovalQuantity] = useState('');
  const [removalReason, setRemovalReason] = useState('');
  const [removing, setRemoving] = useState(false);
  
  // Get products that are actually assigned to the selected branch
  const filteredByBranch = useMemo(() => {
    if (selectedBranchFilter === 'all') {
      // Show all products that exist in ANY branch
      const assignedProductIds = new Set(branchInventory.map(item => item.product_id));
      return products.filter(product => assignedProductIds.has(product.id));
    } else {
      // Show ONLY products assigned to the SELECTED branch
      const branchProductIds = new Set(
        branchInventory
          .filter(item => item.branch_id === selectedBranchFilter)
          .map(item => item.product_id)
      );
      return products.filter(product => branchProductIds.has(product.id));
    }
  }, [products, branchInventory, selectedBranchFilter]);
  
  // Filter by search query
  const filteredProducts = useMemo(() => {
    return filteredByBranch.filter(product => {
      if (!searchQuery) return true;
      
      const query = searchQuery.toLowerCase();
      return (
        product.name.toLowerCase().includes(query) ||
        (product.sku && product.sku.toLowerCase().includes(query)) ||
        product.id.toLowerCase().includes(query)
      );
    });
  }, [filteredByBranch, searchQuery]);

  const selectedBranch = selectedBranchFilter === 'all' 
    ? null 
    : branches.find(b => b.id === selectedBranchFilter);
  
  // Calculate statistics
  const stats = useMemo(() => {
    let totalProducts = filteredProducts.length;
    let totalStock = 0;
    let lowStockCount = 0;
    let warehouseStock = 0;
    
    filteredProducts.forEach(product => {
      const stock = getProductStock(product.id);
      const warehouseItem = warehouseInventory.find(w => w.product_id === product.id);
      
      let productStock = 0;
      let productLowStock = false;
      
      if (selectedBranchFilter !== 'all') {
        // For specific branch
        const branchItem = branchInventory.find(
          item => item.branch_id === selectedBranchFilter && item.product_id === product.id
        );
        
        if (branchItem) {
          productStock = (branchItem.retail_quantity || 0) + (branchItem.wholesale_quantity || 0);
          productLowStock = branchItem.low_stock || 
            (productStock <= product.low_stock_threshold);
        }
      } else {
        // For all branches
        productStock = stock.total;
        productLowStock = stock.total <= product.low_stock_threshold;
      }
      
      totalStock += productStock;
      warehouseStock += warehouseItem?.quantity || 0;
      
      if (productLowStock) {
        lowStockCount++;
      }
    });
    
    return {
      totalProducts,
      totalStock,
      lowStockCount,
      warehouseStock
    };
  }, [filteredProducts, getProductStock, warehouseInventory, branchInventory, selectedBranchFilter]);

  // ✅ Function to open remove stock modal
  const openRemoveStockModal = (branchId: string, productId: string, productName: string) => {
    if (selectedBranchFilter === 'all') {
      toast.warning('Select Branch First', {
        description: 'Please select a specific branch to remove stock from'
      });
      return;
    }

    // Get current stock for this product in the selected branch
    const branchItem = branchInventory.find(
      item => item.branch_id === selectedBranchFilter && item.product_id === productId
    );
    
    const currentStock = branchItem 
      ? (branchItem.retail_quantity || 0) + (branchItem.wholesale_quantity || 0)
      : 0;

    if (currentStock <= 0) {
      toast.warning('No Stock Available', {
        description: 'This product has no stock in the selected branch'
      });
      return;
    }

    setRemoveStockModal({
      isOpen: true,
      branchId: selectedBranchFilter,
      productId,
      productName,
      currentStock,
      maxQuantity: currentStock
    });

    // Reset form
    setRemovalQuantity('');
    setRemovalReason('');
  };

  // ✅ Function to handle stock removal
  const handleRemoveStock = async () => {
    if (!removeAllocatedStock) {
      toast.error('Function Not Available', {
        description: 'Stock removal function is not available'
      });
      return;
    }

    if (!removalQuantity || parseInt(removalQuantity) <= 0) {
      toast.error('Invalid Quantity', {
        description: 'Please enter a valid quantity to remove'
      });
      return;
    }

    if (!removalReason.trim()) {
      toast.error('Reason Required', {
        description: 'Please provide a reason for removing stock'
      });
      return;
    }

    const quantity = parseInt(removalQuantity);
    
    if (quantity > removeStockModal.maxQuantity) {
      toast.error('Insufficient Stock', {
        description: `Cannot remove more than ${removeStockModal.maxQuantity} units`
      });
      return;
    }

    setRemoving(true);
    try {
      const success = await removeAllocatedStock(
        removeStockModal.branchId,
        removeStockModal.productId,
        quantity,
        removalReason
      );

      if (success) {
        toast.success('Stock Removed', {
          description: `${quantity} units removed from ${removeStockModal.productName}`
        });
        
        // Close modal and refresh data
        setRemoveStockModal(prev => ({ ...prev, isOpen: false }));
        setRemovalQuantity('');
        setRemovalReason('');
        
        // Refresh inventory data
        if (onRefresh) {
          onRefresh();
        }
      }
    } catch (error: any) {
      toast.error('Removal Failed', {
        description: error.message || 'Failed to remove stock'
      });
    } finally {
      setRemoving(false);
    }
  };

  // Handle allocate button click
  const handleAllocateClick = (product: any, warehouseStock: number) => {
    if (branches.length === 0) {
      toast.warning('No Branches', {
        description: 'Please create a branch first'
      });
      return;
    }

    const allocationData = {
      productId: product.id,
      branchId: selectedBranchFilter !== 'all' ? selectedBranchFilter : branches[0].id,
      quantity: Math.min(10, warehouseStock).toString()
    };

    if (openStockAllocationModal) {
      // Use the hook's function if available
      openStockAllocationModal(allocationData);
    } else {
      // Fallback to the old method (for backward compatibility)
      setStockAllocation(allocationData);
      setIsStockAllocateModalOpen(true);
    }
  };

  // Handle empty state allocate button
  const handleEmptyStateAllocate = () => {
    if (selectedBranchFilter !== 'all') {
      setStockAllocation({
        productId: '',
        branchId: selectedBranchFilter,
        quantity: '10'
      });
      setIsStockAllocateModalOpen(true);
    }
  };

  return (
    <>
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex-shrink-0 px-1 pb-1">
          <DashboardHeader
            title="Inventory"
            subtitle={
              isBranchOnly
                ? 'Quick Add for speed, or Full setup when you need photos and online details.'
                : 'Quick Add stocks fast. Full setup for rich cataloging. Allocate moves warehouse → branch.'
            }
            actionTourId="admin-branch-stock"
            actionButton={
              setIsQuickAddProductModalOpen
                ? {
                    label: 'Quick Add',
                    onClick: () => setIsQuickAddProductModalOpen(true),
                    icon: <Zap className="w-4 h-4" />,
                  }
                : setIsAddBranchStockModalOpen
                  ? {
                      label: 'Add stock to branch',
                      onClick: () => setIsAddBranchStockModalOpen(true),
                      icon: <Plus className="w-4 h-4" />,
                    }
                  : undefined
            }
            secondaryAction={
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (isBranchOnly) setIsAddBranchStockModalOpen?.(true);
                    else setIsAddWarehouseProductModalOpen(true);
                  }}
                  title={
                    isBranchOnly
                      ? 'Add with editable product details to a branch'
                      : 'Add with photos, category, online listing, and full pricing'
                  }
                >
                  <Layers className="w-3.5 h-3.5 mr-1.5" />
                  Full setup
                </Button>
                {!isBranchOnly && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleEmptyStateAllocate}
                    disabled={selectedBranchFilter === 'all' || branches.length === 0}
                    title={
                      selectedBranchFilter === 'all'
                        ? 'Select a branch first to allocate'
                        : 'Allocate from warehouse'
                    }
                  >
                    Allocate
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={selectedBranchFilter === 'all' || stocktakeBusy}
                  title="Count stock at this branch"
                  onClick={() => {
                    void (async () => {
                      if (selectedBranchFilter === 'all') return;
                      setStocktakeBusy(true);
                      try {
                        const created = await api.createStocktake({
                          branch_id: selectedBranchFilter,
                        });
                        const detail = await api.getStocktake(created.data.id);
                        setActiveStocktakeId(created.data.id);
                        setStocktakeLines(detail.data.lines);
                        toast.success('Stocktake started — enter counted quantities');
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : 'Stocktake failed');
                      } finally {
                        setStocktakeBusy(false);
                      }
                    })();
                  }}
                >
                  Stocktake
                </Button>
                {setIsAddBranchStockModalOpen && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddBranchStockModalOpen(true)}
                  >
                    <Store className="w-3.5 h-3.5 mr-1.5" />
                    Branch stock
                  </Button>
                )}
                {onRefresh && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onRefresh}
                    disabled={refreshing}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </Button>
                )}
              </div>
            }
          />

          {companyId && (
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/70 bg-secondary/30 px-3.5 py-2.5">
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isBranchOnly
                  ? 'Branch stock feeds POS sales and your marketplace store.'
                  : 'Warehouse holds central stock; branch inventory is what cashiers sell.'}
                {onOpenOnlineOrders && ' Online customer orders are managed separately.'}
              </p>
              <div className="flex gap-2 shrink-0">
                <a
                  href={`/store/${companyId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  Open store
                  <ExternalLink className="w-3 h-3" />
                </a>
                {onOpenOnlineOrders && (
                  <Button variant="secondary" size="sm" onClick={onOpenOnlineOrders}>
                    Orders
                  </Button>
                )}
              </div>
            </div>
          )}


          {activeStocktakeId && (
            <div className="mb-4 rounded-xl border border-border bg-card p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Stocktake (draft)</p>
                <button
                  type="button"
                  className="text-xs text-muted-foreground"
                  onClick={() => {
                    setActiveStocktakeId(null);
                    setStocktakeLines([]);
                  }}
                >
                  Close
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {stocktakeLines.map((line) => (
                  <div
                    key={line.product_id}
                    className="flex items-center gap-2 text-xs border-b border-border/60 pb-2"
                  >
                    <span className="flex-1 min-w-0 truncate font-medium">
                      {line.product_name || line.product_id.slice(0, 8)}
                    </span>
                    <span className="tabular-nums text-muted-foreground w-14 text-right">
                      sys {line.system_qty}
                    </span>
                    <input
                      type="number"
                      min={0}
                      className="input-modern h-8 w-20 text-xs"
                      value={line.counted_qty ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? null : Number(e.target.value);
                        setStocktakeLines((prev) =>
                          prev.map((l) =>
                            l.product_id === line.product_id
                              ? {
                                  ...l,
                                  counted_qty: v,
                                  variance:
                                    v == null ? null : v - l.system_qty,
                                }
                              : l,
                          ),
                        );
                      }}
                    />
                    <span
                      className={`w-12 text-right tabular-nums ${
                        (line.variance ?? 0) === 0
                          ? 'text-muted-foreground'
                          : (line.variance ?? 0) > 0
                            ? 'text-emerald-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {line.variance == null ? '—' : line.variance}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={stocktakeBusy}
                  onClick={() => {
                    void (async () => {
                      if (!activeStocktakeId) return;
                      setStocktakeBusy(true);
                      try {
                        await api.updateStocktakeCounts(
                          activeStocktakeId,
                          stocktakeLines
                            .filter((l) => l.counted_qty != null)
                            .map((l) => ({
                              product_id: l.product_id,
                              counted_qty: Number(l.counted_qty),
                            })),
                        );
                        toast.success('Counts saved');
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : 'Save failed');
                      } finally {
                        setStocktakeBusy(false);
                      }
                    })();
                  }}
                >
                  Save counts
                </Button>
                <Button
                  size="sm"
                  disabled={stocktakeBusy}
                  onClick={() => {
                    void (async () => {
                      if (!activeStocktakeId) return;
                      setStocktakeBusy(true);
                      try {
                        await api.updateStocktakeCounts(
                          activeStocktakeId,
                          stocktakeLines
                            .filter((l) => l.counted_qty != null)
                            .map((l) => ({
                              product_id: l.product_id,
                              counted_qty: Number(l.counted_qty),
                            })),
                        );
                        await api.approveStocktake(activeStocktakeId);
                        toast.success('Stocktake approved — inventory adjusted');
                        setActiveStocktakeId(null);
                        setStocktakeLines([]);
                        onRefresh?.();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : 'Approve failed');
                      } finally {
                        setStocktakeBusy(false);
                      }
                    })();
                  }}
                >
                  Approve
                </Button>
              </div>
            </div>
          )}

          {transferModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-card rounded-xl border border-border p-4 w-full max-w-md space-y-3">
                <p className="font-semibold text-sm">Transfer {transferModal.productName}</p>
                <Select
                  label="To branch"
                  value={transferTo}
                  onChange={setTransferTo}
                  options={branches
                    .filter((b) => b.id !== transferModal.fromBranchId)
                    .map((b) => ({ value: b.id, label: b.name }))}
                />
                <Input
                  label={`Quantity (max ${transferModal.maxQty})`}
                  type="number"
                  min={1}
                  max={transferModal.maxQty}
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                />
                <div className="flex gap-2 justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setTransferModal(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={transferBusy || !transferTo}
                    onClick={() => {
                      void (async () => {
                        const qty = Number(transferQty);
                        if (!Number.isFinite(qty) || qty <= 0) {
                          toast.error('Enter a valid quantity');
                          return;
                        }
                        setTransferBusy(true);
                        try {
                          await api.transferBranchStock({
                            from_branch_id: transferModal.fromBranchId,
                            to_branch_id: transferTo,
                            product_id: transferModal.productId,
                            quantity: qty,
                          });
                          toast.success('Stock transferred');
                          setTransferModal(null);
                          onRefresh?.();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : 'Transfer failed');
                        } finally {
                          setTransferBusy(false);
                        }
                      })();
                    }}
                  >
                    Transfer
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col lg:flex-row gap-3 mb-4">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                placeholder="Search name, SKU, or ID…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 w-full rounded-xl"
              />
            </div>
            <Select
              value={selectedBranchFilter}
              onChange={(value) => setSelectedBranchFilter(value)}
              options={[
                { value: 'all', label: 'All branches' },
                ...branches.map((branch) => ({
                  value: branch.id,
                  label: `${branch.name} (${getSalesTypeLabel(branch.sales_type)})`,
                })),
              ]}
              className="w-full lg:w-72"
            />
          </div>

          {searchQuery && (
            <p className="mb-3 text-xs text-muted-foreground">
              {filteredProducts.length} result{filteredProducts.length !== 1 ? 's' : ''}
              {selectedBranch ? ` in ${selectedBranch.name}` : ''} for “{searchQuery}”
            </p>
          )}

          {!loading && (
            <div
              className={`mb-1 grid gap-3 ${
                isBranchOnly ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'
              }`}
            >
              <div className="rounded-xl border border-border/70 bg-card p-3.5">
                <div className="flex items-center gap-2 mb-1">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10">
                    <Package className="h-3.5 w-3.5 text-sky-700" />
                  </span>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Products
                  </p>
                </div>
                <p className="text-2xl font-semibold tracking-tight text-foreground">
                  {stats.totalProducts}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-card p-3.5">
                <div className="flex items-center gap-2 mb-1">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10">
                    <Store className="h-3.5 w-3.5 text-emerald-700" />
                  </span>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Branch units
                  </p>
                </div>
                <p className="text-2xl font-semibold tracking-tight text-foreground">
                  {stats.totalStock.toLocaleString()}
                </p>
              </div>
              {!isBranchOnly && (
                <div className="rounded-xl border border-border/70 bg-card p-3.5">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10">
                      <Warehouse className="h-3.5 w-3.5 text-amber-700" />
                    </span>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Warehouse
                    </p>
                  </div>
                  <p className="text-2xl font-semibold tracking-tight text-foreground">
                    {stats.warehouseStock.toLocaleString()}
                  </p>
                </div>
              )}
              <div className="rounded-xl border border-border/70 bg-card p-3.5">
                <div className="flex items-center gap-2 mb-1">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />
                  </span>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Low stock
                  </p>
                </div>
                <p className="text-2xl font-semibold tracking-tight text-foreground">
                  {stats.lowStockCount}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto pt-4 pb-6">
          {loading ? (
            <div className="flex justify-center items-center py-16">
              <div className="text-center space-y-3">
                <RefreshCw className="h-8 w-8 text-muted-foreground animate-spin mx-auto" />
                <p className="text-sm text-muted-foreground">Loading inventory…</p>
              </div>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex items-center justify-center py-14 px-4">
              <div className="w-full max-w-md rounded-2xl border border-dashed border-border bg-secondary/20 px-6 py-10 text-center">
                <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  {searchQuery ? (
                    <Search className="h-5 w-5" />
                  ) : (
                    <Package className="h-5 w-5" />
                  )}
                </span>
                <h3 className="text-lg font-semibold text-foreground mb-1.5">
                  {searchQuery
                    ? 'No products found'
                    : selectedBranchFilter === 'all'
                      ? 'No branch stock yet'
                      : `Nothing in ${selectedBranch?.name}`}
                </h3>
                <p className="text-sm text-muted-foreground mb-6">
                  {searchQuery
                    ? `Nothing matches “${searchQuery}”${selectedBranch ? ` in ${selectedBranch.name}` : ''}.`
                    : isBranchOnly
                      ? 'Create a product and put stock on a branch to start selling.'
                      : 'Add stock straight to a branch, or allocate from the warehouse.'}
                </p>
                <div className="flex flex-col sm:flex-row justify-center gap-2.5">
                  {searchQuery ? (
                    <Button variant="secondary" onClick={() => setSearchQuery('')}>
                      Clear search
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="primary"
                        data-tour="admin-branch-stock"
                        onClick={() => setIsQuickAddProductModalOpen?.(true)}
                        disabled={isBranchOnly && branches.length === 0}
                      >
                        <Zap className="w-4 h-4 mr-1.5" />
                        Quick Add
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          if (isBranchOnly) setIsAddBranchStockModalOpen?.(true);
                          else setIsAddWarehouseProductModalOpen(true);
                        }}
                      >
                        <Layers className="w-3.5 h-3.5 mr-1.5" />
                        Full setup
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {filteredProducts.map((product) => {
                const stock = getProductStock(product.id);
                const warehouseItem = warehouseInventory.find((w) => w.product_id === product.id);
                const warehouseStock = warehouseItem?.quantity || 0;

                let branchRetailStock = 0;
                let branchWholesaleStock = 0;
                let branchTotalStock = 0;
                let isLowStock = false;

                if (selectedBranchFilter !== 'all') {
                  const lowStockItem = branchInventory.find(
                    (item) =>
                      item.branch_id === selectedBranchFilter && item.product_id === product.id,
                  );

                  if (lowStockItem) {
                    branchRetailStock = lowStockItem.retail_quantity || 0;
                    branchWholesaleStock = lowStockItem.wholesale_quantity || 0;
                    branchTotalStock = branchRetailStock + branchWholesaleStock;
                    isLowStock =
                      lowStockItem.low_stock ||
                      branchTotalStock <= product.low_stock_threshold;
                  }
                } else {
                  branchTotalStock = stock.total;
                  const branchItems = branchInventory.filter(
                    (item) => item.product_id === product.id,
                  );
                  isLowStock =
                    branchItems.some((item) => item.low_stock === true) ||
                    branchTotalStock <= product.low_stock_threshold;
                }

                return (
                  <div key={product.id} id={`product-${product.id}`} className="h-full">
                    <ProductCard
                      product={{
                        id: product.id,
                        name: product.name,
                        sku: product.sku || 'N/A',
                        price: product.price,
                        wholesale_price: product.wholesale_price,
                        low_stock_threshold: product.low_stock_threshold,
                        retail_stock:
                          selectedBranchFilter !== 'all' ? branchRetailStock : stock.retail,
                        wholesale_stock:
                          selectedBranchFilter !== 'all' ? branchWholesaleStock : stock.wholesale,
                        total_stock:
                          selectedBranchFilter !== 'all' ? branchTotalStock : stock.total,
                        warehouse_stock: warehouseStock,
                        branch_retail_stock:
                          selectedBranchFilter !== 'all' ? branchRetailStock : undefined,
                        branch_wholesale_stock:
                          selectedBranchFilter !== 'all' ? branchWholesaleStock : undefined,
                        is_low_stock: isLowStock,
                      }}
                      onDelete={() => handleDeleteProduct(product.id)}
                      onEdit={() => {
                        setEditingProduct(product);
                        setIsEditProductModalOpen(true);
                      }}
                      onAllocate={
                        !isBranchOnly
                          ? () => handleAllocateClick(product, warehouseStock)
                          : undefined
                      }
                      onRemove={() =>
                        openRemoveStockModal(selectedBranchFilter, product.id, product.name)
                      }
                      onTransfer={
                        selectedBranchFilter !== 'all' && branchTotalStock > 0
                          ? () => {
                              setTransferTo('');
                              setTransferQty('1');
                              setTransferModal({
                                productId: product.id,
                                productName: product.name,
                                fromBranchId: selectedBranchFilter,
                                maxQty: branchTotalStock,
                              });
                            }
                          : undefined
                      }
                      showBranch={
                        selectedBranchFilter !== 'all' ? selectedBranch?.name : undefined
                      }
                      showWarehouse={!isBranchOnly}
                      isAssigned={true}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ✅ REMOVE STOCK MODAL */}
      {removeStockModal.isOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card rounded-lg shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-6 border-b">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-red-500/15 rounded-lg">
                  <MinusCircle className="w-6 h-6 text-red-600" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-foreground">Remove Stock</h3>
                  <p className="text-sm text-muted-foreground">{removeStockModal.productName}</p>
                  <p className="text-xs text-muted-foreground">
                    Branch: {selectedBranch?.name || 'Unknown'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRemoveStockModal(prev => ({ ...prev, isOpen: false }))}
                className="p-2 hover:bg-secondary rounded-lg transition-colors"
                disabled={removing}
              >
                <X className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>

            <form onSubmit={(e) => {
              e.preventDefault();
              handleRemoveStock();
            }} className="p-6 space-y-6">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Current Available Stock
                </label>
                <div className="text-2xl font-bold text-foreground">
                  {removeStockModal.currentStock} units
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Quantity to Remove *
                </label>
                <input
                  type="number"
                  min="1"
                  max={removeStockModal.maxQuantity}
                  value={removalQuantity}
                  onChange={(e) => setRemovalQuantity(e.target.value)}
                  className="w-full px-4 py-2 border border-border rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                  placeholder="Enter quantity"
                  required
                  disabled={removing}
                />
                <p className="mt-1 text-sm text-muted-foreground">
                  Maximum: {removeStockModal.maxQuantity} units
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Reason for Removal *
                </label>
                <textarea
                  value={removalReason}
                  onChange={(e) => setRemovalReason(e.target.value)}
                  className="w-full px-4 py-2 border border-border rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 min-h-[100px]"
                  placeholder={isBranchOnly
                    ? 'e.g., Damaged goods, Expired, Quality issue, Theft...'
                    : 'e.g., Damaged goods, Return to warehouse, Expired, Quality issue...'}
                  required
                  disabled={removing}
                />
              </div>

              <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
                  <div className="text-sm text-amber-800">
                    <p className="font-medium">Important Notice</p>
                    <ul className="mt-2 list-disc pl-4 space-y-1">
                      <li>This action will permanently remove stock from branch inventory</li>
                      {isBranchOnly ? (
                        <li>Removed stock is written off (not returned to a warehouse)</li>
                      ) : (
                        <li>Removed stock will be returned to warehouse inventory</li>
                      )}
                      <li>Record a clear reason — removals are tracked with the quantity and timestamp</li>
                      <li>Cannot be undone without manual intervention</li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t">
                <button
                  type="button"
                  onClick={() => setRemoveStockModal(prev => ({ ...prev, isOpen: false }))}
                  className="flex-1 px-4 py-3 border border-border text-foreground font-medium rounded-lg hover:bg-secondary/60 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={removing}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={removing || !removalQuantity || !removalReason || parseInt(removalQuantity) <= 0}
                  className="flex-1 px-4 py-3 bg-red-600 text-white font-medium rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
                >
                  {removing ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Removing...
                    </>
                  ) : (
                    'Remove Stock'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};