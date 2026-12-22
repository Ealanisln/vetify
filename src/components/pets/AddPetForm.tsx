'use client';

import { useId, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getThemeClasses } from '../../utils/theme-colors';
import LocationSelector from '@/components/locations/LocationSelector';
import { getMaxDateForInput } from '@/lib/utils/date-validation';
import { PET_WEIGHT_UNITS, validatePetFormFields } from '@/lib/utils/pet-form-validation';
import { fieldErrorsByName } from '@/lib/validations/spanish-errors';
import { matchesSearch } from '@/lib/utils/search-text';

// The API caps a page at 100 rows; the owner selector needs every active
// customer, so it walks the pages (bounded, in case the API misbehaves).
const CUSTOMERS_PAGE_SIZE = 100;
const MAX_CUSTOMER_PAGES = 50;

async function fetchAllCustomers(): Promise<Customer[]> {
  const all: Customer[] = [];
  for (let page = 1; page <= MAX_CUSTOMER_PAGES; page++) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(CUSTOMERS_PAGE_SIZE),
      sortBy: 'name',
      sortOrder: 'asc',
    });
    const response = await fetch(`/api/customers?${params.toString()}`);
    if (!response.ok) {
      throw new Error('Error al cargar clientes');
    }
    const data = await response.json();
    if (Array.isArray(data)) {
      return [...all, ...data];
    }
    all.push(...(data.data || []));
    if (!data.pagination?.hasMore) break;
  }
  return all;
}

function sortByName(list: Customer[]): Customer[] {
  return [...list].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'es'));
}

type FieldErrors = Record<string, string | undefined>;

function FieldError({ testId, message }: { testId: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 text-sm text-red-600 dark:text-red-400" data-testid={testId}>
      {message}
    </p>
  );
}

interface Customer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
}

interface AddPetFormProps {
  /** Owner to preselect, e.g. from /dashboard/pets/new?customerId=... */
  initialCustomerId?: string;
}

export function AddPetForm({ initialCustomerId }: AddPetFormProps = {}) {
  const router = useRouter();
  const formId = useId();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [customerSearch, setCustomerSearch] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [customerFieldErrors, setCustomerFieldErrors] = useState<FieldErrors>({});
  const maxBirthDate = getMaxDateForInput();
  const [formData, setFormData] = useState({
    name: '',
    species: 'dog',
    breed: '',
    dateOfBirth: '',
    gender: 'male',
    weight: '',
    weightUnit: 'kg',
    microchipNumber: '',
    isNeutered: false,
    customerId: '',
    locationId: '',
  });

  // Datos para nuevo cliente
  const [newCustomerData, setNewCustomerData] = useState({
    name: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    preferredContactMethod: 'phone',
    notes: '',
  });

  // Cargar clientes al montar el componente
  useEffect(() => {
    const loadCustomers = async () => {
      try {
        const loadedCustomers = await fetchAllCustomers();
        setCustomers(loadedCustomers);
        if (initialCustomerId && loadedCustomers.some((c) => c.id === initialCustomerId)) {
          setFormData((prev) => ({ ...prev, customerId: initialCustomerId }));
        } else if (loadedCustomers.length === 0) {
          // First run: with no customers to pick from, the pet cannot be saved
          // until an owner exists, so open the new-customer form by default.
          setShowNewCustomerForm(true);
        }
      } catch (error) {
        console.error('Error loading customers:', error);
      } finally {
        setLoadingCustomers(false);
      }
    };

    loadCustomers();
  }, [initialCustomerId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const petErrors = validatePetFormFields(formData, maxBirthDate);
    setFieldErrors(petErrors);
    setCustomerFieldErrors({});
    if (Object.keys(petErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      let customerId = formData.customerId;

      // Si se está creando un nuevo cliente
      if (showNewCustomerForm) {
        const customerResponse = await fetch('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // The new owner belongs to the location chosen for the pet
          body: JSON.stringify({ ...newCustomerData, locationId: formData.locationId || null }),
        });

        if (!customerResponse.ok) {
          const errorData = await customerResponse.json();
          setCustomerFieldErrors(fieldErrorsByName(errorData.errors));
          throw new Error(errorData.message || 'Error al crear el cliente');
        }

        const created: Partial<Customer> & { id: string } = await customerResponse.json();
        const newCustomer: Customer = {
          id: created.id,
          name: created.name ?? newCustomerData.name,
          phone: created.phone ?? (newCustomerData.phone || undefined),
          email: created.email ?? (newCustomerData.email || undefined),
        };
        customerId = newCustomer.id;

        // The customer now exists: from here on it is an existing customer,
        // so a retry after a pet error must not post it again.
        setCustomers((prev) => sortByName([...prev.filter((c) => c.id !== newCustomer.id), newCustomer]));
        setFormData((prev) => ({ ...prev, customerId: newCustomer.id }));
        setCustomerSearch('');
        setShowNewCustomerForm(false);
      }

      if (!customerId) {
        throw new Error('Debe seleccionar o crear un cliente');
      }

      const response = await fetch('/api/pets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          customerId,
          locationId: formData.locationId || null,
          dateOfBirth: formData.dateOfBirth, // Send as ISO date string "YYYY-MM-DD"
          weight: formData.weight ? Number(formData.weight) : undefined,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setFieldErrors(fieldErrorsByName(errorData.errors));
        throw new Error(errorData.message || 'Error al registrar la mascota');
      }

      await response.json();

      alert('¡Mascota registrada exitosamente!');

      router.push('/dashboard/pets');
      router.refresh();
    } catch (error) {
      console.error('Error creating pet:', error);
      setSubmitError(error instanceof Error ? error.message : 'Error al registrar la mascota');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
  };

  const handleNewCustomerChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setNewCustomerData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const selectedCustomer = customers.find(c => c.id === formData.customerId);
  const visibleCustomers = customers.filter(
    (c) =>
      c.id === formData.customerId ||
      matchesSearch(customerSearch, { text: [c.name, c.email], phones: [c.phone] })
  );
  const hasNoCustomers = !loadingCustomers && customers.length === 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-4 md:space-y-6">
      {/* Sección de Cliente/Dueño */}
      <div className={`card p-4 md:p-6 ${getThemeClasses('background.accent')} bg-opacity-10 ${getThemeClasses('border.accent')}`}>
        <h3 className={`text-base md:text-lg font-medium ${getThemeClasses('text.primary')} mb-4`}>
          👤 Información del Dueño
        </h3>

        {hasNoCustomers && (
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">
            Primero registra al dueño de la mascota.
          </p>
        )}

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2 sm:gap-4">
            <button
              type="button"
              aria-pressed={!showNewCustomerForm}
              onClick={() => setShowNewCustomerForm(false)}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                !showNewCustomerForm 
                  ? 'btn-primary' 
                  : `${getThemeClasses('background.card', 'text.primary', 'border.card')} border`
              }`}
            >
              <span className="hidden sm:inline">Seleccionar Cliente Existente</span>
              <span className="sm:hidden">Cliente Existente</span>
            </button>
            <button
              type="button"
              aria-pressed={showNewCustomerForm}
              onClick={() => setShowNewCustomerForm(true)}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                showNewCustomerForm 
                  ? 'btn-primary' 
                  : `${getThemeClasses('background.card', 'text.primary', 'border.card')} border`
              }`}
            >
              <span className="hidden sm:inline">Crear Nuevo Cliente</span>
              <span className="sm:hidden">Nuevo Cliente</span>
            </button>
          </div>

          {!showNewCustomerForm ? (
            <div>
              <label htmlFor={`${formId}-cliente`} className={`block text-sm font-medium ${getThemeClasses('text.secondary')} mb-2`}>
                Cliente *
              </label>
              {loadingCustomers ? (
                <div className={`text-sm ${getThemeClasses('text.tertiary')}`}>Cargando clientes...</div>
              ) : (
                <>
                {customers.length > 0 && (
                  <input
                    type="search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Buscar por nombre, email o teléfono"
                    aria-label="Buscar cliente"
                    className="mb-2 block w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                    data-testid="pet-owner-search"
                  />
                )}
                <select
                  id={`${formId}-cliente`}
                  name="customerId"
                  required
                  value={formData.customerId}
                  onChange={handleChange}
                  className="block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  data-testid="pet-owner-select"
                >
                  <option value="">Selecciona un cliente</option>
                  {visibleCustomers.map((customer) => (
                    <option key={customer.id} value={customer.id} data-testid="owner-option">
                      {customer.name} {customer.phone && `(${customer.phone})`}
                    </option>
                  ))}
                </select>
                {customerSearch && visibleCustomers.length === 0 && (
                  <p className={`mt-1 text-sm ${getThemeClasses('text.tertiary')}`}>
                    Ningún cliente coincide con la búsqueda.
                  </p>
                )}
                </>
              )}

              {selectedCustomer && (
                <div className="mt-2 p-3 bg-white dark:bg-gray-700 rounded border border-blue-200 dark:border-blue-700">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{selectedCustomer.name}</p>
                  {selectedCustomer.phone && (
                    <p className="text-sm text-gray-600 dark:text-gray-300">📞 {selectedCustomer.phone}</p>
                  )}
                  {selectedCustomer.email && (
                    <p className="text-sm text-gray-600 dark:text-gray-300">✉️ {selectedCustomer.email}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={`${formId}-nombre-completo`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Nombre Completo *
                </label>
                <input
                  id={`${formId}-nombre-completo`}
                  type="text"
                  name="name"
                  required
                  value={newCustomerData.name}
                  onChange={handleNewCustomerChange}
                  className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  placeholder="Ej: Juan Pérez"
                />
                <FieldError testId="customer-error-name" message={customerFieldErrors.name} />
              </div>

              <div>
                <label htmlFor={`${formId}-telefono`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Teléfono
                </label>
                <input
                  id={`${formId}-telefono`}
                  type="tel"
                  name="phone"
                  value={newCustomerData.phone}
                  onChange={handleNewCustomerChange}
                  className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  placeholder="Ej: +52 55 1234 5678"
                />
                <FieldError testId="customer-error-phone" message={customerFieldErrors.phone} />
              </div>

              <div>
                <label htmlFor={`${formId}-email`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Email
                </label>
                <input
                  id={`${formId}-email`}
                  type="email"
                  name="email"
                  value={newCustomerData.email}
                  onChange={handleNewCustomerChange}
                  className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  placeholder="Ej: juan@email.com"
                />
                <FieldError testId="customer-error-email" message={customerFieldErrors.email} />
              </div>

              <div>
                <label htmlFor={`${formId}-metodo-de-contacto-preferido`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Método de Contacto Preferido
                </label>
                <select
                  id={`${formId}-metodo-de-contacto-preferido`}
                  name="preferredContactMethod"
                  value={newCustomerData.preferredContactMethod}
                  onChange={handleNewCustomerChange}
                  className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                >
                  <option value="phone">Teléfono</option>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor={`${formId}-direccion`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Dirección
                </label>
                <textarea
                  id={`${formId}-direccion`}
                  name="address"
                  rows={2}
                  value={newCustomerData.address}
                  onChange={handleNewCustomerChange}
                  className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                  placeholder="Dirección completa"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sección de Mascota */}
      <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-700 rounded-lg p-4">
        <h3 className="text-lg font-medium text-green-900 dark:text-green-100 mb-4">
          🐾 Información de la Mascota
        </h3>
        
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-nombre`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Nombre *
            </label>
            <input
              id={`${formId}-nombre`}
              type="text"
              name="name"
              required
              value={formData.name}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
              placeholder="Ej: Firulais"
              data-testid="pet-name-input"
            />
            <FieldError testId="pet-error-name" message={fieldErrors.name} />
          </div>

          <div>
            <label htmlFor={`${formId}-especie`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Especie *
            </label>
            <select
              id={`${formId}-especie`}
              name="species"
              value={formData.species}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
              data-testid="pet-species-select"
            >
              <option value="dog">Perro</option>
              <option value="cat">Gato</option>
              <option value="bird">Ave</option>
              <option value="rabbit">Conejo</option>
              <option value="other">Otro</option>
            </select>
            <FieldError testId="pet-error-species" message={fieldErrors.species} />
          </div>

          <div>
            <label htmlFor={`${formId}-raza`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Raza
            </label>
            <input
              id={`${formId}-raza`}
              type="text"
              name="breed"
              value={formData.breed}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
              placeholder="Ej: Labrador"
            />
          </div>

          <div>
            <label htmlFor={`${formId}-genero`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Género *
            </label>
            <select
              id={`${formId}-genero`}
              name="gender"
              value={formData.gender}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
            >
              <option value="male">Macho</option>
              <option value="female">Hembra</option>
            </select>
            <FieldError testId="pet-error-gender" message={fieldErrors.gender} />
          </div>

          <div>
            <label htmlFor={`${formId}-fecha-de-nacimiento`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Fecha de nacimiento *
            </label>
            <input
              id={`${formId}-fecha-de-nacimiento`}
              type="date"
              name="dateOfBirth"
              required
              max={maxBirthDate}
              value={formData.dateOfBirth}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
            />
            <FieldError testId="pet-error-dateOfBirth" message={fieldErrors.dateOfBirth} />
          </div>

          <div>
            <label htmlFor={`${formId}-peso`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Peso
            </label>
            <div className="mt-1 flex rounded-md shadow-sm">
              <input
                id={`${formId}-peso`}
                type="number"
                name="weight"
                step="0.01"
                min="0.01"
                value={formData.weight}
                onChange={handleChange}
                className="block w-full rounded-l-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:border-green-500 focus:ring-green-500"
                placeholder="0.0"
              />
              <select
                name="weightUnit"
                aria-label="Unidad de peso"
                value={formData.weightUnit}
                onChange={handleChange}
                className="rounded-r-md border-l-0 border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-600 text-gray-500 dark:text-gray-300 focus:border-green-500 focus:ring-green-500"
              >
                {PET_WEIGHT_UNITS.map((unit) => (
                  <option key={unit} value={unit}>{unit}</option>
                ))}
              </select>
            </div>
            <FieldError testId="pet-error-weight" message={fieldErrors.weight ?? fieldErrors.weightUnit} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-numero-de-microchip`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Número de microchip
            </label>
            <input
              id={`${formId}-numero-de-microchip`}
              type="text"
              name="microchipNumber"
              value={formData.microchipNumber}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm focus:border-green-500 focus:ring-green-500"
              placeholder="Ej: 123456789012345"
            />
          </div>

          <div className="sm:col-span-2 empty:hidden">
            <LocationSelector
              value={formData.locationId}
              onChange={(locationId) => setFormData({ ...formData, locationId })}
              defaultToPrimary={true}
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center">
              <input
                id={`${formId}-esterilizado`}
                type="checkbox"
                name="isNeutered"
                checked={formData.isNeutered}
                onChange={handleChange}
                className="h-4 w-4 text-green-600 focus:ring-green-500 border-gray-300 dark:border-gray-600 rounded"
              />
              <label htmlFor={`${formId}-esterilizado`} className="ml-2 block text-sm text-gray-900 dark:text-gray-100">
                Está esterilizado/castrado
              </label>
            </div>
          </div>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 dark:border-red-700 bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-700 dark:text-red-300"
        >
          {submitError}
        </div>
      )}

      <div className="flex justify-end space-x-3">
        <button
          type="button"
          onClick={() => router.back()}
          className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
          data-testid="cancel-button"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="submit-pet-button"
        >
          {isSubmitting ? 'Registrando...' : 'Registrar Mascota'}
        </button>
      </div>
    </form>
  );
} 