const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  REQUIRED_INDEXES,
  REQUIRED_TABLES,
  inspectSchema,
  redactUrl,
  runPostgresPreflight,
  validatePostgresUrl,
} = require('../scripts/check-postgres-preflight');

(async () => {
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
  const schemaText = fs.readFileSync(schemaPath, 'utf8');
  const schema = inspectSchema(schemaText);

  assert.deepStrictEqual(schema.tables.filter((table) => table.present).map((table) => table.name), REQUIRED_TABLES);
  assert.deepStrictEqual(schema.indexes.filter((index) => index.present).map((index) => index.name), REQUIRED_INDEXES);

  const fileMode = await runPostgresPreflight({ mode: 'file', postgresUrl: '', schemaPath });
  assert.strictEqual(fileMode.ok, true);
  assert.strictEqual(fileMode.postgresUrl, '(empty)');

  const missingUrl = await runPostgresPreflight({ mode: 'postgres', postgresUrl: '', schemaPath });
  assert.strictEqual(missingUrl.ok, false);
  assert(missingUrl.errors.some((error) => error.includes('POSTGRES_URL')));

  const invalidUrl = validatePostgresUrl('mysql://user:pass@localhost:3306/db');
  assert.strictEqual(invalidUrl.ok, false);
  assert(invalidUrl.reason.includes('Unsupported Postgres URL protocol'));

  const redacted = redactUrl('postgresql://admin:supersecret@db.internal:5432/gigachort');
  assert(redacted.includes('***:***@db.internal'));
  assert(!redacted.includes('supersecret'));

  const weakPassword = await runPostgresPreflight({
    mode: 'postgres',
    postgresUrl: 'postgresql://gigachort:password@localhost:5432/gigachort',
    schemaPath,
  });
  assert.strictEqual(weakPassword.ok, true);
  assert(weakPassword.warnings.some((warning) => warning.includes('weak/default password')));

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-postgres-schema-'));
  const badSchemaPath = path.join(tempDir, 'schema.sql');
  fs.writeFileSync(badSchemaPath, 'CREATE TABLE jobs (id text primary key);\n');
  const badSchema = await runPostgresPreflight({ mode: 'file', postgresUrl: '', schemaPath: badSchemaPath });
  assert.strictEqual(badSchema.ok, false);
  assert(badSchema.errors.some((error) => error.includes('app_meta')));
  assert(badSchema.errors.some((error) => error.includes('idx_jobs_owner_created_at')));

  console.log('test-postgres-preflight: ok');
})();
