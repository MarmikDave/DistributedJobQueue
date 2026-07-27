import { loadEnv } from '../config/env.loader';
// Load environment variables before bootstrapping
loadEnv();

import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { WorkerRegistryService } from './worker-registry.service';
import { WorkerRunner } from './worker.runner';
import * as os from 'os';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const registry = app.get(WorkerRegistryService);
  const runner = app.get(WorkerRunner);

  const workerId = `${os.hostname()}-${process.pid}`;

  // 1. Register worker
  await registry.register(workerId);

  // 2. Start polling runner
  runner.start(workerId).catch((err) => {
    console.error(`Worker runner crashed: ${err.message}`, err.stack);
    process.exit(1);
  });

  console.log(`Worker process bootstrapped successfully. ID: ${workerId}`);

  // 3. Graceful shutdown handler
  const handleShutdown = async (signal: string) => {
    console.log(`Received signal ${signal}. Starting graceful shutdown...`);

    // Stop accepting new jobs
    await runner.drain();

    // Wait for in-flight jobs to complete
    await runner.waitForInFlight();

    // Deregister worker from database and Redis
    await registry.deregister(workerId);

    await app.close();
    console.log('Worker process shut down cleanly.');
    process.exit(0);
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error(`Bootstrap failure: ${err.message}`, err.stack);
  process.exit(1);
});
