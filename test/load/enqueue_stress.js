import http from 'k6/http';
import { check } from 'k6';

// 1000 TPS constant arrival rate scenario
export const options = {
  scenarios: {
    enqueue_stress: {
      executor: 'constant-arrival-rate',
      rate: 1000, // 1000 iterations per second
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 100,
      maxVUs: 200,
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<50'], // 99% of requests should be below 50ms
    http_req_failed: ['rate<0.01'],   // Error rate should be less than 1%
  },
};

// Setup: runs once, registers tenant, registers user, logs in, creates a queue, and returns context
export function setup() {
  const baseUrl = __ENV.API_URL || 'http://localhost:3000';
  
  // Define random tenant/user info to prevent conflicts
  const rand = Math.floor(Math.random() * 100000);
  const email = `stress-owner-${rand}@example.com`;
  const password = 'Password123!';
  const tenantName = `Stress Tenant ${rand}`;
  const tenantSlug = `stress-tenant-${rand}`;
  const queueName = `stress-queue-${rand}`;

  // 1. Register Tenant/Owner User
  const regRes = http.post(`${baseUrl}/auth/register`, JSON.stringify({
    email,
    password,
    tenantName,
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
  
  check(regRes, { 'registered successfully': (r) => r.status === 201 });
  const { tenantId } = regRes.json();

  // 2. Login User
  const loginRes = http.post(`${baseUrl}/auth/login`, JSON.stringify({
    email,
    password,
    tenantSlug,
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
  
  check(loginRes, { 'logged in successfully': (r) => r.status === 200 });
  const { accessToken } = loginRes.json();

  // 3. Create a Queue
  const queueRes = http.post(`${baseUrl}/api/v1/queues`, JSON.stringify({
    name: queueName,
    maxConcurrency: 10,
    defaultPriority: 5,
    maxRetries: 3,
  }), {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'x-tenant-id': tenantId,
    },
  });

  check(queueRes, { 'queue created successfully': (r) => r.status === 201 });
  const { queueId } = queueRes.json();

  return {
    baseUrl,
    accessToken,
    tenantId,
    queueId,
    queueName,
  };
}

export default function (data) {
  const payload = JSON.stringify({
    payload: { task: 'perf_load_test', timestamp: Date.now() },
    priority: 5,
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${data.accessToken}`,
      'x-tenant-id': data.tenantId,
    },
  };

  const res = http.post(`${data.baseUrl}/api/v1/queues/${data.queueId}/jobs`, payload, params);

  check(res, {
    'status is 201': (r) => r.status === 201,
    'has job id': (r) => r.json().jobId !== undefined,
  });
}
