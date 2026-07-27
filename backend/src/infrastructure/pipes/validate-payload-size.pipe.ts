import {
  Injectable,
  PipeTransform,
  PayloadTooLargeException,
} from '@nestjs/common';

@Injectable()
export class ValidatePayloadSizePipe implements PipeTransform {
  private readonly MAX_SIZE_BYTES = 1024 * 1024; // 1 MB

  transform(value: any): any {
    if (!value) return value;
    const serialized = JSON.stringify(value.payload ?? value);
    if (Buffer.byteLength(serialized, 'utf8') > this.MAX_SIZE_BYTES) {
      throw new PayloadTooLargeException({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Job payload must not exceed 1 MB.',
          statusCode: 413,
        },
      });
    }
    return value;
  }
}
