import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().min(1).default('postgresql://balcao:balcao@localhost:5432/balcao'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  JWT_SECRET: z.string().min(1).default('dev-secret'),
  AI_MODE: z.enum(['fake', 'openai']).default('fake'),
  OPENAI_API_KEY: z.string().default(''),
  UPLOAD_DIR: z.string().min(1).default('/tmp/balcao/uploads'),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
})

export const env = schema.parse(process.env)
