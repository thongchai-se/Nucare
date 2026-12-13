import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const testEnvPath = path.join(__dirname, "../.env.test");

if (!fs.existsSync(testEnvPath)) {
  throw new Error(
    `Missing ${testEnvPath}. Copy .env.test.example to .env.test before running SQA tests.`
  );
}

const testEnv = dotenv.parse(fs.readFileSync(testEnvPath));
validateTestDatabaseEnvironment(testEnv);
Object.assign(process.env, testEnv);

export const assertTestDatabaseUrl = (): void => validateTestDatabaseEnvironment(process.env);
