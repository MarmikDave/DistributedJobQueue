import * as fs from 'fs';
import * as path from 'path';

export interface JwtConfig {
  privateKey: string;
  publicKey: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
}

export const getJwtConfig = (): JwtConfig => {
  const privateKeyPath =
    process.env.JWT_PRIVATE_KEY_PATH || './keys/private.pem';
  const publicKeyPath = process.env.JWT_PUBLIC_KEY_PATH || './keys/public.pem';

  const resolvePath = (p: string) =>
    path.isAbsolute(p) ? p : path.resolve(process.cwd(), p);

  let privateKey = '';
  let publicKey = '';

  try {
    privateKey = fs.readFileSync(resolvePath(privateKeyPath), 'utf8');
    publicKey = fs.readFileSync(resolvePath(publicKeyPath), 'utf8');
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') {
      // Allow fallback during local CLI setup or tests
      privateKey = 'local-dev-placeholder-private-key';
      publicKey = 'local-dev-placeholder-public-key';
    } else {
      throw new Error(
        `Critical: Failed to read JWT key files at ${privateKeyPath} / ${publicKeyPath}. Error: ${error.message}`,
      );
    }
  }

  return {
    privateKey,
    publicKey,
    accessTtlSeconds: parseInt(process.env.JWT_ACCESS_TTL_SECONDS || '900', 10),
    refreshTtlDays: parseInt(process.env.JWT_REFRESH_TTL_DAYS || '30', 10),
  };
};
