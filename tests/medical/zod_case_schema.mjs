// Prints the JSON Schema of a browser-side Zod contract (used by tests/medical/test_case_contract.py):
// `node zod_case_schema.mjs` -> CaseSchema, `node zod_case_schema.mjs record` -> RecordSchema.
// Node >= 22.18 strips TypeScript types, so the contract module is imported as is.
import { z } from 'zod';
import { CaseSchema, RecordSchema } from '../../src/medical/schemas.ts';

const schemas = { case: CaseSchema, record: RecordSchema };
const schema = schemas[process.argv[2] ?? 'case'];
if (!schema) throw new Error(`unknown schema ${process.argv[2]}`);
process.stdout.write(JSON.stringify(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })));
