// Where the execution agent runs commands: on this computer, or in a Vercel Sandbox when the
// app is hosted on Vercel. Set EXECUTION_RUNNER to force one or the other.
import config from '../config.js';
import { localRunner } from './local.js';
import { sandboxRunner } from './sandbox.js';

export function runner() {
  const choice = config.executionRunner || (config.isVercel ? 'sandbox' : 'local');
  return choice === 'sandbox' ? sandboxRunner : localRunner;
}
