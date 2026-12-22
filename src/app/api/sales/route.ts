import { NextResponse } from 'next/server';
import { getKindeServerSession } from '@kinde-oss/kinde-auth-nextjs/server';
import { createSale, getRecentSales, getSalesStats, SaleValidationError } from '../../../lib/sales';
import { SaleFormData } from '@/types';
import { parsePagination } from '../../../lib/security/validation-schemas';
import { findUserById } from '@/lib/db/queries/users';
import { staffAccessDeniedResponse } from '@/lib/staff-access';

export async function GET(request: Request) {
  try {
    const { getUser } = getKindeServerSession();
    const user = await getUser();

    if (!user?.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const userWithTenant = await findUserById(user.id);

    if (userWithTenant?.clinicAccess?.denied) {
      return staffAccessDeniedResponse();
    }
    
    if (!userWithTenant?.tenant) {
      return NextResponse.json({ error: 'Tenant no encontrado' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');
    const locationId = searchParams.get('locationId') || undefined;

    // Obtener estadísticas de ventas
    if (action === 'stats') {
      const stats = await getSalesStats(userWithTenant.tenant.id, locationId);
      return NextResponse.json(stats);
    }

    // SECURITY FIX: Use validated pagination with enforced limits
    const { limit } = parsePagination(searchParams);
    const sales = await getRecentSales(userWithTenant.tenant.id, limit, locationId);

    return NextResponse.json(sales);
  } catch (error) {
    console.error('Error en GET /api/sales:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { getUser } = getKindeServerSession();
    const user = await getUser();

    if (!user?.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const userWithTenant = await findUserById(user.id);

    if (userWithTenant?.clinicAccess?.denied) {
      return staffAccessDeniedResponse();
    }
    
    if (!userWithTenant?.tenant) {
      return NextResponse.json({ error: 'Tenant no encontrado' }, { status: 404 });
    }

    const saleData: SaleFormData = await request.json();

    // Validaciones básicas - customerId es opcional para ventas generales
    if (!saleData.items || saleData.items.length === 0) {
      return NextResponse.json(
        { error: 'Datos de venta incompletos' },
        { status: 400 }
      );
    }

    // Crear la venta
    const sale = await createSale(
      userWithTenant.tenant.id,
      user.id,
      saleData
    );

    return NextResponse.json(sale, { status: 201 });
  } catch (error) {
    // Errores que la clínica puede corregir (caja cerrada, stock insuficiente):
    // mensaje específico en español
    if (error instanceof SaleValidationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 400 }
      );
    }

    console.error('Error en POST /api/sales:', error);

    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 