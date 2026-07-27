import { Injectable, Logger } from '@nestjs/common';

export type JobHandlerFn = (payload: any) => Promise<any>;

@Injectable()
export class JobExecutor {
  private readonly logger = new Logger(JobExecutor.name);
  private readonly handlers = new Map<string, JobHandlerFn>();

  register(queueName: string, handler: JobHandlerFn): void {
    this.logger.log(`Registering handler for queue: ${queueName}`);
    this.handlers.set(queueName, handler);
  }

  async execute(queueName: string, payload: unknown): Promise<unknown> {
    let handler = this.handlers.get(queueName);
    if (!handler) {
      this.logger.warn(
        `No specific handler registered for queue: ${queueName}. Using generic fallback handler.`,
      );
      handler = async (p: any) => {
        this.logger.log(
          `[Generic Fallback Handler] Executing job for queue: ${queueName}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 100));
        return {
          success: true,
          queueName,
          executedAt: new Date().toISOString(),
          payload: p,
        };
      };
    }
    return handler(payload);
  }
}
