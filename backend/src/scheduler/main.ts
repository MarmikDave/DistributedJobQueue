import { loadEnv } from '../config/env.loader';
// Load environment variables before bootstrapping
loadEnv();

import { NestFactory } from '@nestjs/core';
import { SchedulerModule } from './scheduler.module';
import { LeaderElectionService } from './leader-election.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(SchedulerModule);
  const leaderElection = app.get(LeaderElectionService);

  // Attempt to become leader and start the election loop
  await leaderElection.start();

  console.log(
    `Scheduler process bootstrapped successfully. Instance: ${leaderElection.getInstanceId()}`,
  );

  const handleShutdown = async (signal: string) => {
    console.log(`Received signal ${signal}. Shutting down scheduler...`);

    // Stop leadership election loop and release lock if held
    await leaderElection.stop();

    await app.close();
    console.log('Scheduler process shut down cleanly.');
    process.exit(0);
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error(`Scheduler bootstrap failure: ${err.message}`, err.stack);
  process.exit(1);
});
