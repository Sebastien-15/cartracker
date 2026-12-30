const VIN_LIKE_PATTERN = /\b[A-HJ-NPR-Z0-9]{17}\b/giu;

/**
 * Redact VIN-like values and common credential patterns from provider/error text
 * before it is returned to clients or written to logs.
 */
export function sanitizeProviderMessage(message: string): string {
  const cleaned = message
    .replace(VIN_LIKE_PATTERN, "[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(
      /\b(api[_-]?key|token|secret|password|authorization)\s*([:=])\s*[^\s,;]+/gi,
      "$1$2[redacted]",
    )
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 500 ? `${cleaned.slice(0, 500)}...` : cleaned;
}
