// Creates the first admin account (or another one) without the demo seed.
//
//   npm run create-admin -- --email owner@clinic.example --name "اسم المدير" --phone 0500000000
//
// The password is never a command-line argument (it would show in `ps` and shell history):
// it comes from ADMIN_PASSWORD, or is asked for on the terminal. At least 12 characters.
import 'dotenv/config';
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import Joi from 'joi';
import { User } from '../src/models/User.js';
import { audit } from '../src/infra/audit.js';
import { connect, describeUri, disconnect, fail, mongoUri, parseArgs, passwordProblem } from './lib/cli.js';

const argsSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
  name: Joi.string().trim().min(2).required(),
  phone: Joi.string().trim().min(9).required(),
}).unknown(true);

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    rl._writeToOutput = () => {}; // do not echo what is typed
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (!process.stdin.isTTY) fail('عيّن ADMIN_PASSWORD أو شغّل الأمر من طرفية تفاعلية.');
  const first = await askHidden('كلمة المرور: ');
  const second = await askHidden('أعد كتابة كلمة المرور: ');
  if (first !== second) fail('كلمتا المرور غير متطابقتين.');
  return first;
}

async function main() {
  const { error, value } = argsSchema.validate(parseArgs(process.argv.slice(2)));
  if (error) fail(`${error.details[0].message}\nالاستخدام: npm run create-admin -- --email <بريد> --name <اسم> --phone <هاتف>`);

  const password = await readPassword();
  const problem = passwordProblem(password);
  if (problem) fail(problem);

  const uri = mongoUri();
  await connect(uri);
  if (await User.exists({ email: value.email })) {
    await disconnect();
    fail(`يوجد حساب بالبريد ${value.email} مسبقاً.`);
  }

  const admin = await User.create({
    fullName: value.name,
    email: value.email,
    phone: value.phone,
    password: await bcrypt.hash(password, 12),
    roles: ['admin'],
  });
  await audit(null, 'user.admin_created', {
    actorRoles: ['cli'],
    subject: admin._id,
    subjectType: 'User',
    email: value.email,
    details: { via: 'scripts/create-admin.js' },
  });
  console.log(`✓ أُنشئ حساب المدير ${value.email} في ${describeUri(uri)}`);
  await disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
