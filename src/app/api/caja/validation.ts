import { NextResponse } from 'next/server';
import { z, ZodError } from 'zod';

/** Largest amount a Decimal(10, 2) column can hold. */
const MAX_AMOUNT = 99_999_999.99;

const hasAtMostTwoDecimals = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/** A money amount sent as a JSON number, with the errors a person can act on. */
const amountSchema = (label: string) =>
  z
    .number({
      required_error: `${label} es requerido`,
      invalid_type_error: `${label} debe ser un número`
    })
    .finite(`${label} debe ser un número`)
    .max(MAX_AMOUNT, `${label} es demasiado grande`);

/** Opening or counted cash: zero is valid, a negative amount is not. */
export const nonNegativeAmountSchema = (label: string) =>
  amountSchema(label).min(0, `${label} no puede ser negativo`);

/** Cash movement: must move something, in whole cents. */
export const positiveAmountSchema = (label: string) =>
  amountSchema(label)
    .positive(`${label} debe ser mayor a cero`)
    .refine(hasAtMostTwoDecimals, `${label} no puede tener más de dos decimales`);

export const requiredIdSchema = (message: string) =>
  z.string({ required_error: message, invalid_type_error: message }).min(1, message);

/** Reads the JSON body; a body that is not JSON becomes a validation error. */
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ZodError([
      { code: 'custom', path: [], message: 'La solicitud no tiene un formato válido' }
    ]);
  }
}

/**
 * Maps a validation error to a 400 with the first problem found, in Spanish.
 * Returns null for any other error so the route keeps its own handling.
 */
export function validationErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof ZodError)) return null;

  return NextResponse.json(
    {
      error: error.issues[0]?.message || 'Los datos enviados no son válidos',
      code: 'VALIDATION_ERROR'
    },
    { status: 400 }
  );
}
