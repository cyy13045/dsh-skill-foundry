export class AppError extends Error {
  constructor(code, message, { status = 400, details } = {}) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function asAppError(error) {
  if (error instanceof AppError) return error
  const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code) ? error.code : 'INTERNAL_ERROR'
  return new AppError(code, error?.message ? String(error.message) : 'Unexpected error.', {
    status: code === 'UNSAFE_PATH' ? 400 : 500,
  })
}
