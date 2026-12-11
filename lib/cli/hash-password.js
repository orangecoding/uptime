// `yarn hash-password`: asks for a password (twice, without echo) and prints the line for .env.
// Piped input works too: `printf '%s' "$PASSWORD" | yarn -s hash-password`.
import { stdin, stdout } from 'node:process';
import { hashPassword } from '../auth/password.js';

const MIN_LENGTH = 12;

/** Reads one line from the terminal without showing what is typed. */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    stdout.write(question);
    let input = '';
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(input);
          return;
        }
        if (char === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Cancelled'));
          return;
        }
        if (char === '\u007f' || char === '\b') input = input.slice(0, -1);
        else input += char;
      }
    };
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function readPiped() {
  let input = '';
  for await (const chunk of stdin) input += chunk;
  return input.replace(/\r?\n$/, '');
}

async function main() {
  let password;
  if (stdin.isTTY) {
    password = await promptHidden('Password: ');
    if ((await promptHidden('Repeat:   ')) !== password) {
      throw new Error('The passwords do not match');
    }
  } else {
    password = await readPiped();
  }
  if (password.length < MIN_LENGTH) {
    throw new Error(`Use at least ${MIN_LENGTH} characters`);
  }
  stdout.write(`AUTH_PASSWORD_HASH=${hashPassword(password)}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
});
