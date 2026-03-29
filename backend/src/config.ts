import dotenv from "dotenv";
import path from "node:path";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  FRONTEND_ORIGIN: z.string().url().default("http://localhost:5173"),
  ADMIN_TOKEN: z.string().min(1).default("dev-admin-token"),
  ADMIN_SESSION_SECRET: z.string().optional(),
  EMPLOYEE_SESSION_SECRET: z.string().optional(),
  CEREBRAS_API_KEY: z.string().optional(),
  CEREBRAS_MODEL: z.string().default("llama3.1-8b"),
  LLM_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(90000),
  ADMIN_EMPLOYEE_NAME: z.string().min(1).default("Platform Admin"),
  ADMIN_EMPLOYEE_EMAIL: z.string().email().default("admin@company.local"),
  ADMIN_EMPLOYEE_DEPARTMENT: z.string().min(1).default("Leadership"),
  ADMIN_EMPLOYEE_POSITION: z.string().min(1).default("Administrator"),
  ADMIN_EMPLOYEE_TEAM: z.string().min(1).default("Executive Office"),
  ADMIN_EMPLOYEE_LOCATION: z.string().min(1).default("HQ"),
  DEEPGRAM_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default("qwen/qwen3-next-80b-a3b-instruct:free"),
  OPENROUTER_MODEL_FALLBACKS: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-pro")
});

const env = envSchema.parse(process.env);

export const config = {
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  frontendOrigin: env.FRONTEND_ORIGIN,
  adminToken: env.ADMIN_TOKEN,
  adminSessionSecret: env.ADMIN_SESSION_SECRET ?? env.EMPLOYEE_SESSION_SECRET ?? env.ADMIN_TOKEN,
  employeeSessionSecret: env.EMPLOYEE_SESSION_SECRET ?? env.ADMIN_TOKEN,
  cerebrasApiKey: env.CEREBRAS_API_KEY,
  cerebrasModel: env.CEREBRAS_MODEL,
  llmRequestTimeoutMs: env.LLM_REQUEST_TIMEOUT_MS,
  adminEmployee: {
    name: env.ADMIN_EMPLOYEE_NAME,
    email: env.ADMIN_EMPLOYEE_EMAIL,
    department: env.ADMIN_EMPLOYEE_DEPARTMENT,
    position: env.ADMIN_EMPLOYEE_POSITION,
    team: env.ADMIN_EMPLOYEE_TEAM,
    location: env.ADMIN_EMPLOYEE_LOCATION
  },
  deepgramApiKey: env.DEEPGRAM_API_KEY,
  openrouterApiKey: env.OPENROUTER_API_KEY,
  openrouterModel: env.OPENROUTER_MODEL,
  openrouterModelFallbacks: splitCommaSeparatedEnv(
    env.OPENROUTER_MODEL_FALLBACKS,
    ["openai/gpt-oss-120b:free", "qwen/qwen3-32b:free", "openrouter/free"]
  ),
  geminiApiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL,
  uploadsDir: path.join(process.cwd(), "uploads")
};

function splitCommaSeparatedEnv(value: string | undefined, fallback: string[]) {
  const normalized = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return normalized.length > 0 ? normalized : fallback;
}
