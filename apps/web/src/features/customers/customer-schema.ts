import { z } from 'zod';
import { isValidBrazilianDocument } from '../../shared/utils/brazilian-document';
import { isValidBrazilianState } from '../../shared/utils/brazilian-states';

export const customerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Nome é obrigatório.')
    .max(150, 'Nome deve ter no máximo 150 caracteres.'),
  document: z
    .string()
    .trim()
    .min(1, 'CPF ou CNPJ é obrigatório.')
    .refine((value) => isValidBrazilianDocument(value), 'Informe um CPF ou CNPJ válido.'),
  email: z
    .string()
    .trim()
    .max(160, 'E-mail deve ter no máximo 160 caracteres.')
    .refine(
      (value) => value === '' || z.email().safeParse(value).success,
      'Informe um e-mail válido.',
    ),
  phone: z.string().trim().max(30, 'Telefone deve ter no máximo 30 caracteres.'),
  city: z.string().trim().max(100, 'Cidade deve ter no máximo 100 caracteres.'),
  state: z
    .string()
    .trim()
    .refine(
      (value) => (value === '' || isValidBrazilianState(value)) as boolean,
      'Selecione uma UF válida.',
    ),
});

export type CustomerFormValues = z.infer<typeof customerSchema>;
