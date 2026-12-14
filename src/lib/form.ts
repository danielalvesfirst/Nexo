import type { Resolver } from 'react-hook-form';
import type { z } from 'zod';

/** Liga um schema Zod ao React Hook Form (as mensagens do schema aparecem sob cada campo). */
export function zodResolver(schema: z.ZodType): Resolver<any> {
  return async (values) => {
    const result = schema.safeParse(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors } as never;
  };
}
