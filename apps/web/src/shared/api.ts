export class ApiError extends Error { constructor(readonly status: number, readonly code: string) { super(code.replaceAll('_', ' ')); } }
export async function api<T>(path: string, token: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!response.ok) {
    const data = await response.json().catch(() => ({ code: 'service_unavailable' })) as { code?: string };
    throw new ApiError(response.status, data.code ?? 'request_failed');
  }
  return response.json() as Promise<T>;
}
