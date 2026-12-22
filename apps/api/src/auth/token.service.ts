import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

@Injectable()
export class TokenService {
  /**
   * Generates a cryptographically secure 256-bit opaque bearer token.
   */
  generateOpaqueToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /**
   * Computes a deterministic SHA-256 hex digest for storing in AuthSession.tokenHash.
   */
  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }
}
