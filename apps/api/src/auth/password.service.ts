import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Explicit OWASP-aligned Argon2id parameters sized for Railway container limits
 * (19 MiB memory per concurrent hash keeps 512 MB containers safe under burst traffic).
 */
export const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Precomputed dummy Argon2id hash matching ARGON2ID_OPTIONS exactly.
 * Used to equalize login timing on unknown emails, disabled accounts, and null
 * passwordHash values without generating a new hash per request.
 */
const DUMMY_ARGON2ID_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$NtGhruRPVNy1b+b9qf1DBA$NADN+bAxW4ekrONF8wV7sqPJ+BGVGuCO2/H6FRy8DoE';

@Injectable()
export class PasswordService {
  async hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, ARGON2ID_OPTIONS);
  }

  async verify(passwordHash: string, plainPassword: string): Promise<boolean> {
    try {
      return await argon2.verify(passwordHash, plainPassword);
    } catch {
      return false;
    }
  }

  /**
   * Performs a constant-parameter Argon2id verification against a precomputed
   * dummy hash to resist user-enumeration timing side-channels.
   */
  async verifyDummy(plainPassword: string): Promise<void> {
    await this.verify(DUMMY_ARGON2ID_HASH, plainPassword);
  }
}
