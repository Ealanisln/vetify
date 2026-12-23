import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requirePermission } from '../../../../lib/auth';
import { 
  getCustomerById, 
  updateCustomer, 
  deleteCustomer, 
  createCustomerSchema 
} from '../../../../lib/customers';
import { z } from 'zod';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';

const updateCustomerSchema = createCustomerSchema.partial();

/**
 * Session of the request plus whether its role may read sales. The customer
 * file is open to roles with customers:read (position OTHER among them) that
 * have no sales permission: they get the customer without the purchases.
 */
async function requireAuthWithSalesAccess() {
  try {
    const { tenant } = await requirePermission('sales', 'read');
    return { tenant, canReadSales: true };
  } catch (error) {
    const lacksPermission =
      !isStaffAccessDeniedError(error) &&
      error instanceof Error &&
      error.message.startsWith("Access denied. You don't have permission");
    if (!lacksPermission) throw error;

    const { tenant } = await requireAuth();
    return { tenant, canReadSales: false };
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { tenant, canReadSales } = await requireAuthWithSalesAccess();
    const { id } = await params;
    const customer = await getCustomerById(id, tenant.id as string, {
      includeSales: canReadSales
    });
    
    if (!customer) {
      return NextResponse.json(
        { message: 'Cliente no encontrado' },
        { status: 404 }
      );
    }

    return NextResponse.json(customer);

  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error fetching customer:', error);
    return NextResponse.json(
      { message: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { tenant } = await requireAuth();
    const body = await request.json();
    const { id } = await params;
    
    const validatedData = updateCustomerSchema.parse(body);
    const customer = await updateCustomer(id, tenant.id as string, validatedData);
    
    return NextResponse.json(customer);

  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error updating customer:', error);
    
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { message: 'Datos inválidos', errors: error.errors },
        { status: 400 }
      );
    }

    if (error instanceof Error) {
      return NextResponse.json(
        { message: error.message },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { message: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { tenant } = await requireAuth();
    const { id } = await params;
    
    // Soft delete - archive the customer
    await deleteCustomer(id, tenant.id as string);
    
    return NextResponse.json({ message: 'Cliente archivado exitosamente' });

  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error archiving customer:', error);
    return NextResponse.json(
      { message: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 