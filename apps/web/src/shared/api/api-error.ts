import axios from 'axios';
import type { ProblemDetails } from '../types/api.types';

export interface ApiErrorOptions {
  status: number;
  message: string;
  title?: string;
  detail?: string;
  code?: string;
  errors?: Record<string, string[]>;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly title?: string;
  public readonly detail?: string;
  public readonly code?: string;
  public readonly errors?: Record<string, string[]>;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status;
    this.title = options.title;
    this.detail = options.detail;
    this.code = options.code;
    this.errors = options.errors;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function extractProblemDetails(data: unknown): ProblemDetails | null {
  if (!isRecord(data)) {
    return null;
  }

  const problem: ProblemDetails = {};

  if (typeof data.type === 'string') problem.type = data.type;
  if (typeof data.title === 'string') problem.title = data.title;
  if (typeof data.status === 'number') problem.status = data.status;
  if (typeof data.detail === 'string') problem.detail = data.detail;
  if (typeof data.instance === 'string') problem.instance = data.instance;
  if (typeof data.code === 'string') problem.code = data.code;

  if (isRecord(data.errors)) {
    const normalizedErrors: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(data.errors)) {
      if (Array.isArray(value)) {
        normalizedErrors[key] = value.filter((item): item is string => typeof item === 'string');
      } else if (typeof value === 'string') {
        normalizedErrors[key] = [value];
      }
    }
    problem.errors = normalizedErrors;
  }

  return problem;
}

export function parseApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (axios.isAxiosError(error)) {
    const responseStatus = error.response?.status;
    const problem = extractProblemDetails(error.response?.data);
    const status = problem?.status ?? responseStatus ?? 0;

    const firstFieldError = problem?.errors
      ? Object.values(problem.errors).flat().find(Boolean)
      : undefined;

    const message =
      problem?.detail ||
      firstFieldError ||
      problem?.title ||
      (status === 0
        ? 'Não foi possível conectar ao servidor. Verifique sua conexão.'
        : 'Ocorreu um erro ao processar a solicitação.');

    return new ApiError({
      status,
      message,
      title: problem?.title,
      detail: problem?.detail,
      code: problem?.code,
      errors: problem?.errors,
    });
  }

  if (error instanceof Error) {
    return new ApiError({
      status: 0,
      message: error.message || 'Ocorreu um erro inesperado.',
    });
  }

  return new ApiError({
    status: 0,
    message: 'Ocorreu um erro inesperado.',
  });
}
