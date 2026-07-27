import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

export interface EncryptedPayload {
  _isEncrypted: boolean;
  data: string;
  iv: string;
  authTag: string;
}

@Injectable()
export class EncryptionService {
  private readonly algorithm = 'aes-256-gcm';

  encrypt(payload: any, keyHex: string): EncryptedPayload {
    const iv = crypto.randomBytes(12);
    // Key must be exactly 32 bytes (64 hex characters)
    const key = Buffer.from(keyHex, 'hex');
    const cipher = crypto.createCipheriv(this.algorithm, key, iv);

    let encrypted = cipher.update(JSON.stringify(payload), 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag().toString('hex');

    return {
      _isEncrypted: true,
      data: encrypted,
      iv: iv.toString('hex'),
      authTag: authTag,
    };
  }

  decrypt(encryptedPayload: EncryptedPayload, keyHex: string): any {
    const { data, iv, authTag } = encryptedPayload;
    const ivBuf = Buffer.from(iv, 'hex');
    const keyBuf = Buffer.from(keyHex, 'hex');
    const authTagBuf = Buffer.from(authTag, 'hex');

    const decipher = crypto.createDecipheriv(this.algorithm, keyBuf, ivBuf);
    decipher.setAuthTag(authTagBuf);

    let decrypted = decipher.update(data, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return JSON.parse(decrypted);
  }
}
