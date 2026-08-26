import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import {
  loadSourceCatalog,
  projectRoot,
  serializeCatalogBundle,
  validateCatalog,
} from "../scripts/catalog-tools.mjs";

test("원본에서 복구한 데이터 개수와 ID가 유효하다", async () => {
  const catalog = await loadSourceCatalog();
  const validation = validateCatalog(catalog);

  assert.deepEqual(validation.errors, []);
  assert.ok(catalog.subjects.length >= 183);
  assert.ok(catalog.departments.length >= 7);
  assert.ok(catalog.subjects.filter((subject) => subject.details).length >= 48);
  assert.equal(new Set(catalog.subjects.map((subject) => subject.id)).size, catalog.subjects.length);
  assert.equal(
    new Set(catalog.departments.map((department) => department.id)).size,
    catalog.departments.length,
  );
  assert.ok(catalog.subjects.some((subject) => subject.id === "korean-001"));
  assert.ok(catalog.departments.some((department) => department.id === "mechanical-engineering"));
});

test("모든 학과의 과목 ID 참조가 실제 과목을 가리킨다", async () => {
  const catalog = await loadSourceCatalog();
  const subjectIds = new Set(catalog.subjects.map((subject) => subject.id));
  const references = catalog.departments.flatMap((department) =>
    department.electiveGroups.flatMap((group) => group.subjectIds),
  );

  assert.ok(references.length > 0);
  assert.deepEqual(
    references.filter((id) => !subjectIds.has(id)),
    [],
  );
});

test("새 학과 파일을 추가해도 검증과 테스트 기준이 확장된다", async () => {
  const catalog = structuredClone(await loadSourceCatalog());
  const addedDepartment = structuredClone(catalog.departments[0]);
  addedDepartment.id = "new-example-department";
  addedDepartment.name = "새 예시학과";
  catalog.departments.push(addedDepartment);

  assert.deepEqual(validateCatalog(catalog).errors, []);
  assert.equal(catalog.departments.length, 8);
});

test("잘못된 학과 배열 필드는 중단되지 않고 검증 오류로 안내한다", async () => {
  const catalog = structuredClone(await loadSourceCatalog());
  catalog.departments[0].electiveGroups[0].subjectIds = "mathematics-001";
  catalog.departments[0].electiveGroups[0].otherSubjects = null;

  const validation = validateCatalog(catalog);
  assert.ok(validation.errors.some((error) => error.includes("subjectIds: 배열이어야 합니다")));
  assert.ok(validation.errors.some((error) => error.includes("otherSubjects: 배열이어야 합니다")));
});

test("생성 번들은 최신 편집용 JSON과 정확히 일치한다", async () => {
  const bundle = await readFile(path.join(projectRoot, "assets", "js", "catalog.bundle.js"), "utf8");
  const sourceCatalog = await loadSourceCatalog();
  assert.equal(bundle, serializeCatalogBundle(sourceCatalog));

  const context = vm.createContext({ window: {} });
  vm.runInContext(bundle, context, { filename: "catalog.bundle.js" });

  assert.equal(context.window.__EXPLORER_DATA__.subjects.length, sourceCatalog.subjects.length);
  assert.equal(context.window.__EXPLORER_DATA__.departments.length, sourceCatalog.departments.length);
});

test("카탈로그 검색·필터·상세 기본값이 동작한다", async () => {
  const [bundle, catalogScript] = await Promise.all([
    readFile(path.join(projectRoot, "assets", "js", "catalog.bundle.js"), "utf8"),
    readFile(path.join(projectRoot, "assets", "js", "catalog.js"), "utf8"),
  ]);
  const context = vm.createContext({ URL, window: {} });
  vm.runInContext(bundle, context, { filename: "catalog.bundle.js" });
  vm.runInContext(catalogScript, context, { filename: "catalog.js" });

  const catalog = context.window.Explorer.createCatalog(context.window.__EXPLORER_DATA__);
  assert.ok(catalog.filterSubjects({ query: "인공지능" }).length >= 2);
  assert.equal(catalog.filterSubjects({ type: "공통대체" }).length, 2);
  assert.ok(catalog.filterDepartments("반도체").length >= 2);
  assert.equal(catalog.subjectPresentation("korean-003").hasRecoveredDetails, true);
  assert.equal(catalog.subjectPresentation("liberal-arts-010").hasRecoveredDetails, false);
  assert.equal(catalog.departmentPresentation("computer-engineering").name, "컴퓨터공학과");
});

test("HTML은 인라인 이벤트와 하드코딩된 데이터 개수를 사용하지 않는다", async () => {
  const html = await readFile(path.join(projectRoot, "index.html"), "utf8");
  assert.doesNotMatch(html, /\son(?:click|change|input|keydown)=/i);
  assert.doesNotMatch(html, /181개|183개|7개 학과/);
  assert.match(html, /assets\/js\/catalog\.bundle\.js/);
  assert.match(html, /assets\/css\/app\.css/);
});
