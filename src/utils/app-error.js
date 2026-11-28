export class AppError extends Error {
  constructor(message, statusCode = 500, type = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.isOperational = true;
    this.type = type || (statusCode === 404 ? "NOT_FOUND" : (statusCode === 429 ? "RateLimitError" : "OperationalError"));

    Error.captureStackTrace(this, this.constructor);
  }
} 
