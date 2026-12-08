import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';
import { __setFullMonthGrant } from '../services/coverageModel.js';

// Tests are HERMETIC: the coverage model defaults to the LEGACY behaviour (flag
// OFF) regardless of the developer's local .env (VITE_FULL_MONTH_GRANT). Tests
// that exercise the full-month-grant model opt in explicitly via
// __setFullMonthGrant(true). This pins every parity/legacy test to flag OFF so a
// local .env can never silently change what the suite asserts.
beforeEach(() => {
  __setFullMonthGrant(false);
});

// Cleanup after each test
afterEach(() => {
  cleanup();
  __setFullMonthGrant(null);
});
