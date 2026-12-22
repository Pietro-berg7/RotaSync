import axios from 'axios';

export interface ApiErrorOptions {
  status?: number;
  code?: string;
  isNetworkError?: boolean;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly isNetworkError: boolean;
  readonly cause?: unknown;

  constructor(message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.isNetworkError = options.isNetworkError ?? false;
    this.cause = options.cause;
  }
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.isNetworkError;
  }

  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return true;
    }

    const code = error.code;
    return code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ERR_NETWORK';
  }

  return false;
}

interface ProblemDetailsLike {
  detail?: unknown;
  title?: unknown;
  message?: unknown;
  errors?: unknown;
}

function extractValidationErrorsMessage(errors: unknown): string | null {
  if (!errors || typeof errors !== 'object') {
    return null;
  }

  if (Array.isArray(errors)) {
    const messages = errors
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string') {
          return (item as { message: string }).message.trim();
        }
        return '';
      })
      .filter((m) => m.length > 0);
    return messages.length > 0 ? messages.join('; ') : null;
  }

  const messages: string[] = [];
  for (const value of Object.values(errors as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string' && item.trim().length > 0) {
          messages.push(item.trim());
        }
      }
    } else if (typeof value === 'string' && value.trim().length > 0) {
      messages.push(value.trim());
    }
  }

  return messages.length > 0 ? messages.join('; ') : null;
}

export function extractErrorMessage(
  error: unknown,
  fallback = 'Ocorreu um erro inesperado.'
): string {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }

  if (axios.isAxiosError(error)) {
    if (isNetworkError(error)) {
      return 'Sem conexão com o servidor. Verifique sua internet.';
    }

    const data = error.response?.data as ProblemDetailsLike | string | undefined;
    if (typeof data === 'string' && data.trim().length > 0) {
      return data.trim();
    }

    if (data && typeof data === 'object') {
      const validationMsg = extractValidationErrorsMessage(data.errors);
      if (validationMsg) {
        return validationMsg;
      }

      if (typeof data.detail === 'string' && data.detail.trim().length > 0) {
        return data.detail.trim();
      }

      if (typeof data.message === 'string' && data.message.trim().length > 0) {
        return data.message.trim();
      }

      if (typeof data.title === 'string' && data.title.trim().length > 0) {
        return data.title.trim();
      }
    }

    if (typeof error.message === 'string' && error.message.trim().length > 0) {
      return error.message.trim();
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }

  return fallback;
}
