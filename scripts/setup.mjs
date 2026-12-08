// KitchenPro setup: asks for your MongoDB URL and saves it in the root .env
// Usage:  npm run setup            (interactive)
//         npm run setup -- "mongodb+srv://user:pass@cluster.mongodb.net/kitchenpro"
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../', import.meta.url));
const envPath = root + '.env';
const examplePath = root + '.env.example';
const DB_NAME = 'kitchenpro';

function normalizeUri(input) {
  let uri = input.trim().replace(/^["']|["']$/g, '');
  if (!/^mongodb(\+srv)?:\/\//i.test(uri)) throw new Error('URL "mongodb://" ya "mongodb+srv://" se shuru hona chahiye.');
  const scheme = uri.slice(0, uri.indexOf('://') + 3);
  let rest = uri.slice(scheme.length);
  // Encode special characters in user/password automatically (split at the LAST "@").
  const at = rest.lastIndexOf('@');
  if (at > -1) {
    const userinfo = rest.slice(0, at);
    const colon = userinfo.indexOf(':');
    const enc = v => { try { return decodeURIComponent(v) !== v ? v : encodeURIComponent(v); } catch { return encodeURIComponent(v); } };
    const user = colon > -1 ? userinfo.slice(0, colon) : userinfo;
    const pass = colon > -1 ? userinfo.slice(colon + 1) : '';
    rest = enc(user) + (colon > -1 ? ':' + enc(pass) : '') + rest.slice(at);
  }
  if (rest.includes('<password>') || rest.includes('%3Cpassword%3E')) {
    throw new Error('URL mein abhi "<password>" likha hai. Usko apne asli Atlas password se badlo.');
  }
  // Make sure a database name is present: host[/db][?options]
  const q = rest.indexOf('?');
  const hostPart = q > -1 ? rest.slice(0, q) : rest;
  const query = q > -1 ? rest.slice(q) : '';
  const afterHost = hostPart.slice(hostPart.lastIndexOf('@') + 1);
  const slash = afterHost.indexOf('/');
  let base = hostPart;
  if (slash === -1 || afterHost.slice(slash + 1) === '') {
    base = hostPart.replace(/\/+$/, '') + '/' + DB_NAME;
  }
  return scheme + base + (query || (scheme.startsWith('mongodb+srv') ? '?retryWrites=true&w=majority' : ''));
}

const mask = uri => uri.replace(/\/\/([^:@/]+):[^@]*@/, '//$1:****@');

function setVar(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, () => line) : text.replace(/\s*$/, '\n') + line + '\n';
}

async function testConnection(uri) {
  try {
    const require = createRequire(root + 'apps/api/package.json');
    const mongoose = require('mongoose');
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
    await mongoose.disconnect();
    return { ok: true };
  } catch (error) {
    if (error?.code === 'MODULE_NOT_FOUND') return { skipped: true };
    return { ok: false, message: error?.message ?? String(error) };
  }
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log('\n=== KitchenPro setup ===\n');
let input = process.argv[2];
if (!input) {
  console.log('Apna MongoDB URL paste karo (Atlas: Connect -> Drivers).');
  console.log('Sirf Enter dabane par built-in local database use hoga (sirf testing ke liye).\n');
  input = await rl.question('MongoDB URL: ');
}

let uri;
if (!input.trim()) {
  uri = 'embedded';
  console.log('\nLocal built-in database select hua.');
} else {
  try { uri = normalizeUri(input); }
  catch (error) { console.error('\nGalat URL: ' + error.message); rl.close(); process.exit(1); }
  console.log('\nURL: ' + mask(uri));
  process.stdout.write('Connection test ho raha hai... ');
  const result = await testConnection(uri);
  if (result.skipped) console.log('skip (pehle "npm install" chalao to test bhi hoga).');
  else if (result.ok) console.log('connected!');
  else {
    console.log('FAIL');
    console.log('  ' + result.message);
    console.log('  Check karo: password sahi hai? Atlas -> Network Access mein 0.0.0.0/0 added hai?');
    const answer = (await rl.question('\nPhir bhi save karna hai? (y/N): ')).trim().toLowerCase();
    if (answer !== 'y') { rl.close(); process.exit(1); }
  }
}
rl.close();

if (!existsSync(envPath)) copyFileSync(examplePath, envPath);
let env = readFileSync(envPath, 'utf8');
env = setVar(env, 'MONGODB_URI', uri);
const secret = /^SESSION_SECRET=(.*)$/m.exec(env)?.[1] ?? '';
if (secret.length < 32 || secret.startsWith('replace-with')) env = setVar(env, 'SESSION_SECRET', randomBytes(48).toString('hex'));
writeFileSync(envPath, env);

console.log('\n.env update ho gaya (MONGODB_URI save ho gaya).');
console.log('\nLocal run:   npm install  &&  npm run dev');
if (uri !== 'embedded') {
  console.log('\nRender par deploy ke liye:');
  console.log('  Render -> apni service -> Environment -> Add Environment Variable');
  console.log('  Key:   MONGODB_URI');
  console.log('  Value: (apna asli URL paste karo; .env GitHub par push nahi hota)\n');
}
