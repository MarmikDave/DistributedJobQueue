import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { RetryDLQJobCommand } from '../commands/retry-dlq-job.command';

@Injectable()
export class DLQService {
  constructor(private readonly commandBus: CommandBus) {}

  async bulkRetry(
    tenantId: string,
    queueId: string,
    jobIds: string[],
    retriedBy = 'operator',
  ): Promise<{ requeuedCount: number }> {
    const batchSize = 50;
    for (let i = 0; i < jobIds.length; i += batchSize) {
      const chunk = jobIds.slice(i, i + batchSize);
      const promises = chunk.map((jobId) =>
        this.commandBus.execute(
          new RetryDLQJobCommand(tenantId, jobId, undefined, retriedBy),
        ),
      );
      await Promise.all(promises);
    }

    return { requeuedCount: jobIds.length };
  }
}
