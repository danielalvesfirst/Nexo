import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { signIn } from '../app/session-store.ts';
import { NexoMark } from '../components/NexoMark.tsx';
import { Button, inputClass } from '../components/ui.tsx';
import { zodResolver } from '../lib/form.ts';

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Informe o e-mail.')
    .refine((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), 'Esse e-mail não parece certo.'),
  password: z.string().min(1, 'Informe a senha.'),
});
type Values = z.infer<typeof schema>;

export function LoginPage() {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await signIn(values.email.trim(), values.password);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Não foi possível entrar.');
    }
  });

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex items-center gap-3 text-ink">
          <NexoMark size={36} />
          <span className="font-serif text-3xl font-semibold tracking-tight">nexo</span>
        </div>
        <h1 className="text-2xl">Entrar</h1>
        <p className="mt-2 text-ink-2">
          Seus dados ficam neste aparelho e sincronizam com o seu servidor. Depois de entrar, o app funciona sem internet.
        </p>
        <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-5">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-semibold">
              E-mail
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              className={inputClass}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? 'email-erro' : undefined}
              {...register('email')}
            />
            {errors.email && (
              <p id="email-erro" className="mt-1.5 text-sm text-bad">
                {errors.email.message}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-semibold">
              Senha
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              className={inputClass}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'senha-erro' : undefined}
              {...register('password')}
            />
            {errors.password && (
              <p id="senha-erro" className="mt-1.5 text-sm text-bad">
                {errors.password.message}
              </p>
            )}
          </div>
          {serverError && (
            <p role="alert" className="text-sm text-bad">
              {serverError}
            </p>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Entrando…' : 'Entrar'}
          </Button>
        </form>
      </div>
    </main>
  );
}
