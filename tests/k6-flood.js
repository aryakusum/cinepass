import http from 'k6/http';
import { check } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 100 },
    { duration: '20s', target: 300 },
    { duration: '10s', target: 0 }
  ]
};

const BASE_URL = __ENV.TARGET_URL || 'http://127.0.0.1:3000';

export default function () {
  const res = http.get(`${BASE_URL}/api/movies`);
  check(res, {
    'status is 200': (r) => r.status === 200,
    'rate limited (429)': (r) => r.status === 429
  });
}
