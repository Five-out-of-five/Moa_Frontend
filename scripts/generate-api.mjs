import { spawnSync } from "node:child_process";
import { join } from "node:path";

const swaggerUrl = process.env.BE_SWAGGER_URL?.trim() || "https://dev.moarang.kro.kr/v3/api-docs";
const cli = join(import.meta.dirname, "../node_modules/openapi-typescript/bin/cli.js");
const outputFile = join(import.meta.dirname, "../src/types/api.d.ts");
const result = spawnSync(process.execPath, [cli, swaggerUrl, "-o", outputFile], { stdio: "inherit" });

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
