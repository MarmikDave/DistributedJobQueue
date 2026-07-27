import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

describe('Health Endpoint (E2E)', () => {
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

  it('should expose /health endpoint and return success status', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .expect(HttpStatus.OK);

    expect(res.body.status).toBe('ok');
    expect(res.body.info).toBeDefined();
    expect(res.body.info.database).toBeDefined();
    expect(res.body.info.database.status).toBe('up');
    expect(res.body.info.redis).toBeDefined();
    expect(res.body.info.redis.status).toBe('up');
  });
});
