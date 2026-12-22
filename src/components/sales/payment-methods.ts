/**
 * Payment method labels shared by the point of sale and the sale detail.
 * Keys follow the PaymentMethod enum in prisma/schema.prisma.
 */
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  CREDIT_CARD: 'Tarjeta de crédito',
  DEBIT_CARD: 'Tarjeta de débito',
  BANK_TRANSFER: 'Transferencia',
  MOBILE_PAYMENT: 'Pago móvil',
  CHECK: 'Cheque',
  INSURANCE: 'Seguro',
  OTHER: 'Otro'
};

/** Methods offered at the point of sale. Only CASH needs an open drawer. */
export const POS_PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'BANK_TRANSFER'] as const;

export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];
