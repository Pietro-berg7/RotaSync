import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Informe seu e-mail.' })
    .trim()
    .min(1, 'Informe seu e-mail.')
    .email('Informe um e-mail válido.'),
  password: z
    .string({ required_error: 'Informe sua senha.' })
    .min(1, 'Informe sua senha.'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
