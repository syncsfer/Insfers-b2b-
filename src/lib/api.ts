/** Thrown for any reply that is not a success, with the server's own wording. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly database: boolean) {
    super(message);
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Lets a payment report finish even if the payer closes the tab.
    keepalive: method !== 'GET',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      data.error ?? 'Something went wrong. Please try again.', response.status, data.database !== false);
  }
  return data as T;
}
