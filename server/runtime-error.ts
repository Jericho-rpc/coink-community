/** Expected runtime errors can be returned to the user without exposing upstream details. */
export class RuntimeError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly retryAfterSeconds?: number) { super(message); }
}

/** An execution receipt determines whether retry means recovery or new work. */
export class ResearchRequestError extends RuntimeError {
  constructor(error: RuntimeError, readonly requestId: string, readonly requestStatus: string, readonly retryable: boolean) {
    super(error.status,error.code,error.message,error.retryAfterSeconds);
  }
}
