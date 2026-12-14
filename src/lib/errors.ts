/** Erro de entrada do usuário: a mensagem já vem pronta para ser mostrada na tela. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : 'Algo deu errado. Tente de novo.');
