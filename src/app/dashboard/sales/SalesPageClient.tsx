'use client';

import { useId, useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { isToday } from 'date-fns';
import {
  MagnifyingGlassIcon,
  TrashIcon,
  PrinterIcon,
  CreditCardIcon,
  UserIcon,
  LockClosedIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { CustomerSearchResult, ProductSearchResult, SaleItemForm } from '@/types';
import { toast } from 'sonner';
import { SaleDetailModal } from '@/components/sales/SaleDetailModal';
import { useLocation } from '@/components/providers/LocationProvider';
import { useCurrencyCode, useFormatMoney } from '@/components/providers/CurrencyProvider';
import { calculateTaxBreakdown, formatTaxRateLabel } from '@/lib/tax-utils';
import { useStaffPermissions } from '@/hooks/useStaffPermissions';
import { mapSpeciesToSpanish } from '@/lib/utils/pet-enum-mapping';
import {
  PAYMENT_METHOD_LABELS,
  POS_PAYMENT_METHODS,
  type PosPaymentMethod
} from '@/components/sales/payment-methods';

interface SalesPageClientProps {
  tenantId: string;
  userId: string;
}

interface ProcessedSale {
  id: string;
  saleNumber: string;
}

/**
 * What the point of sale knows about the cash drawer:
 * - unknown: not loaded yet, or the request failed (never warn or block on a guess)
 * - open: a drawer was opened today
 * - stale: the only open drawers are from a previous day
 * - closed: no open drawer at all
 */
type DrawerStatus = 'unknown' | 'open' | 'stale' | 'closed';

// Traducciones de categorías
const CATEGORY_LABELS: Record<string, string> = {
  // Categorías de inventario
  MEDICINE: 'Medicamento',
  FOOD: 'Alimento',
  ACCESSORY: 'Accesorio',
  SUPPLEMENT: 'Suplemento',
  HYGIENE: 'Higiene',
  EQUIPMENT: 'Equipo',
  OTHER: 'Otro',
  // Categorías de servicios
  CONSULTATION: 'Consulta',
  SURGERY: 'Cirugía',
  VACCINATION: 'Vacunación',
  GROOMING: 'Estética',
  LABORATORY: 'Laboratorio',
  IMAGING: 'Imagenología',
  DENTAL: 'Dental',
  EMERGENCY: 'Emergencia',
  HOSPITALIZATION: 'Hospitalización',
  DEWORMING: 'Desparasitación'
};

export default function SalesPageClient({}: SalesPageClientProps) {
  const formId = useId();
  const [customerQuery, setCustomerQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerSearchResult[]>([]);
  const [products, setProducts] = useState<ProductSearchResult[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchResult | null>(null);
  const [isGeneralSale, setIsGeneralSale] = useState(false);
  const [selectedPet, setSelectedPet] = useState<string>('');
  const [cartItems, setCartItems] = useState<SaleItemForm[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [showProductSearch, setShowProductSearch] = useState(false);
  const [lastProcessedSale, setLastProcessedSale] = useState<ProcessedSale | null>(null);
  const [showSaleModal, setShowSaleModal] = useState(false);
  const [taxRate, setTaxRate] = useState<number>(0.16);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('CASH');
  const [drawerStatus, setDrawerStatus] = useState<DrawerStatus>('unknown');

  const { currentLocation, isAllLocations } = useLocation();
  const { canAccess, isLoading: permissionsLoading } = useStaffPermissions();
  const currencyCode = useCurrencyCode();
  const formatMoney = useFormatMoney();

  // Check if user can process sales
  const canProcessSales = canAccess('sales', 'write');

  // Cargar tasa de IVA del tenant
  useEffect(() => {
    const fetchTaxRate = async () => {
      try {
        const response = await fetch('/api/settings/tax-rate');
        if (response.ok) {
          const data = await response.json();
          if (data.taxRate !== undefined) {
            setTaxRate(Number(data.taxRate));
          }
        }
      } catch (error) {
        console.error('Error loading tax rate:', error);
      }
    };
    fetchTaxRate();
  }, []);

  // Estado de la caja: las ventas en efectivo necesitan una caja abierta.
  // Se consulta al entrar, al cambiar de ubicación y al volver a la pestaña
  // (la caja se abre en otra pantalla).
  const locationIdForDrawer = !isAllLocations && currentLocation?.id ? currentLocation.id : null;
  const fetchDrawerStatus = useCallback(async () => {
    try {
      const locationParam = locationIdForDrawer ? `&locationId=${locationIdForDrawer}` : '';
      const response = await fetch(`/api/caja?status=OPEN${locationParam}`);
      if (!response.ok) {
        setDrawerStatus('unknown');
        return;
      }
      const data = await response.json();
      const openDrawers: Array<{ openedAt: string }> = data.drawers || [];
      if (openDrawers.length === 0) {
        setDrawerStatus('closed');
      } else if (openDrawers.some((drawer) => isToday(new Date(drawer.openedAt)))) {
        setDrawerStatus('open');
      } else {
        setDrawerStatus('stale');
      }
    } catch (error) {
      console.error('Error loading cash drawer status:', error);
      setDrawerStatus('unknown');
    }
  }, [locationIdForDrawer]);

  useEffect(() => {
    fetchDrawerStatus();
    window.addEventListener('focus', fetchDrawerStatus);
    return () => window.removeEventListener('focus', fetchDrawerStatus);
  }, [fetchDrawerStatus]);

  // Solo el efectivo pasa por la caja
  const cashBlockedByClosedDrawer = paymentMethod === 'CASH' && drawerStatus === 'closed';

  // Reasons the sale button is disabled that the cashier can fix, said on
  // screen and tied to the button. The rule that disables it is unchanged.
  const customerMissing = cartItems.length > 0 && !selectedCustomer && !isGeneralSale;
  const processSaleDescribedBy =
    [customerMissing && 'process-sale-hint', cashBlockedByClosedDrawer && 'cash-needs-drawer-hint']
      .filter(Boolean)
      .join(' ') || undefined;

  // Build location query param
  const getLocationParam = () => {
    if (!isAllLocations && currentLocation?.id) {
      return `&locationId=${currentLocation.id}`;
    }
    return '';
  };

  // Buscar clientes
  const searchCustomers = async (query: string) => {
    if (query.length < 2) {
      setCustomers([]);
      return;
    }

    try {
      const response = await fetch(`/api/sales/search?type=customers&q=${encodeURIComponent(query)}${getLocationParam()}`);
      const data = await response.json();
      setCustomers(data);
    } catch (error) {
      console.error('Error buscando clientes:', error);
    }
  };

  // Buscar productos
  const searchProducts = async (query: string) => {
    if (query.length < 2) {
      setProducts([]);
      return;
    }

    try {
      const response = await fetch(`/api/sales/search?type=products&q=${encodeURIComponent(query)}${getLocationParam()}`);
      const data = await response.json();
      setProducts(data);
    } catch (error) {
      console.error('Error buscando productos:', error);
    }
  };

  // Agregar producto al carrito
  const addToCart = (product: ProductSearchResult) => {
    // Limpiar la última venta procesada al iniciar una nueva venta
    if (lastProcessedSale) {
      setLastProcessedSale(null);
    }

    const existingItemIndex = cartItems.findIndex(
      item => item.itemId === product.id || item.serviceId === product.id
    );

    if (existingItemIndex >= 0) {
      // Si ya existe, incrementar cantidad
      const newItems = [...cartItems];
      newItems[existingItemIndex].quantity += 1;
      newItems[existingItemIndex].total = newItems[existingItemIndex].quantity * newItems[existingItemIndex].unitPrice;
      setCartItems(newItems);
    } else {
      // Agregar nuevo item
      const newItem: SaleItemForm = {
        type: product.type,
        itemId: product.type === 'product' ? product.id : undefined,
        serviceId: product.type === 'service' ? product.id : undefined,
        description: product.name,
        quantity: 1,
        unitPrice: product.price || 0,
        discount: 0,
        total: product.price || 0
      };
      setCartItems([...cartItems, newItem]);
    }

    setProductQuery('');
    setProducts([]);
    setShowProductSearch(false);
  };

  // Remover del carrito
  const removeFromCart = (index: number) => {
    setCartItems(cartItems.filter((_, i) => i !== index));
  };

  // Actualizar cantidad
  const updateQuantity = (index: number, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(index);
      return;
    }

    const newItems = [...cartItems];
    newItems[index].quantity = quantity;
    newItems[index].total = quantity * newItems[index].unitPrice - (newItems[index].discount || 0);
    setCartItems(newItems);
  };

  // Calcular totales
  // Los precios YA incluyen IVA - calculamos desglose informativo
  const totalWithTax = cartItems.reduce((sum, item) => sum + item.total, 0);
  const taxBreakdown = calculateTaxBreakdown(totalWithTax, taxRate, currencyCode);
  const subtotal = taxBreakdown.subtotalWithoutTax; // Subtotal SIN IVA (base gravable)
  const tax = taxBreakdown.taxAmount;               // IVA incluido (desglose informativo)
  const total = taxBreakdown.total;                 // Total = suma de precios (NO suma adicional)

  // Procesar venta
  const processSale = async () => {
    if ((!selectedCustomer && !isGeneralSale) || cartItems.length === 0) {
      toast.error('Selecciona un cliente o venta general y agrega productos');
      return;
    }

    setIsProcessing(true);

    try {
      const saleData = {
        customerId: isGeneralSale ? undefined : selectedCustomer?.id,
        petId: isGeneralSale ? undefined : (selectedPet || undefined),
        locationId: !isAllLocations && currentLocation?.id ? currentLocation.id : undefined,
        items: cartItems,
        tax,
        paymentMethod,
        amountPaid: total,
        notes: ''
      };

      const response = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(saleData)
      });

      if (response.ok) {
        const sale = await response.json();

        // Guardar la venta procesada para permitir impresión
        setLastProcessedSale({
          id: sale.id,
          saleNumber: sale.saleNumber
        });

        // Limpiar formulario
        setSelectedCustomer(null);
        setIsGeneralSale(false);
        setSelectedPet('');
        setCartItems([]);
        setCustomerQuery('');

        toast.success(`Venta procesada exitosamente`, {
          description: `Número de venta: ${sale.saleNumber}. Puedes imprimir el ticket ahora.`,
          duration: 5000,
        });
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.error || 'Error procesando la venta';
        throw new Error(errorMessage);
      }
    } catch (error) {
      console.error('Error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Error procesando la venta';
      
      // Mostrar error específico para caja cerrada
      if (errorMessage.includes('caja abierta')) {
        // El servidor manda: refrescar el aviso de caja
        fetchDrawerStatus();
        toast.error('💰 Caja cerrada', {
          description: errorMessage,
          duration: 6000,
          action: {
            label: 'Ir a Caja',
            onClick: () => window.location.href = '/dashboard/caja'
          }
        });
      } else {
        toast.error('❌ Error procesando la venta', {
          description: errorMessage,
          duration: 4000,
        });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Effects
  useEffect(() => {
    searchCustomers(customerQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerQuery, currentLocation?.id, isAllLocations]);

  useEffect(() => {
    searchProducts(productQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productQuery, currentLocation?.id, isAllLocations]);

  // Clear selection when location changes
  useEffect(() => {
    setSelectedCustomer(null);
    setIsGeneralSale(false);
    setSelectedPet('');
    setCustomerQuery('');
    setCartItems([]);
  }, [currentLocation?.id]);

  return (
    <div className="space-y-6">
      {/* Read-only alert for users without write permission */}
      {!permissionsLoading && !canProcessSales && (
        <div className="flex items-start gap-3 p-4 border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 rounded-lg">
          <LockClosedIcon className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="font-medium text-amber-800 dark:text-amber-200">Modo de solo lectura</h4>
            <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
              Tu rol actual no tiene permisos para procesar ventas. Solo puedes ver la información.
            </p>
          </div>
        </div>
      )}

      {/* Aviso de caja cerrada, antes de armar la venta */}
      {drawerStatus === 'closed' && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 rounded-lg"
          data-testid="drawer-closed-alert"
        >
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-medium text-amber-800 dark:text-amber-200">La caja está cerrada</h4>
            <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
              Para cobrar en efectivo primero hay que abrir la caja. Las ventas con tarjeta o
              transferencia sí se pueden procesar.
            </p>
          </div>
          <Link
            href="/dashboard/caja"
            className="flex-shrink-0 inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
          >
            Abrir caja
          </Link>
        </div>
      )}

      {drawerStatus === 'stale' && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 rounded-lg"
          data-testid="drawer-stale-alert"
        >
          <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-medium text-amber-800 dark:text-amber-200">
              La caja abierta es de un día anterior
            </h4>
            <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
              Para cobrar en efectivo hoy, cierra esa caja y abre una nueva.
            </p>
          </div>
          <Link
            href="/dashboard/caja"
            className="flex-shrink-0 inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-gray-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
          >
            Ir a Caja
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Panel izquierdo - Búsqueda y selección */}
      <div className="space-y-6">
        {/* Búsqueda de cliente */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100">
              Cliente
            </h3>
            <button
              type="button"
              aria-pressed={isGeneralSale}
              onClick={() => {
                setIsGeneralSale(!isGeneralSale);
                if (!isGeneralSale) {
                  setSelectedCustomer(null);
                  setSelectedPet('');
                  setCustomerQuery('');
                }
              }}
              className={`flex items-center px-3 py-1.5 text-sm rounded-md border transition-colors ${
                isGeneralSale
                  ? 'bg-[#75a99c] text-white border-[#75a99c]'
                  : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600'
              }`}
            >
              <UserIcon className="h-4 w-4 mr-1.5" />
              Venta General
            </button>
          </div>

          {isGeneralSale ? (
            <div className="flex items-center justify-center py-4 px-3 bg-gray-50 dark:bg-gray-700/50 rounded-md border border-dashed border-gray-300 dark:border-gray-600">
              <UserIcon className="h-5 w-5 text-gray-400 mr-2" />
              <span className="text-gray-600 dark:text-gray-400">Venta sin cliente registrado</span>
            </div>
          ) : (
          <>
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar cliente por nombre, teléfono o email..."
              aria-label="Buscar cliente"
              value={customerQuery}
              onChange={(e) => setCustomerQuery(e.target.value)}
              onFocus={() => setShowCustomerSearch(true)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-[#75a99c] focus:border-[#75a99c] dark:bg-gray-700 dark:text-gray-100"
              data-testid="sale-customer-search"
            />
            
            {/* Resultados de búsqueda de clientes */}
            {showCustomerSearch && customers.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg max-h-60 overflow-auto">
                {customers.map((customer) => (
                  <button
                    type="button"
                    key={customer.id}
                    data-testid="sale-customer-result"
                    onClick={() => {
                      setSelectedCustomer(customer);
                      setCustomerQuery(customer.name);
                      setShowCustomerSearch(false);
                    }}
                    className="block w-full text-left p-3 hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#75a99c] cursor-pointer border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                  >
                    <span className="block font-medium text-gray-900 dark:text-gray-100">
                      {customer.name}
                    </span>
                    <span className="block text-sm text-gray-500 dark:text-gray-400">
                      {customer.phone} • {customer.email}
                    </span>
                    {customer.pets.length > 0 && (
                      <span className="block text-xs text-gray-400 dark:text-gray-500 mt-1">
                        Mascotas: {customer.pets.map(pet => pet.name).join(', ')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selección de mascota */}
          {selectedCustomer && selectedCustomer.pets.length > 0 && (
            <div className="mt-4">
              <label htmlFor={`${formId}-mascota`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Mascota (opcional)
              </label>
              <select
                id={`${formId}-mascota`}
                value={selectedPet}
                onChange={(e) => setSelectedPet(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-[#75a99c] focus:border-[#75a99c] dark:bg-gray-700 dark:text-gray-100"
              >
                <option value="">Seleccionar mascota</option>
                {selectedCustomer.pets.map((pet) => (
                  <option key={pet.id} value={pet.id}>
                    {pet.name} - {mapSpeciesToSpanish(pet.species)} ({pet.breed})
                  </option>
                ))}
              </select>
            </div>
          )}
          </>
          )}
        </div>

        {/* Búsqueda de productos */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
            Productos y Servicios
          </h3>
          
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar productos o servicios..."
              aria-label="Buscar productos o servicios"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              onFocus={() => setShowProductSearch(true)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-[#75a99c] focus:border-[#75a99c] dark:bg-gray-700 dark:text-gray-100"
              data-testid="sale-product-search"
            />
            
            {/* Resultados de búsqueda de productos */}
            {showProductSearch && products.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg max-h-60 overflow-auto">
                {products.map((product) => (
                  <button
                    type="button"
                    key={product.id}
                    data-testid="sale-product-result"
                    onClick={() => addToCart(product)}
                    className="block w-full text-left p-3 hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#75a99c] cursor-pointer border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                  >
                    <span className="flex justify-between items-start">
                      <span className="block">
                        <span className="block font-medium text-gray-900 dark:text-gray-100">
                          {product.name}
                        </span>
                        <span className="block text-sm text-gray-500 dark:text-gray-400">
                          {CATEGORY_LABELS[product.category] || product.category}
                          {product.type === 'product' && ` • Stock: ${product.quantity}`}
                        </span>
                      </span>
                      <span className="block text-right">
                        <span className="block font-medium text-[#75a99c]">
                          {formatMoney(product.price ?? 0)}
                        </span>
                        <span className="block text-xs text-gray-400">
                          {product.type === 'product' ? 'Producto' : 'Servicio'}
                        </span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Panel derecho - Carrito y total */}
      <div className="space-y-6">
        {/* Carrito de compras */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
            Carrito de Compras
          </h3>
          
          {cartItems.length === 0 ? (
            <div className="text-center py-8 text-gray-500 dark:text-gray-400">
              No hay productos en el carrito
            </div>
          ) : (
            <div className="space-y-3">
              {cartItems.map((item, index) => (
                <div key={index} className="flex items-center justify-between p-3 border border-gray-200 dark:border-gray-600 rounded-md" data-testid="cart-item">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900 dark:text-gray-100">
                      {item.description}
                    </div>
                    <div className="text-sm text-gray-500 dark:text-gray-400">
                      {formatMoney(item.unitPrice)} c/u
                    </div>
                  </div>
                  
                  <div className="flex items-center space-x-2">
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      aria-label={`Cantidad de ${item.description}`}
                      value={item.quantity}
                      onChange={(e) => updateQuantity(index, parseFloat(e.target.value) || 1)}
                      className="w-16 px-2 py-1 text-center border border-gray-300 dark:border-gray-600 rounded focus:ring-[#75a99c] focus:border-[#75a99c] dark:bg-gray-700 dark:text-gray-100"
                    />
                    
                    <div className="font-medium text-[#75a99c] min-w-[60px] text-right">
                      {formatMoney(item.total)}
                    </div>
                    
                    <button
                      type="button"
                      aria-label={`Quitar ${item.description} del carrito`}
                      onClick={() => removeFromCart(index)}
                      className="text-red-500 hover:text-red-700"
                      data-testid="remove-cart-item"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Resumen y pago */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <h3 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-4">
            Resumen
          </h3>
          
          <div className="space-y-2">
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-400">Subtotal (sin IVA):</span>
              <span className="font-medium">{formatMoney(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600 dark:text-gray-400">IVA incluido ({formatTaxRateLabel(taxRate)}):</span>
              <span className="font-medium">{formatMoney(tax)}</span>
            </div>
            <div className="border-t border-gray-200 dark:border-gray-600 pt-2">
              <div className="flex justify-between">
                <span className="text-lg font-semibold text-gray-900 dark:text-gray-100">Total:</span>
                <span className="text-lg font-semibold text-[#75a99c]">{formatMoney(total)}</span>
              </div>
            </div>
          </div>

          <div className="mt-6">
            <label
              htmlFor="sale-payment-method"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2"
            >
              Forma de pago
            </label>
            <select
              id="sale-payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PosPaymentMethod)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-[#75a99c] focus:border-[#75a99c] bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              data-testid="payment-method-select"
            >
              {POS_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </select>
            {cashBlockedByClosedDrawer && (
              <p id="cash-needs-drawer-hint" className="mt-2 text-sm text-amber-700 dark:text-amber-300" data-testid="cash-needs-drawer-hint">
                Abre la caja para cobrar en efectivo, o elige otra forma de pago.{' '}
                <Link href="/dashboard/caja" className="font-medium underline">
                  Ir a Caja
                </Link>
              </p>
            )}
          </div>

          <div className="mt-4 space-y-3">
            <button
              onClick={processSale}
              disabled={(!selectedCustomer && !isGeneralSale) || cartItems.length === 0 || isProcessing || !canProcessSales || cashBlockedByClosedDrawer}
              title={
                !canProcessSales
                  ? 'No tienes permisos para procesar ventas'
                  : cashBlockedByClosedDrawer
                    ? 'Abre la caja para cobrar en efectivo'
                    : undefined
              }
              aria-describedby={processSaleDescribedBy}
              className="w-full flex items-center justify-center px-4 py-2 border border-transparent rounded-md shadow-sm text-white bg-[#75a99c] hover:bg-[#5b9788] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#75a99c] disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="process-sale-button"
            >
              <CreditCardIcon className="h-4 w-4 mr-2" />
              {isProcessing ? 'Procesando...' : 'Procesar Venta'}
            </button>
            {customerMissing && (
              <p
                id="process-sale-hint"
                className="text-sm text-amber-700 dark:text-amber-300"
                data-testid="process-sale-hint"
              >
                Elige un cliente o pulsa &quot;Venta General&quot; para procesar la venta.
              </p>
            )}
            
            <button
              onClick={() => setShowSaleModal(true)}
              disabled={!lastProcessedSale}
              className="w-full flex items-center justify-center px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#75a99c] disabled:opacity-50 disabled:cursor-not-allowed"
              title={!lastProcessedSale ? 'Procesa una venta primero' : `Ver ticket #${lastProcessedSale.saleNumber}`}
              data-testid="print-ticket-button"
            >
              <PrinterIcon className="h-4 w-4 mr-2" />
              {lastProcessedSale ? `Imprimir Ticket #${lastProcessedSale.saleNumber}` : 'Imprimir Ticket'}
            </button>
          </div>
        </div>
      </div>
      </div>

      {/* Modal de detalle de venta */}
      <SaleDetailModal
        saleId={lastProcessedSale?.id || null}
        open={showSaleModal}
        onClose={() => setShowSaleModal(false)}
      />
    </div>
  );
} 