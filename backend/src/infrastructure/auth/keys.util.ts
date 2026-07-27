import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { Logger } from '@nestjs/common';

const logger = new Logger('KeysUtil');

export function getOrGenerateKeys(): { privateKey: string; publicKey: string } {
  // Support direct injection of secrets (e.g. injected via Vault/K8s Secrets as environment variables)
  if (process.env.JWT_PRIVATE_KEY && process.env.JWT_PUBLIC_KEY) {
    return {
      privateKey: process.env.JWT_PRIVATE_KEY.replace(/\\n/g, '\n'),
      publicKey: process.env.JWT_PUBLIC_KEY.replace(/\\n/g, '\n'),
    };
  }

  const privateKeyPath = path.resolve(
    process.cwd(),
    process.env.JWT_PRIVATE_KEY_PATH || './keys/private.pem',
  );
  const publicKeyPath = path.resolve(
    process.cwd(),
    process.env.JWT_PUBLIC_KEY_PATH || './keys/public.pem',
  );

  if (fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath)) {
    const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
    const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
    return { privateKey, publicKey };
  }

  logger.log(
    'JWT private/public keys not found. Generating fresh 2048-bit RSA key pair...',
  );

  // Ensure directories exist
  const privateDir = path.dirname(privateKeyPath);
  const publicDir = path.dirname(publicKeyPath);
  if (!fs.existsSync(privateDir)) {
    fs.mkdirSync(privateDir, { recursive: true });
  }
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // Generate 2048-bit key pair
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });

  fs.writeFileSync(privateKeyPath, privateKey, 'utf8');
  fs.writeFileSync(publicKeyPath, publicKey, 'utf8');

  logger.log(
    `Keys generated and saved:\n  Private: ${privateKeyPath}\n  Public: ${publicKeyPath}`,
  );

  return { privateKey, publicKey };
}
