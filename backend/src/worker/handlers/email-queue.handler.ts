import { JobHandlerFn } from '../job-executor';

export const emailQueueHandler: JobHandlerFn = async (payload: any) => {
  console.log(
    `[Email Queue Handler] Sending email to ${payload.to || 'unknown'} with subject: ${payload.subject || ''}`,
  );

  // Simulate standard processing network delay
  await new Promise((resolve) => setTimeout(resolve, 100));

  return {
    sentAt: new Date().toISOString(),
    to: payload.to,
    success: true,
  };
};
