import { hashPassword } from '@/lib/server/password';

const password = process.argv[2] ?? process.env.ADMIN_PASSWORD ?? '';

if (!password) {
  console.error('Password is required: pass it as an argument or set ADMIN_PASSWORD.');
  process.exit(1);
}

if (password.length < 8) {
  console.error('Password must be at least 8 characters long.');
  process.exit(1);
}

process.stdout.write(`${hashPassword(password)}\n`);
