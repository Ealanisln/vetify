import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { requireActiveSubscriptionApi } from '../../../lib/auth';
import {
  SubscriptionRequiredError,
  subscriptionRequiredResponse,
} from '../../../lib/subscription/subscription-required-error';
import { createPet, createPetSchema, getPetsByTenant, PETS_ALLOWED_SORT_FIELDS, PET_FIELD_LABELS } from '../../../lib/pets';
import { spanishValidationError } from '@/lib/validations/spanish-errors';
import { validatePlanAction, PlanLimitError } from '../../../lib/plan-limits';
import { validateDateOfBirth } from '../../../lib/utils/date-validation';
import { parsePaginationParams, parseSortParams, createPaginatedResponse } from '../../../lib/pagination';
import { isStaffAccessDeniedError, staffAccessDeniedResponse } from '@/lib/staff-access';

export async function POST(request: NextRequest) {
  try {
    // Block access with an expired trial; the Api variant answers 403 instead of redirecting
    const { tenant } = await requireActiveSubscriptionApi();
    const body = await request.json();

    // Check plan limits before creating pet (also checks trial expiration now)
    await validatePlanAction(tenant.id, 'addPet');
    
    // Convert and validate dateOfBirth string to Date object if needed
    if (body.dateOfBirth && typeof body.dateOfBirth === 'string') {
      try {
        body.dateOfBirth = validateDateOfBirth(body.dateOfBirth);
      } catch (error) {
        const message = error instanceof Error ? error.message : PET_FIELD_LABELS.dateOfBirth.invalid;
        return NextResponse.json(
          { message, errors: [{ field: 'dateOfBirth', message }] },
          { status: 400 }
        );
      }
    }
    
    const validatedData = createPetSchema.parse(body);
    const pet = await createPet(tenant.id as string, validatedData);
    
    // NOTE: N8N integration temporarily disabled - focusing on core functionality
    /*
    // Get customer data for WhatsApp automation
    const customer = await prisma.customer.findUnique({
      where: { id: validatedData.customerId }
    });
    
    // 🚀 TRIGGER N8N WORKFLOW - The Magic Moment!
    if (customer?.phone) {
      try {
        const speciesInSpanish = {
          'dog': 'Perro',
          'cat': 'Gato',
          'bird': 'Ave',
          'rabbit': 'Conejo',
          'other': 'Mascota'
        }[pet?.species as string] || 'Mascota';

        await n8nService.triggerWorkflow('pet-registration', {
          petName: pet?.name as string,
          species: speciesInSpanish,
          ownerName: customer.name,
          ownerPhone: customer.phone,
          clinicName: tenant.name as string
        });

        return NextResponse.json({ 
          pet, 
          automationTriggered: true,
          message: 'Mascota registrada y WhatsApp enviado' 
        });
      } catch (n8nError) {
        console.error('N8N workflow error:', n8nError);
        // Continue without failing the pet creation
        return NextResponse.json({ 
          pet, 
          automationTriggered: false,
          message: 'Mascota registrada, pero falló el envío de WhatsApp' 
        });
      }
    }
    */

    return NextResponse.json({
      pet,
      message: 'Mascota registrada exitosamente'
    });

  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    if (error instanceof ZodError) {
      return NextResponse.json(spanishValidationError(error, PET_FIELD_LABELS), { status: 400 });
    }

    console.error('Error creating pet:', error);

    if (error instanceof SubscriptionRequiredError) {
      return subscriptionRequiredResponse();
    }
    
    // Handle plan limit errors with specific messaging
    if (error instanceof PlanLimitError) {
      return NextResponse.json(
        { 
          error: 'plan_limit_exceeded',
          message: error.message,
          limitType: error.limitType,
          current: error.current,
          limit: error.limit
        },
        { status: 403 }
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

export async function GET(request: NextRequest) {
  try {
    // Block access with an expired trial; the Api variant answers 403 instead of redirecting
    const { tenant } = await requireActiveSubscriptionApi();
    const { searchParams } = new URL(request.url);
    const locationId = searchParams.get('locationId') || undefined;

    // Parse pagination and sort params
    const paginationParams = parsePaginationParams(searchParams);
    const sortParams = parseSortParams(searchParams, PETS_ALLOWED_SORT_FIELDS);

    const search = searchParams.get('search')?.trim().slice(0, 100) || undefined;

    const result = await getPetsByTenant(
      tenant.id as string,
      locationId,
      paginationParams,
      sortParams,
      search
    );

    // Handle paginated response
    if ('pets' in result && 'total' in result) {
      const response = createPaginatedResponse(result.pets, result.total, paginationParams);
      return NextResponse.json({
        success: true,
        ...response
      });
    }

    // Backwards compatible response (shouldn't happen with pagination)
    return NextResponse.json(result);
  } catch (error) {
    if (isStaffAccessDeniedError(error)) return staffAccessDeniedResponse();
    console.error('Error fetching pets:', error);

    if (error instanceof SubscriptionRequiredError) {
      return subscriptionRequiredResponse();
    }

    return NextResponse.json(
      { message: 'Error interno del servidor' },
      { status: 500 }
    );
  }
} 