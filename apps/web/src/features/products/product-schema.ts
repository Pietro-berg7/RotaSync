import { z } from 'zod';

const baseProductFields = {
  sku: z
    .string()
    .trim()
    .min(1, 'SKU é obrigatório.')
    .max(40, 'SKU deve ter no máximo 40 caracteres.'),
  name: z
    .string()
    .trim()
    .min(1, 'Nome é obrigatório.')
    .max(150, 'Nome deve ter no máximo 150 caracteres.'),
  price: z
    .number({ error: 'Informe um preço válido.' })
    .finite('Informe um preço válido.')
    .gt(0, 'O preço deve ser maior que zero.'),
  isActive: z.boolean(),
};

export const createProductSchema = z.object({
  ...baseProductFields,
  stockQty: z
    .number({ error: 'Informe uma quantidade válida.' })
    .int('O estoque deve ser um número inteiro.')
    .min(0, 'O estoque não pode ser negativo.'),
});

export const updateProductSchema = z.object({
  ...baseProductFields,
});

export const stockAdjustmentSchema = z.object({
  delta: z
    .number({ error: 'Informe uma quantidade inteira válida.' })
    .int('A quantidade deve ser um número inteiro.')
    .refine((value) => value !== 0, 'O ajuste deve ser diferente de zero.'),
  reason: z
    .string()
    .trim()
    .min(1, 'Motivo é obrigatório.')
    .max(250, 'Motivo deve ter no máximo 250 caracteres.'),
});

export type CreateProductFormValues = z.infer<typeof createProductSchema>;
export type UpdateProductFormValues = z.infer<typeof updateProductSchema>;
export type StockAdjustmentFormValues = z.infer<typeof stockAdjustmentSchema>;
