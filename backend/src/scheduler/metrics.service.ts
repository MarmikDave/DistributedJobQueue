import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { Gauge, register } from 'prom-client';
import * as http from 'http';

@Injectable()
export class MetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsService.name);
  private schedulerLagGauge!: Gauge<string>;
  private server: http.Server | null = null;

  onModuleInit() {
    // Clear register to avoid duplicate registrations in tests/reloads
    register.clear();

    this.schedulerLagGauge = new Gauge({
      name: 'scheduler_lag_jobs_total',
      help: 'Number of jobs ready for promotion but not yet promoted',
      labelNames: ['tenant', 'queue'],
    });

    const port = process.env.SCHEDULER_METRICS_PORT || '3002';
    this.server = http.createServer(async (req, res) => {
      if (req.url === '/metrics') {
        try {
          res.setHeader('Content-Type', register.contentType);
          res.end(await register.metrics());
        } catch (err: any) {
          res.statusCode = 500;
          res.end(err.message);
        }
      } else {
        res.statusCode = 404;
        res.end('Not Found');
      }
    });

    // Listen only if not in testing environment to avoid port conflicts
    if (process.env.NODE_ENV !== 'test') {
      this.server.listen(parseInt(port, 10), () => {
        this.logger.log(
          `Scheduler metrics server listening on port ${port} at /metrics`,
        );
      });
    }
  }

  onModuleDestroy() {
    if (this.server && this.server.listening) {
      this.server.close();
      this.logger.log('Scheduler metrics server stopped.');
    }
  }

  setSchedulerLag(count: number, tenant = 'all', queue = 'all'): void {
    if (this.schedulerLagGauge) {
      this.schedulerLagGauge.set({ tenant, queue }, count);
    }
  }
}
