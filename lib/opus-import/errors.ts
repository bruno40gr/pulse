export class ImportValidationError extends Error {
  status: number
  code: string

  constructor(message: string, status = 422, code = 'invalid_import') {
    super(message)
    this.name = 'ImportValidationError'
    this.status = status
    this.code = code
  }
}

export class ImportRequestError extends Error {
  status: number
  code: string

  constructor(message: string, status = 400, code = 'invalid_request') {
    super(message)
    this.name = 'ImportRequestError'
    this.status = status
    this.code = code
  }
}
