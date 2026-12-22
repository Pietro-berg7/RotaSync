import { z } from 'zod';

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Nome é obrigatório.')
  .max(120, 'Nome deve ter no máximo 120 caracteres.');

const emailSchema = z
  .string()
  .trim()
  .min(1, 'E-mail é obrigatório.')
  .max(160, 'E-mail deve ter no máximo 160 caracteres.')
  .refine((value) => z.email().safeParse(value).success, 'Informe um e-mail válido.');

export const createSellerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: z
    .string()
    .min(6, 'Senha deve ter pelo menos 6 caracteres.')
    .max(100, 'Senha deve ter no máximo 100 caracteres.'),
});

export const editSellerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  isActive: z.boolean(),
  password: z
    .string()
    .max(100, 'Senha deve ter no máximo 100 caracteres.')
    .refine(
      (value) => value === '' || value.length >= 6,
      'Senha deve ter pelo menos 6 caracteres.',
    ),
});

export type CreateSellerFormValues = z.infer<typeof createSellerSchema>;
export type EditSellerFormValues = z.infer<typeof editSellerSchema>;
