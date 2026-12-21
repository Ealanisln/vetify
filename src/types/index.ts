import { prisma } from '../lib/prisma';
import type { ClinicAccess } from '../lib/staff-access';

// Pet Enum Types
export type PetSpecies = 'dog' | 'cat' | 'bird' | 'rabbit' | 'other';
export type PetGender = 'male' | 'female';
export type WeightUnit = 'kg' | 'lbs';

// Species display mapping for UI
export const PET_SPECIES_MAP: Record<PetSpecies, { label: string; icon: string }> = {
  dog: { label: 'Perro', icon: '🐕' },
  cat: { label: 'Gato', icon: '🐱' },
  bird: { label: 'Ave', icon: '🐦' },
  rabbit: { label: 'Conejo', icon: '🐰' },
  other: { label: 'Otro', icon: '🐾' }
};

// Gender display mapping for UI
export const PET_GENDER_MAP: Record<PetGender, string> = {
  male: 'Macho',
  female: 'Hembra'
};

export type UserWithTenant = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>> & {
  tenant: TenantWithPlan | null;
  /** Resolved by findOrCreateUser / findUserById together with the tenant. */
  clinicAccess?: ClinicAccess;
};

export type TenantWithPlan = NonNullable<Awaited<ReturnType<typeof prisma.tenant.findUnique>>> & {
  tenantSubscription: (NonNullable<Awaited<ReturnType<typeof prisma.tenantSubscription.findUnique>>> & {
    plan: NonNullable<Awaited<ReturnType<typeof prisma.plan.findUnique>>>;
  }) | null;
};

export type PetWithOwner = NonNullable<Awaited<ReturnType<typeof prisma.pet.findUnique>>> & {
  customer: NonNullable<Awaited<ReturnType<typeof prisma.customer.findUnique>>>;
  appointments: Awaited<ReturnType<typeof prisma.appointment.findMany>>;
  medicalHistories: Awaited<ReturnType<typeof prisma.medicalHistory.findMany>>;
};

export type AppointmentWithDetails = NonNullable<Awaited<ReturnType<typeof prisma.appointment.findUnique>>> & {
  pet: NonNullable<Awaited<ReturnType<typeof prisma.pet.findUnique>>> & {
    customer: NonNullable<Awaited<ReturnType<typeof prisma.customer.findUnique>>>;
  };
  customer: NonNullable<Awaited<ReturnType<typeof prisma.customer.findUnique>>>;
  user?: NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;
};

export type DashboardStats = {
  totalPets: number;
  totalAppointments: number;
  recentPets: PetWithOwner[];
  upcomingAppointments: AppointmentWithDetails[];
  /** IANA timezone the clinic's appointment times are shown in */
  timeZone: string;
  planLimits: {
    maxPets: number;
    maxUsers: number;
    storageGB: number;
  };
};

// Tipos para el módulo de ventas (POS)
export type SaleWithDetails = NonNullable<Awaited<ReturnType<typeof prisma.sale.findUnique>>> & {
  customer: NonNullable<Awaited<ReturnType<typeof prisma.customer.findUnique>>>;
  pet?: NonNullable<Awaited<ReturnType<typeof prisma.pet.findUnique>>>;
  items: (NonNullable<Awaited<ReturnType<typeof prisma.saleItem.findMany>>>[0] & {
    inventoryItem?: NonNullable<Awaited<ReturnType<typeof prisma.inventoryItem.findUnique>>>;
    service?: NonNullable<Awaited<ReturnType<typeof prisma.service.findUnique>>>;
  })[];
  payments: Awaited<ReturnType<typeof prisma.salePayment.findMany>>;
};

export type SaleItemForm = {
  type: 'product' | 'service';
  itemId?: string;
  serviceId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  total: number;
};

export type SaleFormData = {
  customerId: string;
  petId?: string;
  locationId?: string;
  items: SaleItemForm[];
  discount?: number;
  tax?: number;
  paymentMethod: string;
  amountPaid: number;
  notes?: string;
};

// Tipos para inventario
export type InventoryItemWithStock = NonNullable<Awaited<ReturnType<typeof prisma.inventoryItem.findUnique>>> & {
  movements?: Awaited<ReturnType<typeof prisma.inventoryMovement.findMany>>;
  _count?: {
    saleItems: number;
  };
};

export type InventoryFormData = {
  name: string;
  category: string;
  description?: string;
  activeCompound?: string;
  presentation?: string;
  measure?: string;
  brand?: string;
  quantity: number;
  minStock?: number;
  storageLocation?: string;
  locationId?: string;
  expirationDate?: string;
  cost?: number;
  price?: number;
  batchNumber?: string;
  specialNotes?: string;
};

// Tipos para historia clínica
export type MedicalHistoryWithDetails = NonNullable<Awaited<ReturnType<typeof prisma.medicalHistory.findUnique>>> & {
  staff?: { id: string; name: string } | null;
  pet: NonNullable<Awaited<ReturnType<typeof prisma.pet.findUnique>>> & {
    customer: NonNullable<Awaited<ReturnType<typeof prisma.customer.findUnique>>>;
  };
  medicalOrder?: NonNullable<Awaited<ReturnType<typeof prisma.medicalOrder.findUnique>>> & {
    prescriptions: (NonNullable<Awaited<ReturnType<typeof prisma.prescription.findMany>>>[0] & {
      product: NonNullable<Awaited<ReturnType<typeof prisma.inventoryItem.findUnique>>>;
    })[];
  };
};

export type MedicalHistoryFormData = {
  petId: string;
  /** Clinic wall-clock datetime; when omitted the visit is "now" */
  visitDate?: string;
  reasonForVisit: string;
  diagnosis?: string;
  treatment?: string;
  notes?: string;
  prescriptions?: {
    /** Inventory product; free-text prescriptions omit it and use productName */
    productId?: string;
    productName?: string;
    quantity: number;
    dosage?: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }[];
};

// Tipos de búsqueda para POS
export type CustomerSearchResult = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  pets: {
    id: string;
    name: string;
    species: string;
    breed: string;
  }[];
};

export type ProductSearchResult = {
  id: string;
  name: string;
  category: string;
  price?: number;
  quantity: number;
  type: 'product';
} | {
  id: string;
  name: string;
  category: string;
  price: number;
  duration?: number;
  type: 'service';
};

// Tipo común para servicios con categoría
export type ServiceWithCategory = NonNullable<Awaited<ReturnType<typeof prisma.service.findUnique>>> & {
  location?: {
    id: string;
    name: string;
  } | null;
}; 