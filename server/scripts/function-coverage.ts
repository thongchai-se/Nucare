import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";

type FunctionSpot = { name: string; line: number };
type LineHits = Map<string, Map<number, number>>;

const root = resolve(__dirname, "..");
const toKey = (path: string) => path.replaceAll("\\", "/");

/** รวมจำนวนครั้งที่แต่ละบรรทัดถูกเรียกจากไฟล์ lcov หลายชุด */
export function readLineHits(contents: readonly string[]): LineHits {
  const hits: LineHits = new Map();
  for (const content of contents) {
    let lines = new Map<number, number>();
    for (const row of content.split(/\r?\n/)) {
      if (row.startsWith("SF:")) {
        const path = toKey(row.slice(3));
        const key = path.slice(path.lastIndexOf("src/"));
        lines = hits.get(key) ?? new Map<number, number>();
        hits.set(key, lines);
      } else if (row.startsWith("DA:")) {
        const [line, count] = row.slice(3).split(",").map(Number);
        lines.set(line, Math.max(lines.get(line) ?? 0, count));
      }
    }
  }
  return hits;
}

/** ฟังก์ชันที่มีชื่อทุกตัวในไฟล์ พร้อมบรรทัดของคำสั่งแรกในตัวฟังก์ชัน */
export function listNamedFunctions(source: string, fileName = "source.ts"): FunctionSpot[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const spots: FunctionSpot[] = [];
  const add = (name: string, body: ts.ConciseBody | undefined) => {
    if (!body) return;
    const first = ts.isBlock(body) ? body.statements[0] : body;
    if (first) spots.push({ name, line: file.getLineAndCharacterOfPosition(first.getStart(file)).line + 1 });
  };
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) add(node.name?.getText(file) ?? "default", node.body);
    else if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer
      && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
      add(node.name.getText(file), node.initializer.body);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return spots;
}

const listSources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name);
  if (entry.isDirectory()) return entry.name === "test-support" ? [] : listSources(path);
  return /\.ts$/.test(entry.name) && !/\.(test|d)\.ts$/.test(entry.name) ? [path] : [];
});

/**
 * รัน unit test ทั้งหมดในโปรเซสเดียวเพื่อเก็บบรรทัดที่ถูกเรียก คืนที่อยู่ไฟล์ lcov
 * ใช้ฐานข้อมูลที่ต่อไม่ได้โดยตั้งใจ ผลผ่านหรือไม่ผ่านให้ดูจาก npm run test:unit ซึ่งแยกโปรเซสต่อไฟล์
 */
function measureUnitTests(): string {
  const report = join(root, "coverage", "unit.lcov");
  mkdirSync(join(root, "coverage"), { recursive: true });
  const offline = "postgresql://x:x@127.0.0.1:1/none";
  const { error } = spawnSync(process.execPath, [
    "--import", "tsx", "--test", "--test-isolation=none", "--test-force-exit", "--experimental-test-coverage",
    "--test-coverage-include=src/**/*.ts", "--test-coverage-exclude=src/**/*.test.ts",
    "--test-reporter=lcov", `--test-reporter-destination=${report}`, "src/**/*.test.ts",
  ], { cwd: root, stdio: "ignore", env: { ...process.env, DATABASE_URL: offline, DIRECT_URL: offline } });
  if (error) throw error;
  return report;
}

/** สรุปว่าฟังก์ชันใดถูกทดสอบแล้ว ไฟล์ที่ไม่มีชุดทดสอบใดโหลดนับเป็นยังไม่ทดสอบทั้งไฟล์ */
function main(reports: string[]) {
  const hits = readLineHits(reports.map((path) => readFileSync(path, "utf8")));
  const files = listSources(join(root, "src")).map((path) => {
    const key = toKey(relative(root, path));
    const functions = listNamedFunctions(readFileSync(path, "utf8"), path);
    const missed = functions.filter(({ line }) => !(hits.get(key)?.get(line) ?? 0));
    return { key, total: functions.length, missed };
  });
  const total = files.reduce((sum, file) => sum + file.total, 0);
  const missed = files.reduce((sum, file) => sum + file.missed.length, 0);
  for (const file of files.filter((item) => item.missed.length).sort((a, b) => b.missed.length - a.missed.length)) {
    console.log(`${file.missed.length}/${file.total} ${file.key}: ${file.missed.map(({ name, line }) => `${name}:${line}`).join(", ")}`);
  }
  console.log(`ฟังก์ชันที่ถูกทดสอบ ${total - missed}/${total} (${(100 * (total - missed) / total).toFixed(1)}%)`);
}

if (require.main === module) {
  const reports = process.argv.slice(2);
  main(reports.length ? reports : [measureUnitTests()]);
}
