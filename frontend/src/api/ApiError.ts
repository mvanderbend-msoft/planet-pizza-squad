export class ApiError extends Error {
  constructor(public status: number, public body: {
    error?: string;
    code?: string;
    details?: { formErrors: string[]; fieldErrors: { stars?: string[]; display_name?: string[]; comment?: string[] } };
  }) {
    super(`API ${status}: ${body.error ?? 'Request failed'}`);
  }
}
