import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

describe('Metrics Endpoint (E2E)', () => {
  jest.setTimeout(30000);
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should expose /metrics endpoint and return Prometheus metrics format', async () => {
    const res = await request(app.getHttpServer())
      .get('/metrics')
      .expect(HttpStatus.OK);

    // Verify response headers or body format
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toContain('job_queue_depth');
    expect(res.text).toContain('jobs_processed_total');
    expect(res.text).toContain('job_processing_duration_ms');
    expect(res.text).toContain('worker_active_jobs');
    expect(res.text).toContain('dlq_depth');
    expect(res.text).toContain('redis_stream_length');
  });
});
