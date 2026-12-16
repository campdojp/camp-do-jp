export interface SafeJsonResult<T = Record<string, unknown>> {
  data: T | null;
  rawText: string;
}

export async function safeParseResponseJson<T = Record<string, unknown>>(
  res: Response,
): Promise<SafeJsonResult<T>> {
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return { data: null, rawText: '' };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return { data: null, rawText: '' };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return { data: parsed, rawText: trimmed };
  } catch {
    return { data: null, rawText: trimmed };
  }
}

export function extractErrorMessageFromResponse(
  status: number,
  data: unknown,
  rawText: string,
  fallbackMessage: string,
): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const errVal = (data as { error?: unknown }).error;
    if (typeof errVal === 'string' && errVal.trim()) {
      return errVal.trim();
    }
  }

  const trimmed = rawText.trim();
  if (trimmed && !trimmed.startsWith('<') && trimmed.length <= 220) {
    return `${trimmed} (HTTP ${status})`;
  }

  return `${fallbackMessage} (HTTP ${status})`;
}

export async function parseApiJson<T = Record<string, unknown>>(
  res: Response,
  fallbackErrorMessage: string,
): Promise<T> {
  const { data, rawText } = await safeParseResponseJson<T>(res);
  if (!res.ok) {
    throw new Error(
      extractErrorMessageFromResponse(res.status, data, rawText, fallbackErrorMessage),
    );
  }
  if (data === null) {
    throw new Error(
      `Resposta inválida do servidor ao processar JSON (HTTP ${res.status}).`,
    );
  }
  return data;
}
