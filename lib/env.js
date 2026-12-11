// Loads <project root>/.env no matter which working directory the process was started from.
// Without a .env file (Docker, CI) this is a no-op and the real environment is used.
import { config } from 'dotenv';
import { fromRoot } from './paths.js';

config({ path: fromRoot('.env'), quiet: true });
