import { QueueDepthUpdateEventHandler } from './websocket-event.handlers';
import { QueueDepthUpdateEvent } from '../../../modules/queues/events/queue-events';
import { WsEventPublisher } from '../ws-event-publisher';

describe('QueueDepthUpdateEventHandler', () => {
  let handler: QueueDepthUpdateEventHandler;
  let publisher: jest.Mocked<WsEventPublisher>;

  beforeEach(() => {
    publisher = { emit: jest.fn().mockResolvedValue(undefined) } as any;
    handler = new QueueDepthUpdateEventHandler(publisher);
  });

  it('should emit queue.depthUpdate with correct payload', async () => {
    const event = new QueueDepthUpdateEvent(
      'tenant-1',
      'queue-1',
      'my-queue',
      42,
    );
    await handler.handle(event);

    expect(publisher.emit).toHaveBeenCalledTimes(1);
    expect(publisher.emit).toHaveBeenCalledWith(
      'tenant-1',
      'queue.depthUpdate',
      {
        queueId: 'queue-1',
        queueName: 'my-queue',
        depth: 42,
        updatedAt: expect.any(String),
      },
    );
  });

  it('should emit depth of 0 when queue is empty', async () => {
    const event = new QueueDepthUpdateEvent(
      'tenant-1',
      'queue-1',
      'empty-queue',
      0,
    );
    await handler.handle(event);

    const [, , payload] = publisher.emit.mock.calls[0];
    expect(payload.depth).toBe(0);
  });
});
