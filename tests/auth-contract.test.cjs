/* eslint-disable @typescript-eslint/no-require-imports -- Node 내장 CJS 테스트에서 TS 서버 모듈을 격리해 실행한다. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function fixture({ env = {}, fetch: backend = async () => { throw Error("예상하지 않은 BE 요청"); }, incoming = {}, signupAccount = async () => ({ provider: "GOOGLE", displayName: "테스트" }), useAuthServer = false, document, moduleOverrides } = {}) {
  const values = new Map();
  const options = new Map();
  const jar = {
    get: (name) => values.has(name) ? { name, value: values.get(name) } : undefined,
    has: (name) => values.has(name),
    set: (name, value, setting) => { values.set(name, value); options.set(name, setting); },
    delete: (name) => { values.delete(name); options.delete(name); },
  };
  const modules = new Map();
  const headers = new Headers({ host: "localhost:3000", ...incoming });
  const redirect = (location) => { const error = new Error("NEXT_REDIRECT"); error.location = location; throw error; };
  const overrides = {
    "server-only": {},
    "next/headers": { cookies: async () => jar, headers: async () => headers },
    "next/navigation": { redirect, unstable_rethrow: (error) => { if (error.location) throw error; } },
    "next/cache": { revalidatePath: () => {} },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    ...(!useAuthServer && { "@/features/auth/server": { getSignupAccount: signupAccount } }),
    ...moduleOverrides,
  };
  function load(name, parent = path.join(process.cwd(), "src")) {
    if (name in overrides) return overrides[name];
    if (!name.startsWith(".") && !name.startsWith("@/")) return require(name);
    let file = name.startsWith("@/") ? path.join(process.cwd(), "src", name.slice(2)) : path.resolve(parent, name);
    if (!path.extname(file)) file += ".ts";
    if (!useAuthServer && file === path.join(process.cwd(), "src/features/auth/server.ts")) return overrides["@/features/auth/server"];
    if (modules.has(file)) return modules.get(file).exports;
    const record = { exports: {} };
    modules.set(file, record);
    const output = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    vm.runInNewContext(output, { module: record, exports: record.exports, require: (id) => load(id, path.dirname(file)), process: { env: { AUTH_USE_MOCK: "false", NODE_ENV: "test", ...env } }, fetch: backend, Headers, Request, Response, URL, URLSearchParams, FormData, Blob, File, Buffer, AbortController, AbortSignal, ReadableStream, TextEncoder, TextDecoder, crypto: globalThis.crypto, setTimeout, clearTimeout, document }, { filename: file });
    return record.exports;
  }
  return { load, jar, values, options };
}
const tokens = { accessToken: "fixture-access", accessTokenExpiresAt: "2040-01-01T00:00:00Z" };
function ok(data, cookie) { return Response.json({ success: true, data }, { headers: cookie ? { "Set-Cookie": cookie } : {} }); }
function expired() { return Response.json({ success: false, error: { code: "AUTH_ACCESS_TOKEN_EXPIRED", message: "액세스 토큰 만료" } }, { status: 401 }); }

test("랜딩 진입 링크는 실제 세션을 확인하고 만료 시 공개 페이지를 유지한다", async () => {
  const requests = [];
  const f = fixture({
    useAuthServer: true,
    env: { AUTH_ACCESS_TOKEN_COOKIE_NAME: "customAccess" },
    moduleOverrides: { "@/mocks/db": { accounts: [] } },
    fetch: async (url, init) => {
      const token = init.headers.get("Authorization");
      requests.push([new URL(url).pathname, token]);
      return token === "Bearer valid" ? ok({ accountId: 1 }) : expired();
    },
  });
  const { getLandingEntryHref } = f.load("@/features/auth/server");
  assert.equal(await getLandingEntryHref(), "/login");
  f.jar.set("customAccess", "valid");
  assert.equal(await getLandingEntryHref(), "/workspaces");
  f.jar.set("customAccess", "expired");
  f.jar.set("refreshToken", "refresh-fixture");
  assert.equal(await getLandingEntryHref(), "/login");
  assert.deepEqual(requests, [["/api/v1/accounts/me", "Bearer valid"], ["/api/v1/accounts/me", "Bearer expired"]]);
});

test("목 랜딩 진입 링크에는 유효한 목 로그인 쿠키가 필요하다", async () => {
  const f = fixture({
    useAuthServer: true,
    env: { AUTH_USE_MOCK: "true" },
    moduleOverrides: { "@/mocks/db": { accounts: [] } },
  });
  const { MOCK_ACCOUNT_COOKIE, MOCK_ACCOUNT_IDS } = f.load("@/features/auth/mock-session");
  const { getLandingEntryHref } = f.load("@/features/auth/server");
  assert.equal(await getLandingEntryHref(), "/login");
  f.jar.set(MOCK_ACCOUNT_COOKIE, String(MOCK_ACCOUNT_IDS.GOOGLE));
  assert.equal(await getLandingEntryHref(), "/workspaces");
  f.jar.set(MOCK_ACCOUNT_COOKIE, "999");
  assert.equal(await getLandingEntryHref(), "/login");
});

test("복귀 주소는 정규화 후에도 내부 경로만 허용한다", () => {
  const { getAuthReturnPath } = fixture().load("@/features/auth/return-path");
  assert.equal(getAuthReturnPath("/invite/fixture?mode=join#start"), "/invite/fixture?mode=join#start");
  for (const value of ["https://evil.invalid", "//evil.invalid", "/.//evil.invalid", "/%2e%2e//evil.invalid", "/\\evil.invalid", "/%5cevil.invalid", "/login", "/auth/callback", "/api/auth/session", "/a\nb"]) assert.equal(getAuthReturnPath(value), null);
});

test("초대 입력은 실서버 코드와 목 UUID를 받고 로그인 복귀 경로를 유지한다", () => {
  const { load } = fixture();
  const { getInviteReturnPath, isInviteToken } = load("@/features/room/management/invite-path");
  const { getAuthReturnPath } = load("@/features/auth/return-path");
  const origin = "https://moa.invalid";
  const live = "/invite/7621d74f446744a7ba1eda318cdd0a20";
  const mock = "/invite/7621d74f-4467-44a7-ba1e-da318cdd0a20";
  assert.equal(getInviteReturnPath(origin + live, origin), live);
  assert.equal(getInviteReturnPath(mock, origin), mock);
  assert.equal(getAuthReturnPath(getInviteReturnPath(live, origin)), live);
  for (const value of ["/invite/", "/invite/code/extra", "/invite/%2Fcode", "https://else.invalid" + live]) {
    assert.equal(getInviteReturnPath(value, origin), null);
  }
  assert.equal(isInviteToken("code\n"), false);
});

test("초대 조회는 쿠키가 없으면 로그인 링크를 표시하고 인증 401이면 초대 경로를 보존한다", async () => {
  const invitePath = "/invite/fixture?view=join";
  const f = fixture({
    env: { NEXT_PUBLIC_USE_MOCK: "false" },
    incoming: { "x-moa-request-path": invitePath },
    fetch: async (url) => {
      assert.equal(new URL(url).pathname, "/api/v1/accounts/me");
      return Response.json({ success: false, error: { code: "AUTH_INVALID_TOKEN", message: "세션 오류" } }, { status: 401 });
    },
  });
  const { getRoomInvite } = f.load("@/features/room/management/server");
  assert.equal((await getRoomInvite("fixture")).kind, "login");
  f.jar.set("accessToken", "fixture-access");
  await assert.rejects(getRoomInvite("fixture"), (error) => {
    const login = new URL(error.location, "https://moa.invalid");
    assert.equal(login.pathname, "/login");
    assert.equal(login.searchParams.get("returnPath"), invitePath);
    return true;
  });
});

test("새 refresh 쿠키의 Strict·Secure·유효기간을 유지하고 액세스 토큰은 httpOnly로 저장한다", async () => {
  const f = fixture({ env: { NODE_ENV: "production" } });
  await f.load("@/features/auth/cookie-session").storeAuthTokens(tokens, new Headers({ "Set-Cookie": "refreshToken=fixture-new; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800" }));
  assert.equal(f.values.get("refreshToken"), "fixture-new");
  assert.equal(f.options.get("refreshToken").sameSite, "strict");
  assert.equal(f.options.get("refreshToken").secure, true);
  assert.equal(f.options.get("refreshToken").maxAge, 604800);
  assert.equal(f.options.get("refreshToken").domain, undefined);
  assert.equal(f.options.get("accessToken").httpOnly, true);
  assert.equal(f.options.get("accessToken").secure, true);
});

test("만료된 액세스 토큰 응답은 저장하지 않는다", async () => {
  const f = fixture();
  await assert.rejects(f.load("@/features/auth/cookie-session").storeAuthTokens({ ...tokens, accessTokenExpiresAt: "2000-01-01T00:00:00Z" }, new Headers()));
  assert.equal(f.values.size, 0);
});

test("로그아웃의 refresh 삭제 쿠키 속성을 유지한다", async () => {
  const f = fixture();
  await f.load("@/features/auth/cookie-session").relayRefreshCookie(new Headers({ "Set-Cookie": "refreshToken=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" }));
  assert.equal(f.options.get("refreshToken").maxAge, 0);
  assert.equal(f.options.get("refreshToken").sameSite, "strict");
});

test("세션 BFF는 refresh 쿠키를 BE로 보내고 토큰을 응답 본문에 노출하지 않는다", async () => {
  let calls = 0;
  const f = fixture({ fetch: async (url, init) => {
    calls++;
    assert.equal(new URL(url).pathname, "/api/v1/auth/refresh");
    assert.equal(new Headers(init.headers).get("cookie"), "refreshToken=fixture-old");
    assert.equal(new Headers(init.headers).has("origin"), false);
    return ok(tokens, "refreshToken=fixture-new; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800");
  } });
  f.jar.set("refreshToken", "fixture-old");
  const response = await f.load("@/app/api/auth/session/route").POST(new Request("http://localhost:3000/api/auth/session", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "Content-Type": "application/json" }, body: JSON.stringify({ returnPath: "/invite/fixture" }) }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), JSON.stringify({ redirectTo: "/invite/fixture" }));
  assert.equal(f.values.get("refreshToken"), "fixture-new");
  assert.equal(calls, 1);
});

test("세션 BFF는 외부 Origin과 refresh 쿠키 누락을 차단한다", async () => {
  const f = fixture();
  const { POST } = f.load("@/app/api/auth/session/route");
  assert.equal((await POST(new Request("http://localhost:3000/api/auth/session", { method: "POST", headers: { host: "localhost:3000", origin: "https://evil.invalid" }, body: "{}" }))).status, 403);
  assert.equal((await POST(new Request("http://localhost:3000/api/auth/session", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000" }, body: "{}" }))).status, 401);
});

test("인증 만료는 refresh 후 Bearer를 교체해 원 요청을 한 번 재시도한다", async () => {
  const seen = [];
  const f = fixture({ fetch: async (url, init) => {
    const route = new URL(url).pathname;
    seen.push(route);
    if (route.endsWith("/refresh")) return ok(tokens, "refreshToken=fixture-new; Path=/; HttpOnly; SameSite=Strict");
    if (seen.length === 1) return expired();
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    assert.equal(init.body, JSON.stringify({ title: "재시도 본문" }));
    return ok({ saved: true });
  } });
  f.jar.set("accessToken", "fixture-expired"); f.jar.set("refreshToken", "fixture-old");
  const result = await f.load("@/lib/api").api("/api/v1/test-resource", { method: "POST", json: { title: "재시도 본문" }, allowAuthRefresh: true });
  assert.equal(result.saved, true);
  assert.deepEqual(seen, ["/api/v1/test-resource", "/api/v1/auth/refresh", "/api/v1/test-resource"]);
});

test("재시도도 만료되면 무한 refresh 없이 종료한다", async () => {
  let calls = 0;
  const f = fixture({ fetch: async (url) => { calls++; return new URL(url).pathname.endsWith("/refresh") ? ok(tokens) : expired(); } });
  f.jar.set("refreshToken", "fixture-old");
  await assert.rejects(f.load("@/lib/api").api("/api/v1/test-resource", { allowAuthRefresh: true }), (error) => error.code === "AUTH_ACCESS_TOKEN_EXPIRED");
  assert.equal(calls, 3);
});

test("서버 조회의 만료는 쿠키를 회전시키기 전에 callback 페이지로 넘긴다", async () => {
  let calls = 0;
  const f = fixture({ incoming: { "x-moa-request-path": "/workspaces/1?view=grid" }, fetch: async () => { calls++; return expired(); } });
  await assert.rejects(f.load("@/lib/api").api("/api/v1/test-resource"), (error) => error.location === "/auth/callback?reason=expired&returnPath=%2Fworkspaces%2F1%3Fview%3Dgrid");
  assert.equal(calls, 1);
});

test("공통 봉투가 아닌 CORS 오류도 ApiError로 안내한다", async () => {
  const f = fixture({ fetch: async () => new Response("Forbidden", { status: 403 }) });
  await assert.rejects(f.load("@/lib/api").api("/api/v1/auth/refresh"), (error) => error.status === 403 && error.code === "API_RESPONSE_INVALID");
});

test("가입 완료는 합의된 필드와 쿠키를 사용하고 복귀 경로를 유지한다", async () => {
  const f = fixture({ fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/auth/signup");
    assert.deepEqual(JSON.parse(init.body), { ticket: "fixture-ticket", name: "테스트", termsAgreed: true, privacyAgreed: true, ageConfirmed: true });
    return ok(tokens, "refreshToken=fixture-signup; Path=/; HttpOnly; SameSite=Strict");
  } });
  f.jar.set("moa_auth_return", "/invite/fixture");
  const form = new FormData(); form.set("name", "테스트"); form.set("terms", "on"); form.set("privacy", "on"); form.set("ageConfirmed", "on");
  await assert.rejects(f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, form), (error) => error.location === "/invite/fixture");
  assert.equal(f.values.get("refreshToken"), "fixture-signup");
  assert.equal(f.values.has("moa_auth_return"), false);
});

test("인증 목 모드에서는 세션 BFF가 BE를 호출하지 않는다", async () => {
  const f = fixture({ env: { AUTH_USE_MOCK: "true" } });
  const response = await f.load("@/app/api/auth/session/route").POST(new Request("http://localhost:3000/api/auth/session", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000" }, body: "{}" }));
  assert.equal(response.status, 400);
});

test("공통 오류의 traceId·추가 데이터·필드 오류를 보존한다", async () => {
  const f = fixture({ fetch: async () => Response.json({ success: false, error: { code: "AUTH_ACCOUNT_SUSPENDED", message: "정지된 계정입니다.", traceId: "fixture-trace", data: "2040-01-01T09:00:00+09:00", errors: [{ field: "name", reason: "이름 오류" }] } }, { status: 403 }) });
  await assert.rejects(f.load("@/lib/api").api("/api/v1/auth/refresh"), (error) => error.traceId === "fixture-trace" && error.data === "2040-01-01T09:00:00+09:00" && error.fields[0].field === "name");
});

const sessionRequest = () => new Request("http://localhost:3000/api/auth/session", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000" }, body: "{}" });

test("정지 오류는 403과 종료 시각을 보존하고 로그인으로 안내한다", async () => {
  const f = fixture({ fetch: async () => Response.json({ success: false, error: { code: "AUTH_ACCOUNT_SUSPENDED", message: "정지된 계정입니다.", traceId: "fixture-suspend", data: "2040-01-01T09:00:00+09:00" } }, { status: 403 }) });
  f.jar.set("refreshToken", "fixture-old");
  const response = await f.load("@/app/api/auth/session/route").POST(sessionRequest());
  const body = await response.json();
  assert.equal(response.status, 403);
  assert.equal(body.until, "2040-01-01T09:00:00+09:00");
  assert.equal(body.traceId, "fixture-suspend");
  assert.equal(new URL(body.redirectTo, "http://localhost:3000").searchParams.get("error"), "AUTH_ACCOUNT_SUSPENDED");
  assert.equal(f.jar.has("refreshToken"), false);
});

test("일시 장애는 503으로 유지하며 정상 refresh 쿠키를 지우지 않는다", async () => {
  const f = fixture({ fetch: async () => { throw new TypeError("fixture network failure"); } });
  f.jar.set("refreshToken", "fixture-old");
  const response = await f.load("@/app/api/auth/session/route").POST(sessionRequest());
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.redirectTo, undefined);
  assert.equal(f.values.get("refreshToken"), "fixture-old");
});

function signupForm(name = "테스트") { const form = new FormData(); form.set("name", name); form.set("terms", "on"); form.set("privacy", "on"); form.set("ageConfirmed", "on"); return form; }

test("연령 확인 없이 가입을 제출하면 가입 API를 호출하지 않는다", async () => {
  const f = fixture({ signupAccount: async () => assert.fail("가입 티켓을 조회하면 안 됩니다.") });
  const form = signupForm();
  form.delete("ageConfirmed");
  const result = await f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, form);
  assert.match(result.error, /만 14세/);
});

test("가입 API가 연령 확인을 거절하면 서버 문구를 가입 화면으로 반환한다", async () => {
  const message = "만 14세 이상만 가입할 수 있습니다.";
  const f = fixture({
    fetch: async () => Response.json({ success: false, error: { code: "AUTH_AGE_NOT_CONFIRMED", message } }, { status: 400 }),
  });
  const result = await f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, signupForm());
  assert.equal(result.error, message);
  assert.equal(f.values.has("accessToken"), false);
});

test("업무 생성은 선택한 스프린트와 백로그를 구분하고 종료 오류를 전달한다", async () => {
  const selected = [];
  const f = fixture({
    env: { NEXT_PUBLIC_USE_MOCK: "false" },
    fetch: async (url, init) => {
      assert.equal(new URL(url).pathname, "/api/v1/rooms/3/tasks");
      assert.equal(init.method, "POST");
      const { sprintId } = JSON.parse(init.body);
      selected.push(sprintId);
      if (sprintId === 7) {
        return Response.json({ success: false, error: { code: "SPRINT_NOT_IN_PROGRESS", message: "종료된 스프린트입니다." } }, { status: 409 });
      }
      return ok({ taskId: 1, sprintId, status: "TODO", dueDate: null });
    },
  });
  f.jar.set("accessToken", "fixture-access");
  const { createTaskAction } = f.load("@/features/task/actions");
  const input = { roomId: 3, title: "새 업무", description: "", priority: "NORMAL", assigneeAccountId: 1, dueDate: null };
  assert.equal((await createTaskAction({ ...input, sprintId: 9 })).task.sprintId, 9);
  assert.equal((await createTaskAction({ ...input, sprintId: null })).task.sprintId, null);
  assert.equal((await createTaskAction({ ...input, sprintId: 7 })).code, "SPRINT_NOT_IN_PROGRESS");
  assert.deepEqual(selected, [9, null, 7]);
});

test("이름의 서버 오류는 필드 오류와 traceId로 반환한다", async () => {
  const f = fixture({ fetch: async () => Response.json({ success: false, error: { code: "COMMON_INVALID_INPUT", message: "입력 오류", traceId: "fixture-name", errors: [{ field: "name", reason: "다른 이름을 입력해 주세요." }] } }, { status: 400 }) });
  const result = await f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, signupForm());
  assert.equal(result.nameError, "다른 이름을 입력해 주세요.");
  assert.equal(result.traceId, "fixture-name");
  assert.equal(result.error, undefined);
});

test("가입 티켓 조회 장애를 만료로 바꾸지 않는다", async () => {
  const f = fixture({ signupAccount: async () => { throw new Error("fixture offline"); } });
  const result = await f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, signupForm());
  assert(!result.error.includes("만료"));
  assert(result.error.includes("다시 시도"));
});

test("만료 티켓은 내부 복귀 경로를 보존해 로그인으로 보낸다", async () => {
  const f = fixture({ signupAccount: async () => null });
  await assert.rejects(f.load("@/features/auth/actions").completeMockSignupAction("expired", "/invite/fixture", {}, signupForm()), (error) => new URL(error.location, "http://localhost:3000").searchParams.get("error") === "AUTH_SIGNUP_TICKET_INVALID" && new URL(error.location, "http://localhost:3000").searchParams.get("returnPath") === "/invite/fixture");
});

test("명세 밖 문자와 영구 정지를 구분한다", async () => {
  const f = fixture();
  const result = await f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, signupForm("Иван"));
  assert(result.nameError);
  assert(f.load("@/features/auth/errors").getLoginErrorMessage("AUTH_ACCOUNT_SUSPENDED").includes("영구"));
});

test("프록시용 Server Action Origin은 운영 도메인만 추가로 허용한다", () => {
  const config = fixture().load("../next.config.ts").default;
  const { isCsrfOriginAllowed } = require("next/dist/server/app-render/csrf-protection");
  const allowed = config.experimental.serverActions.allowedOrigins;
  assert.equal(isCsrfOriginAllowed("moayo.site", allowed), true);
  assert.equal(isCsrfOriginAllowed("evil.invalid", allowed), false);
  assert.equal(isCsrfOriginAllowed("moayo.site.evil.invalid", allowed), false);
});

test("가입 제출 시 만료도 traceId를 보존해 로그인으로 이동한다", async () => {
  const f = fixture({ fetch: async () => Response.json({ success: false, error: { code: "AUTH_SIGNUP_TICKET_INVALID", message: "가입 정보가 만료됐어요.", traceId: "fixture-expired" } }, { status: 400 }) });
  await assert.rejects(f.load("@/features/auth/actions").completeMockSignupAction("fixture-ticket", undefined, {}, signupForm()), (error) => new URL(error.location, "http://localhost:3000").searchParams.get("traceId") === "fixture-expired");
});

test("API 재시도 중 정지되면 쿠키를 정리하고 종료 시각을 안내한다", async () => {
  const f = fixture({ fetch: async (url) => new URL(url).pathname.endsWith("/refresh") ? Response.json({ success: false, error: { code: "AUTH_ACCOUNT_SUSPENDED", message: "정지 계정", data: "2040-01-01T09:00:00+09:00", traceId: "fixture-refresh" } }, { status: 403 }) : expired() });
  f.jar.set("refreshToken", "fixture-old");
  await assert.rejects(f.load("@/lib/api").api("/api/v1/test-resource", { allowAuthRefresh: true }), (error) => new URL(error.location, "http://localhost:3000").searchParams.get("until") === "2040-01-01T09:00:00+09:00");
  assert.equal(f.jar.has("refreshToken"), false);
});

test("명시적 복귀 경로가 없으면 실제 계정의 마지막 방으로 이동한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/auth/refresh") return ok(tokens);
    assert.equal(path, "/api/v1/accounts/me");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    return ok({ lastRoomId: 12 });
  } });
  f.jar.set("refreshToken", "fixture-refresh");
  const response = await f.load("@/app/api/auth/session/route").POST(sessionRequest());
  assert.deepEqual(await response.json(), { redirectTo: "/workspaces/12" });
});

test("회원 탈퇴는 확인 문구를 JSON으로 보내고 refresh 삭제 쿠키를 보존한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/accounts/me");
    assert.equal(init.method, "DELETE");
    assert.deepEqual(JSON.parse(init.body), { confirmText: "탈퇴합니다" });
    return ok(null, "refreshToken=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0");
  } });
  f.jar.set("accessToken", "fixture-access");
  f.jar.set("refreshToken", "fixture-refresh");
  const input = new FormData();
  input.set("confirmText", "탈퇴합니다");
  await assert.rejects(f.load("@/features/account/actions").withdrawAccountAction({}, input), (error) => error.location === "/");
  assert.equal(f.values.has("accessToken"), false);
  assert.equal(f.options.get("refreshToken").maxAge, 0);
});

test("최초 프로필 건너뛰기는 빈 객체로 방 프로필을 갱신한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/accounts/me") return ok({ accountId: 12, name: "테스트", provider: "GOOGLE", email: "", role: "USER", toneMode: "OFF", createdAt: "2026-11-01" });
    if (path === "/api/v1/rooms/3") return ok({ roomId: 3, name: "테스트 방", myMembership: {}, needsProfileSetup: true });
    assert.equal(path, "/api/v1/rooms/3/members/me/profile");
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(init.body), {});
    return ok({ accountId: 12 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const input = new FormData();
  input.set("intent", "skip");
  await assert.rejects(f.load("@/features/room/first-profile/actions").completeFirstRoomProfileAction("3", {}, input), (error) => error.location === "/workspaces/3");
});

test("멤버 프로필 DM 생성은 API 오류를 반환하고 재시도 성공 시 대화 화면으로 이동한다", async () => {
  let attempts = 0;
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const pathname = new URL(url).pathname;
    if (pathname === "/api/v1/accounts/me") return ok({ accountId: 12, name: "테스트", provider: "GOOGLE", email: "", role: "USER", toneMode: "OFF", createdAt: "2026-11-01" });
    if (pathname === "/api/v1/rooms/3") return ok({ roomId: 3, name: "테스트 방", myMembership: {} });
    if (pathname === "/api/v1/rooms/3/members/15") return ok({ accountId: 15, canStartDirectMessage: true });
    assert.equal(pathname, "/api/v1/rooms/3/direct-channels");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { targetAccountId: 15 });
    if (++attempts === 1) return Response.json({
      success: false, error: { code: "DM_UNAVAILABLE", message: "대화를 시작할 수 없어요." },
    }, { status: 409 });
    return ok({ channelId: 27 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { startRoomMemberDmAction } = f.load("@/features/room/profile/member-actions");
  assert.equal((await startRoomMemberDmAction("3", "15")).error, "대화를 시작할 수 없어요.");
  await assert.rejects(startRoomMemberDmAction("3", "15"), (error) => error.location === "/workspaces/3/channels/27");
});

test("프로필 이름만 수정할 때 이미지와 역할 표시 키를 보내지 않는다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/accounts/me") return ok({ accountId: 12, name: "테스트", provider: "GOOGLE", email: "", role: "USER", toneMode: "OFF", createdAt: "2026-11-01" });
    if (path === "/api/v1/rooms/3") return ok({ roomId: 3, name: "테스트 방", myMembership: { nickname: "이전 이름", positionLabel: "디자인", profileImageUrl: "https://fixture.invalid/photo" } });
    assert.equal(path, "/api/v1/rooms/3/members/me/profile");
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(init.body), { nickname: "새 이름" });
    return ok({ accountId: 12 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const input = new FormData();
  input.set("nickname", "새 이름");
  assert.equal((await f.load("@/features/room/profile/actions").updateRoomProfileAction("3", {}, input)).success, true);
});

test("같은 방의 열린 멤버 목록과 상세는 MEMBER_UPDATED 수신 시 갱신한다", () => {
  const listeners = [];
  const views = [
    { eventTypes: ["MEMBER_UPDATED", "MEMBER_JOINED", "MEMBER_LEFT"], refreshes: 0 },
    { eventTypes: ["MEMBER_UPDATED", "MEMBER_LEFT"], refreshes: 0 },
  ];
  for (const view of views) {
    const { load } = fixture({ moduleOverrides: {
      react: { useEffect: (effect) => effect() },
      "next/navigation": { useRouter: () => ({ refresh: () => { view.refreshes++; } }) },
      "./RoomRealtimeProvider": { useRoomRealtime: () => ({ listen: (listener) => { listeners.push(listener); } }) },
    } });
    load("@/features/realtime/RoomDataRefresh.tsx").RoomDataRefresh({ eventTypes: view.eventTypes });
  }
  const { parseRoomEvent } = fixture().load("@/features/realtime/room-event");
  for (const type of ["MOOD_UPDATED", "MEMBER_UPDATED"]) {
    const event = parseRoomEvent(JSON.stringify({ type, actorAccountId: 12, payload: { accountId: 12, displayName: "새 이름" } }));
    for (const listener of listeners) listener(event);
    assert.deepEqual(views.map(({ refreshes }) => refreshes), type === "MEMBER_UPDATED" ? [1, 1] : [0, 0]);
  }
});

test("방 개설은 JSON multipart 파트를 보내고 서버가 반환한 방으로 이동한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).has("content-type"), false);
    const request = init.body.get("request");
    assert.equal(request.type, "application/json");
    assert.deepEqual(JSON.parse(await request.text()), { name: "연동 테스트", description: "" });
    assert.equal(init.body.has("image"), false);
    return ok({ roomId: 31 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const input = new FormData();
  input.set("name", "연동 테스트");
  await assert.rejects(f.load("@/features/room/management/actions").saveManagedRoomAction(null, {}, input), (error) => error.location === "/workspaces/31");
});

test("방 설명을 비우면 빈 문자열만 PATCH하고 기존 이미지를 유지한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms/3");
    if (!init.method) return ok({ roomId: 3, name: "테스트 방", description: "기존 설명", myMembership: { role: "OWNER" } });
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(init.body), { description: "" });
    return ok({ roomId: 3 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const input = new FormData();
  input.set("description", "");
  const result = await f.load("@/features/room/management/actions").saveManagedRoomAction(3, {}, input);
  assert.equal(result.success, true);
});

test("채팅 사이드바 목록은 활성 방의 채널 API를 사용한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/rooms") return ok([{ roomId: 3, name: "활성 방", status: "ACTIVE" }, { roomId: 4, name: "비활성 방", status: "INACTIVE" }]);
    assert.equal(path, "/api/v1/rooms/3/channels");
    return ok([{ channelId: 16, channelType: "PUBLIC", name: "일반" }, { channelId: 17, channelType: "DIRECT", peer: { accountId: 20, displayName: "모아" } }]);
  } });
  f.jar.set("accessToken", "fixture-access");
  const { listMyChannels, listMyDmThreads } = f.load("@/features/chat/server");
  const [channels, dms] = await Promise.all([listMyChannels(), listMyDmThreads()]);
  assert.equal(channels[0].id, 16);
  assert.equal(dms[0].roomId, 3);
  assert.equal(dms[0].accountId, 20);
});

test("대시보드 조회는 Bearer를 붙이고 레이아웃 버전과 위젯 좌표를 매핑한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms/3/dashboard");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    return ok({ layoutVersion: 7, widgets: [{ widgetId: 11, widgetType: "MOOD", x: 0, y: 1, w: 3, h: 4 }] });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { getDashboardSnapshot, usesMockDashboardEvents } = f.load("@/features/widget/server");
  const snapshot = await getDashboardSnapshot(3);
  assert.equal(usesMockDashboardEvents(), false);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), {
    revision: 7,
    widgets: [{ id: 11, roomId: 3, widgetType: "MOOD", x: 0, y: 1, width: 3, height: 4 }],
    editors: [],
  });
});

test("위젯 추가는 서버 최신 배치에서 빈자리를 계산한다", async () => {
  const mood = { widgetId: 11, widgetType: "MOOD", x: 0, y: 0, w: 3, h: 4 };
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    calls.push(new URL(url).pathname);
    if (!init.method) return ok({ layoutVersion: 7, widgets: [mood] });
    assert.equal(init.method, "POST");
    const placement = JSON.parse(init.body);
    assert.deepEqual(placement, { widgetType: "VOTE", x: 3, y: 0, w: 3, h: 3 });
    return ok({ layoutVersion: 8, widgets: [mood, { widgetId: 12, ...placement }] });
  } });
  f.jar.set("accessToken", "fixture-access");
  const result = await f.load("@/features/widget/actions").addWidgetAction(3, "VOTE");
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.revision, 8);
  assert.deepEqual(calls, ["/api/v1/rooms/3/dashboard", "/api/v1/rooms/3/dashboard/widgets"]);
});

test("위젯 구성 저장은 PATCH로 추가·제거 변경분만 보내고 서버 배치를 적용한다", async () => {
  const calls = [];
  const paths = [];
  const f = fixture({
    env: { NEXT_PUBLIC_USE_MOCK: "false" },
    moduleOverrides: { "next/cache": { revalidatePath: (path) => paths.push(path) } },
    fetch: async (url, init) => {
      calls.push([init.method, new URL(url).pathname, JSON.parse(init.body)]);
      return ok({ layoutVersion: 9, widgets: [{ widgetId: 12, widgetType: "MOOD", x: 0, y: 2, w: 3, h: 4 }] });
    },
  });
  const { changeWidgetTypesAction } = f.load("@/features/widget/actions");
  for (const types of [["MOOD", "MOOD"], ["MOOD", "UNKNOWN"], new Array(1)]) {
    assert.equal((await changeWidgetTypesAction(3, { add: types, remove: [] })).code, "COMMON_INVALID_INPUT");
  }
  assert.equal((await changeWidgetTypesAction(3, { add: ["MOOD"], remove: ["MOOD"] })).code, "COMMON_INVALID_INPUT");
  const result = await changeWidgetTypesAction(3, { add: ["VOTE", "PROGRESS"], remove: ["MEDIATION"] });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.revision, 9);
  assert.equal(result.snapshot.widgets[0].id, 12);
  assert.deepEqual(paths, ["/workspaces/3", "/workspaces/3/mediation", "/workspaces/3/boards/idea"]);
  const add = { add: ["VOTE"], remove: [] };
  const remove = { add: [], remove: ["PROGRESS"] };
  assert.equal((await changeWidgetTypesAction(3, add)).ok, true);
  assert.equal((await changeWidgetTypesAction(3, remove)).ok, true);
  assert.deepEqual(calls, [
    ["PATCH", "/api/v1/rooms/3/dashboard/widgets", { add: ["VOTE", "PROGRESS"], remove: ["MEDIATION"] }],
    ["PATCH", "/api/v1/rooms/3/dashboard/widgets", add],
    ["PATCH", "/api/v1/rooms/3/dashboard/widgets", remove],
  ]);
});

test("목 위젯 구성 저장은 유지 위젯과 다른 방을 보존하고 변경 버전을 한 번 올린다", async () => {
  const retained = { id: 1, roomId: 30, widgetType: "MOOD", x: 6, y: 0, width: 4, height: 4 };
  const roomWidgets = [
    retained,
    { id: 2, roomId: 30, widgetType: "MEDIATION", x: 0, y: 0, width: 3, height: 3 },
    { id: 3, roomId: 4, widgetType: "PROGRESS", x: 0, y: 0, width: 2, height: 2 },
  ];
  const ideaChanges = [];
  const f = fixture({
    moduleOverrides: {
      "@/features/idea/mock-board": { markIdeaChanged: (roomId) => ideaChanges.push(roomId) },
      "@/features/room/management/server": { getManagedRoom: async (roomId) => roomId === 30 ? {} : null },
      "@/mocks/db": { roomWidgets },
    },
  });
  const { changeWidgetTypesAction } = f.load("@/features/widget/actions");
  const { setMockEditing } = f.load("@/features/widget/mock-layout");
  setMockEditing(30, 1, "retained", 1);
  setMockEditing(30, 2, "removed", 2);

  const changes = { add: ["IDEA_BOARD", "VOTE"], remove: ["MEDIATION"] };
  assert.equal((await changeWidgetTypesAction(4, changes)).ok, false);
  const { snapshot } = await changeWidgetTypesAction(30, changes);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), {
    revision: 1,
    widgets: [
      retained,
      { id: 4, roomId: 30, widgetType: "IDEA_BOARD", x: 0, y: 0, width: 6, height: 5 },
      { id: 5, roomId: 30, widgetType: "VOTE", x: 6, y: 4, width: 3, height: 3 },
    ],
    editors: [{ widgetId: 1, sessionId: "retained" }],
  });
  assert.equal((await changeWidgetTypesAction(30, changes)).snapshot.revision, 1);
  const rejected = await changeWidgetTypesAction(30, { add: [], remove: ["MOOD", "IDEA_BOARD", "VOTE"] });
  assert.equal(rejected.code, "DASHBOARD_LAST_WIDGET");
  assert.deepEqual(rejected.snapshot, snapshot);
  assert.equal(roomWidgets.find((widget) => widget.roomId === 4).id, 3);
  assert.deepEqual(ideaChanges, [30]);
});

test("배치 충돌 시 오류 메시지와 최신 서버 스냅샷을 함께 반환한다", async () => {
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    calls.push(new URL(url).pathname);
    if (!init.method) return ok({ layoutVersion: 9, widgets: [{ widgetId: 11, widgetType: "MOOD", x: 2, y: 0, w: 3, h: 4 }] });
    assert.equal(init.method, "PUT");
    assert.deepEqual(JSON.parse(init.body), { widgets: [{ widgetId: 11, x: 0, y: 4, w: 3, h: 4 }] });
    return Response.json({ success: false, error: { code: "DASHBOARD_WIDGET_OVERLAP", message: "다른 위젯과 겹치는 위치입니다." } }, { status: 409 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const result = await f.load("@/features/widget/actions").saveWidgetPlacementAction(3, [
    { widgetId: 11, x: 0, y: 4, width: 3, height: 4 },
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.code, "DASHBOARD_WIDGET_OVERLAP");
  assert.equal(result.message, "다른 위젯과 겹치는 위치입니다.");
  assert.equal(result.snapshot.revision, 9);
  assert.deepEqual(calls, ["/api/v1/rooms/3/dashboard/layout", "/api/v1/rooms/3/dashboard"]);
});

test("위젯 맞바꾸기는 두 위젯의 최종 배치를 PUT 한 번으로 저장한다", async () => {
  const calls = [];
  const widgets = [
    { widgetId: 11, widgetType: "MOOD", x: 3, y: 0, w: 3, h: 4 },
    { widgetId: 12, widgetType: "VOTE", x: 0, y: 0, w: 3, h: 3 },
  ];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    calls.push([init.method, new URL(url).pathname]);
    assert.deepEqual(JSON.parse(init.body), {
      widgets: [
        { widgetId: 11, x: 3, y: 0, w: 3, h: 4 },
        { widgetId: 12, x: 0, y: 0, w: 3, h: 3 },
      ],
    });
    return ok({ layoutVersion: 10, widgets });
  } });
  f.jar.set("accessToken", "fixture-access");
  const result = await f.load("@/features/widget/actions").saveWidgetPlacementAction(
    3,
    widgets.map(({ widgetId, x, y, w, h }) => ({ widgetId, x, y, width: w, height: h })),
  );
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.revision, 10);
  assert.deepEqual(result.snapshot.widgets.map(({ id, x, y }) => [id, x, y]), [[11, 3, 0], [12, 0, 0]]);
  assert.deepEqual(calls, [["PUT", "/api/v1/rooms/3/dashboard/layout"]]);
});

test("위젯 제거와 레이아웃 초기화는 서버가 반환한 새 ID를 사용한다", async () => {
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    calls.push([init.method, new URL(url).pathname]);
    assert.equal(init.body, undefined);
    const widgetId = init.method === "DELETE" ? 11 : 21;
    return ok({ layoutVersion: widgetId, widgets: [{ widgetId, widgetType: "MOOD", x: 0, y: 0, w: 3, h: 4 }] });
  } });
  f.jar.set("accessToken", "fixture-access");
  const actions = f.load("@/features/widget/actions");
  assert.equal((await actions.removeWidgetAction(3, 12)).snapshot.widgets[0].id, 11);
  assert.equal((await actions.resetWidgetLayoutAction(3)).snapshot.widgets[0].id, 21);
  assert.deepEqual(calls, [["DELETE", "/api/v1/rooms/3/dashboard/widgets/12"], ["POST", "/api/v1/rooms/3/dashboard/reset"]]);
});

test("방 파일 표시와 목 필터는 MIME과 무관하게 대소문자를 구분하지 않는 확장자로 분류한다", () => {
  const { fileType, matchesFileType } = fixture().load("@/features/room-files/model");
  const examples = [
    ["회의록.TXT", "text/plain", "DOCUMENT"],
    ["첨부.ZIP", "application/zip", "ARCHIVE"],
    ["사진.JPEG", "application/octet-stream", "IMAGE"],
    ["사진.svg", "image/svg+xml", "OTHER"],
  ];
  for (const [originalName, mimeType, expected] of examples) {
    const file = { fileId: 1, originalName, mimeType };
    assert.equal(fileType(file), expected);
    assert.equal(matchesFileType(file, ""), true);
    for (const filter of ["DOCUMENT", "ARCHIVE", "IMAGE"]) {
      assert.equal(matchesFileType(file, filter), filter === expected);
    }
  }
});

test("다운로드는 매번 새 서명 URL을 발급받아 302로 이동한다", async () => {
  let calls = 0;
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname + new URL(url).search, "/api/v1/rooms/3/files/41/download-url");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    return ok({ url: "https://storage.example/meeting.pdf?signature=" + ++calls });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { downloadRoomFile } = f.load("@/features/room-files/server");
  for (const signature of [1, 2]) {
    const response = await downloadRoomFile("3", "41");
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("location"), "https://storage.example/meeting.pdf?signature=" + signature);
  }
});

test("활성 공지 배너는 활성 목록의 종료 시각을 사용한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url) => {
    assert.equal(new URL(url).pathname + new URL(url).search, "/api/v1/notices/active");
    return ok({
      banner: { noticeId: 9, noticeType: "URGENT", title: "긴급 점검" },
      notices: [{ noticeId: 9, noticeType: "URGENT", displayEndsAt: "2040-01-01T00:00:00Z" }],
    });
  } });
  f.jar.set("accessToken", "fixture-access");
  const result = await f.load("@/features/notice/server").getNoticeBanner();
  assert.equal(result.banner.noticeId, 9);
  assert.equal(result.refreshAt, Date.parse("2040-01-01T00:00:00Z"));
});

test("유효한 종료 시각이 없는 긴급 공지는 유효한 점검 공지로 대체한다", async () => {
  const maintenance = { noticeId: 10, noticeType: "MAINTENANCE", displayEndsAt: "2040-01-01T00:00:00Z" };
  const urgent = { noticeId: 9, noticeType: "URGENT", title: "긴급 공지" };
  let notices;
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async () => ok({ banner: urgent, notices }) });
  const { getNoticeBanner } = f.load("@/features/notice/server");
  for (const urgentItem of [null, urgent, { ...urgent, displayEndsAt: "invalid" }, { ...urgent, displayEndsAt: "2000-01-01T00:00:00Z" }]) {
    notices = urgentItem ? [urgentItem, maintenance] : [maintenance];
    const result = await getNoticeBanner();
    assert.equal(result.banner.noticeId, 10);
    assert.equal(result.refreshAt, Date.parse(maintenance.displayEndsAt));
  }
  notices = [urgent, { ...maintenance, displayEndsAt: "invalid" }];
  const result = await getNoticeBanner();
  assert.equal(result.banner, undefined);
  assert.equal(result.refreshAt, null);
});

test("댓글과 메시지 신고는 명세 필드만 제출하고 서버의 중복 오류를 반환한다", async () => {
  const targets = ["COMMENT", "MESSAGE"];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname + new URL(url).search, "/api/v1/reports");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { targetId: 41, targetType: targets.shift(), reason: "ABUSE" });
    return Response.json({ success: false, error: { code: "REPORT_DUPLICATED", message: "이미 신고한 내용입니다." } }, { status: 409 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { submitReportAction } = f.load("@/features/report/actions");
  for (const targetType of ["COMMENT", "MESSAGE"]) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ roomId: "3", targetId: "41", targetType, reason: "ABUSE" })) form.set(key, value);
    assert.equal((await submitReportAction({}, form)).error, "이미 신고한 내용입니다.");
  }
});

test("허용되지 않은 첨부 확장자와 20MB 초과 파일은 백엔드 호출 전에 막는다", async () => {
  const f = fixture();
  const { uploadRoomFile } = f.load("@/features/room-files/upload-server");
  await assert.rejects(uploadRoomFile(3, "CARD_ATTACHMENT", new File(["content"], "sample.exe")), { code: "FILE_TYPE_NOT_ALLOWED" });
  await assert.rejects(uploadRoomFile(3, "CHAT_ATTACHMENT", new File([new Uint8Array(20 * 1024 ** 2 + 1)], "sample.pdf")), { code: "FILE_SIZE_EXCEEDED" });
});

test("팀 상태는 선택한 기간의 오늘 현황과 날짜별 평균을 한 요청으로 조회한다", async () => {
  const queries = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const target = new URL(url);
    assert.equal(target.pathname, "/api/v1/rooms/3/moods");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    const period = target.searchParams.get("period");
    queries.push(period);
    const length = period === "DAYS_30" ? 30 : 7;
    return ok({
      distribution: { VERY_GOOD: 1, NORMAL: 1 },
      members: [{ accountId: 7, displayName: "모아", profileImageUrl: null, mood: null, comment: null }],
      trend: Array.from({ length }, (_, index) => ({
        date: "2026-11-" + String(index + 1).padStart(2, "0"),
        counts: index === 1 ? { VERY_GOOD: 1, NORMAL: 1 } : {},
      })),
    });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { getTeamMood } = f.load("@/features/mood/server");
  for (const period of [7, 30]) {
    const data = await getTeamMood(3, period);
    assert.equal(data.distribution.VERY_GOOD, 1);
    assert.equal(data.members[0].mood, null);
    assert.equal(data.trend.length, period);
    assert.equal(data.trend[0].average, null);
    assert.equal(data.trend[1].average, 4);
  }
  assert.deepEqual(queries, ["DAYS_7", "DAYS_30"]);
});

test("같은 방의 상태값 위젯과 상세는 MOOD_UPDATED를 수신하면 다시 조회한다", () => {
  const listeners = [];
  const views = [
    { refreshOnConnect: false, refreshes: 0 },
    { refreshOnConnect: undefined, refreshes: 0 },
  ];
  for (const view of views) {
    const { load } = fixture({ moduleOverrides: {
      react: { useEffect: (effect) => effect() },
      "next/navigation": { useRouter: () => ({ refresh: () => { view.refreshes++; } }) },
      "./RoomRealtimeProvider": {
        useRoomRealtime: () => ({ connectionGeneration: 1, listen: (listener) => { listeners.push(listener); } }),
      },
    } });
    load("@/features/realtime/RoomEventRefresh.tsx").RoomEventRefresh({
      eventType: "MOOD_UPDATED", refreshOnConnect: view.refreshOnConnect,
    });
  }
  const { parseRoomEvent } = fixture().load("@/features/realtime/room-event");
  assert.deepEqual(views.map(({ refreshes }) => refreshes), [0, 1]);
  for (const type of ["MEMBER_UPDATED", "MOOD_UPDATED"]) {
    const event = parseRoomEvent(JSON.stringify({ type, actorAccountId: 12, payload: { mood: "GOOD", comment: "한마디" } }));
    for (const listener of listeners) listener(event);
    assert.deepEqual(views.map(({ refreshes }) => refreshes), type === "MOOD_UPDATED" ? [1, 2] : [0, 1]);
  }
});

test("위젯 기분 변경은 내 한마디를 유지하고 상세 화면에서는 지울 수 있다", async () => {
  const writes = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const target = new URL(url);
    if (target.pathname === "/api/v1/accounts/me") return ok({
      accountId: 7, name: "모아", email: "", provider: "GOOGLE", role: "USER",
      toneMode: "OFF", createdAt: "2026-11-01T00:00:00+09:00",
    });
    if (target.pathname === "/api/v1/rooms/3/moods") {
      assert.equal(target.search, "?period=TODAY");
      return ok({ members: [{ accountId: 8, comment: "다른 멤버" }, { accountId: 7, comment: "기존 한마디" }] });
    }
    assert.equal(target.pathname, "/api/v1/rooms/3/moods/me");
    assert.equal(init.method, "PUT");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    writes.push(JSON.parse(init.body));
    return ok(null);
  } });
  f.jar.set("accessToken", "fixture-access");
  const { submitMoodAction, saveMoodFormAction } = f.load("@/features/mood/actions");
  assert.equal((await submitMoodAction({ roomId: 3, mood: "VERY_GOOD" })).saved, true);
  const form = new FormData();
  form.set("mood", "NORMAL");
  form.set("note", " ");
  assert.equal((await saveMoodFormAction(3, {}, form)).saved, true);
  form.set("note", "가".repeat(51));
  assert.equal((await saveMoodFormAction(3, {}, form)).saved, undefined);
  assert.deepEqual(writes, [{ mood: "VERY_GOOD", comment: "기존 한마디" }, { mood: "NORMAL", comment: null }]);
});

test("목 상태값 저장은 같은 방의 오늘 기록을 갱신하고 한마디를 보존한다", async () => {
  const f = fixture({ env: { AUTH_USE_MOCK: "true", NEXT_PUBLIC_USE_MOCK: "true" } });
  const { submitMoodAction } = f.load("@/features/mood/actions");
  const { getTeamMood } = f.load("@/features/mood/server");
  const { getMyAccount } = f.load("@/features/account/server");
  const me = await getMyAccount();
  const { listMyRooms } = f.load("@/features/room/server");
  const [room] = await listMyRooms();
  assert.equal((await submitMoodAction({ roomId: room.id, mood: "GOOD", comment: "한마디" })).saved, true);
  assert.equal((await submitMoodAction({ roomId: room.id, mood: "EXHAUSTED" })).saved, true);
  const data = await getTeamMood(room.id, 7);
  assert.equal(data.members.find(({ id }) => id === me.id).note, "한마디");
  assert.equal(data.members.find(({ id }) => id === me.id).mood, "EXHAUSTED");
  assert.equal(data.trend.length, 7);
});

test("공유 이미지에는 선택한 기간의 추이와 기록 없는 날도 표시한다", () => {
  const labels = [];
  const context = { scale() {}, fillRect() {}, fillText(text) { labels.push(text); } };
  const f = fixture({ document: { createElement: () => ({ getContext: () => context }) } });
  const { drawMoodImage } = f.load("@/features/mood/share-image");
  drawMoodImage({
    roomName: "모아", date: "2026-11-25", period: 7,
    trend: [{ date: "2026-11-24", average: null }, { date: "2026-11-25", average: 4 }],
    distribution: { GOOD: 1 }, members: [], includeNotes: false, background: "white", foreground: "black",
  });
  assert.ok(labels.includes("오늘 1명 참여 · 평균 4.0"));
  assert.ok(labels.includes("최근 7일 평균 추이"));
  assert.ok(labels.includes("11-24  —"));
  assert.ok(labels.includes("11-25  4.0"));
});

test("아이디어 보드는 지난 회차 카드의 목록 본문을 사용하고 현재 회차도 유지한다", async () => {
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const route = new URL(url);
    const endpoint = route.pathname + route.search;
    calls.push(endpoint);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access");
    if (route.pathname.endsWith("/sessions/current")) return ok({ sessionId: 4, status: "IN_PROGRESS" });
    if (route.pathname.endsWith("/sessions/3")) return ok({ sessionId: 3, status: "CLOSED", cardCount: 1, participantCount: 2 });
    if (route.pathname.endsWith("/sessions")) return ok({ content: [{ sessionId: 3 }], hasNext: true });
    assert.equal(endpoint, "/api/v1/rooms/7/idea-cards?sessionId=3");
    return ok([{ cardId: 31, cardType: "AGENDA", content: "목록 본문", version: 2, createdAt: "2026-11-01T00:00:00Z" }]);
  } });
  f.jar.set("accessToken", "fixture-access");
  const board = await f.load("@/features/idea/server").getIdeaBoard(7, 3, 0);
  assert.equal(board.active.id, 4);
  assert.equal(board.selected.id, 3);
  assert.equal(board.selected.participantCount, 2);
  assert.equal(board.hasNextHistory, true);
  assert.equal(board.cards[0].content, "목록 본문");
  assert.equal(board.cards[0].sessionId, 3);
  assert.equal(board.usesMockStream, false);
  assert.equal(calls.length, 4);
});

test("아이디어 카드 이동 충돌은 서버가 제공한 최신 순서와 버전을 돌려준다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms/7/idea-cards/31/position");
    assert.equal(init.method, "PATCH");
    assert.deepEqual(JSON.parse(init.body), { cardType: "KEEP", toIndex: 0, version: 2 });
    return Response.json({ success: false, error: { code: "CARD_VERSION_CONFLICT", message: "최신 카드가 있어요.", data: { cardId: 31, cardType: "TRY", sortOrder: 1, version: 3 } } }, { status: 409 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const result = await f.load("@/features/idea/position-actions").moveIdeaCard(7, 31, { cardType: "KEEP", toIndex: 0, version: 2 });
  assert.equal(result.error, "최신 카드가 있어요.");
  assert.equal(result.cards[0].cardType, "TRY");
  assert.equal(result.cards[0].version, 3);
});

test("새 아이디어 카드는 회차와 첨부, 재시도 키를 생성 API로 보내고 회차 오류를 돌려준다", async () => {
  const requestId = "123e4567-e89b-42d3-a456-426614174000";
  const sessions = [3, 2];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const path = new URL(url).pathname;
    assert.equal(path, "/api/v1/rooms/7/idea-cards");
    assert.equal(init.method, "POST");
    const sessionId = sessions.shift();
    assert.deepEqual(JSON.parse(init.body), { cardType: "AGENDA", title: "회고", content: "의견", fileIds: [41, 42], sessionId, requestId });
    if (sessionId === 2) return Response.json({
      success: false, error: { code: "CARD_SESSION_CLOSED", message: "마감된 회차에는 카드를 추가하거나 변경할 수 없습니다" },
    }, { status: 409 });
    return ok({ cardId: 31 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const form = new FormData();
  form.set("type", "AGENDA");
  form.set("title", "회고");
  form.set("content", "의견");
  form.append("fileId", "41");
  form.append("fileId", "42");
  form.set("requestId", requestId);
  const { saveIdeaCard } = f.load("@/features/idea/actions");
  assert.equal((await saveIdeaCard(7, 3, null, {}, form)).saved, true);
  const rejected = await saveIdeaCard(7, 2, null, {}, form);
  assert.match(rejected.error, /마감된 회차/);
  assert.equal(rejected.outcomeUnknown, undefined);
});

test("카드 응답 유실 후에는 같은 본문과 첨부로 재시도하고 명시적 거부 때만 파일을 정리한다", async () => {
  const bodies = [];
  const discarded = [];
  let uploads = 0;
  const f = fixture({
    env: { NEXT_PUBLIC_USE_MOCK: "false" },
    moduleOverrides: { "./file-actions": {
      stageIdeaFile: async () => ({ fileId: ++uploads + 40 }),
      discardIdeaFile: async (_roomId, id) => { discarded.push(id); },
    } },
    fetch: async (url, init) => {
      assert.equal(new URL(url).pathname, "/api/v1/rooms/7/idea-cards");
      bodies.push(init.body);
      if (bodies.length === 2) return ok({ cardId: 31 });
      const uncertain = bodies.length === 1;
      return Response.json({
        success: false, error: { code: uncertain ? "INTERNAL_SERVER_ERROR" : "CARD_SESSION_CLOSED", message: "저장 실패" },
      }, { status: uncertain ? 500 : 409 });
    },
  });
  const { saveIdeaDraft } = f.load("@/features/idea/save-idea-draft");
  const draft = () => {
    const form = new FormData();
    form.set("type", "AGENDA");
    form.set("title", "회고");
    form.set("content", "의견");
    form.set("attachment", new File(["첨부"], "note.txt"));
    return form;
  };
  const first = await saveIdeaDraft(7, 3, null, {}, draft(), null);
  assert.equal(first.result.outcomeUnknown, true);
  assert.deepEqual(discarded, []);
  const expired = await saveIdeaDraft(7, 3, null, {}, new FormData(), { ...first.retry, expiresAt: 0 });
  assert.match(expired.result.error, /재시도 시간이 지났어요/);
  assert.equal(bodies.length, 1);
  const second = await saveIdeaDraft(7, 3, null, {}, new FormData(), first.retry);
  assert.equal(second.result.saved, true);
  assert.equal(second.retry, null);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(uploads, 1);
  assert.deepEqual(discarded, []);
  const rejected = await saveIdeaDraft(7, 3, null, {}, draft(), null);
  assert.equal(rejected.retry, null);
  assert.deepEqual(discarded, [42]);
});

test("아이디어 카드 상세는 방 범위에서 카드 본문과 댓글을 읽는다", async () => {
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const pathname = new URL(url).pathname;
    calls.push(pathname);
    assert.equal(init.headers.get("Authorization"), "Bearer fixture-access");
    if (pathname.endsWith("/comments")) return ok([]);
    if (pathname.endsWith("/32")) return Response.json({ success: false }, { status: 404 });
    return ok({ cardId: 31, title: "회고 카드", content: "첫째 줄\n둘째 줄", files: [{ fileId: 45 }] });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { loadIdeaCardDetail } = f.load("@/features/idea/discussion-actions");
  const result = await loadIdeaCardDetail(7, 31);
  assert.equal(result.card.title, "회고 카드");
  assert.equal(result.card.content, "첫째 줄\n둘째 줄");
  assert.equal(result.discussion.comments.length, 0);
  assert.equal((await loadIdeaCardDetail(7, 32)).error, "카드를 찾을 수 없어요.");
  assert.ok((await loadIdeaCardDetail(0, 31)).error);
  assert.deepEqual(calls.sort(), [
    "/api/v1/rooms/7/idea-cards/31",
    "/api/v1/rooms/7/idea-cards/31/comments",
    "/api/v1/rooms/7/idea-cards/32",
    "/api/v1/rooms/7/idea-cards/32/comments",
  ]);
});

test("아이디어 상세 흐름은 편집 잠금과 댓글·리액션에 각각 명세 메서드를 사용한다", async () => {
  const operations = [
    ["POST", "/edit-lock", undefined],
    ["POST", "/comments", { content: "새 의견" }],
    ["PATCH", "/comments/51", { content: "수정 의견" }],
    ["DELETE", "/comments/51", undefined],
    ["PUT", "/reactions/FIRE", undefined],
    ["DELETE", "/reactions/FIRE", undefined],
    ["DELETE", "/edit-lock", undefined],
  ];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const [method, suffix, data] = operations.shift();
    assert.equal(new URL(url).pathname, "/api/v1/rooms/7/idea-cards/31" + suffix);
    assert.equal(init.method, method);
    assert.deepEqual(init.body === undefined ? undefined : JSON.parse(init.body), data);
    return ok(null);
  } });
  f.jar.set("accessToken", "fixture-access");
  const actions = f.load("@/features/idea/discussion-actions");
  assert.equal((await actions.setIdeaEditLock(7, 31, true)).saved, true);
  assert.equal((await actions.changeIdeaComment(7, 31, "add", null, "새 의견")).saved, true);
  assert.equal((await actions.changeIdeaComment(7, 31, "edit", 51, "수정 의견")).saved, true);
  assert.equal((await actions.changeIdeaComment(7, 31, "remove", 51, "")).saved, true);
  assert.equal((await actions.setIdeaReaction(7, 31, "FIRE", true)).saved, true);
  assert.equal((await actions.setIdeaReaction(7, 31, "FIRE", false)).saved, true);
  assert.equal((await actions.setIdeaEditLock(7, 31, false)).saved, true);
  assert.equal(operations.length, 0);
});

test("목 보드는 댓글과 리액션을 저장하고 마감 후에도 카드 이동을 허용한다", async () => {
  const f = fixture({ env: { AUTH_USE_MOCK: "true", NEXT_PUBLIC_USE_MOCK: "true" } });
  const [room] = await f.load("@/features/room/server").listMyRooms();
  const { getIdeaBoard, getIdeaDiscussions } = f.load("@/features/idea/server");
  const { saveIdeaCard, startIdeaSession, closeIdeaSession } = f.load("@/features/idea/actions");
  const { moveIdeaCard } = f.load("@/features/idea/position-actions");
  const { changeIdeaComment, setIdeaReaction, loadIdeaCardDetail } = f.load("@/features/idea/discussion-actions");
  let { active } = await getIdeaBoard(room.id);
  if (!active) {
    const session = new FormData();
    session.set("title", "목 회고");
    assert.equal((await startIdeaSession(room.id, {}, session)).saved, true);
    ({ active } = await getIdeaBoard(room.id));
  }
  const form = new FormData();
  form.set("type", "AGENDA");
  form.set("title", "목 저장 확인");
  form.set("content", "");
  assert.equal((await saveIdeaCard(room.id, active.id, null, {}, form)).saved, true);
  const card = (await getIdeaBoard(room.id)).cards.find(({ title }) => title === "목 저장 확인");
  assert.equal((await changeIdeaComment(room.id, card.id, "add", null, "새 댓글")).saved, true);
  assert.equal((await setIdeaReaction(room.id, card.id, "FIRE", true)).saved, true);
  const detail = await loadIdeaCardDetail(room.id, card.id);
  assert.equal(detail.discussion.comments[0].text, "새 댓글");
  assert.equal(detail.discussion.reactions[0].count, 1);
  const projectedCard = { ...card, linkedVote: { id: 1, status: "OPEN" } };
  const projectedDiscussion = getIdeaDiscussions([projectedCard], [])[card.id];
  assert.equal(projectedDiscussion.comments[0].text, "새 댓글");
  assert.equal(projectedDiscussion.reactions[0].users.length, 1);
  assert.equal((await closeIdeaSession(room.id, active.id)).saved, true);
  assert.equal((await changeIdeaComment(room.id, card.id, "add", null, "차단")).saved, undefined);
  assert.equal((await moveIdeaCard(room.id, card.id, { cardType: "TRY", toIndex: 0, version: 0 })).saved, true);
});

test("브리핑은 소식 전체 건수를 유지하며 확인과 유형별 소거를 구분한다", async () => {
  const calls = [];
  const root = "/api/v1/rooms/7/briefing";
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const { pathname, search } = new URL(url);
    assert.equal(search, "");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    calls.push([init.method ?? "GET", pathname, init.body]);
    return ok({ visible: true, teamNews: [{ eventType: "TASK_CREATED", count: 25, items: [
      { eventId: 1, targetType: "TASK", targetId: 31, title: "회고 준비", actorName: "서윤", createdAt: "2026-11-22T18:00:00+09:00" },
    ] }] });
  } });
  f.jar.set("accessToken", "fixture-access");
  const briefing = await f.load("@/features/briefing/server").getRoomBriefing(7);
  const { briefingTargetHref } = f.load("@/features/briefing/model");
  assert.equal(briefing.counts.TASK_CREATED, 25);
  assert.equal(briefing.news[0].summary, "서윤님이 새 업무를 등록했어요.");
  assert.equal(briefing.news[0].title, "회고 준비");
  assert.equal(briefingTargetHref(briefing.news[0].target), "/workspaces/7/boards/task?open=31&briefingFocus=31");
  const { confirmBriefingAction } = f.load("@/features/briefing/actions");
  assert.equal((await confirmBriefingAction(7, "CARD_CONVERTED")).ok, false);
  assert.equal((await confirmBriefingAction(7, "TASK_CREATED")).ok, true);
  assert.equal((await confirmBriefingAction(7)).ok, true);
  assert.deepEqual(calls, [
    ["GET", root, undefined],
    ["POST", root + "/dismiss", JSON.stringify({ eventType: "TASK_CREATED" })],
    ["POST", root + "/check", undefined],
  ]);
});

test("목 브리핑 유형별 확인은 개인 댓글이 남아 있으면 마지막 확인 시각을 유지한다", async () => {
  const membership = { id: 1, accountId: 12, lastBriefingCheckedAt: null };
  const createdAt = new Date(Date.now() - 1000).toISOString();
  const common = { roomId: 7, actor: { accountId: 13 }, summary: "새 소식", createdAt };
  const events = [
    { ...common, key: "task", kind: "TASK_CREATED", targetType: "TASK", targetId: 1 },
    { ...common, key: "comment", kind: "IDEA_CARD_COMMENTED", targetType: "IDEA_CARD", targetId: 2 },
  ];
  const { load } = fixture({
    env: { NEXT_PUBLIC_USE_MOCK: "true" },
    moduleOverrides: {
      "@/features/room/management/server": { getManagedRoom: async () => ({ membership }) },
      "@/mocks/db": { ideaCards: [{ id: 2, roomId: 7, author: { accountId: 12 } }], tasks: [], boardSessions: [] },
      "./mock-events": { readMockBriefingEvents: async () => events },
    },
  });
  const { confirmMockBriefing } = load("@/features/briefing/server");
  assert.equal(await confirmMockBriefing(7, "TASK_CREATED"), true);
  assert.equal(membership.lastBriefingCheckedAt, null);
  assert.equal(await confirmMockBriefing(7), true);
  assert.ok(Date.parse(membership.lastBriefingCheckedAt) > Date.parse(createdAt));
});

test("아이디어 카드의 충돌 배지는 실서버 목록에서 카드별 최신 미해제 충돌을 찾는다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    const { pathname, search } = new URL(url);
    assert.equal(search, "");
    if (pathname === "/api/v1/rooms/8/conflicts") {
      return Response.json({ success: false, error: { code: "MEDIATION_WIDGET_REQUIRED", message: "중재 위젯을 추가하세요." } }, { status: 409 });
    }
    assert.equal(pathname, "/api/v1/rooms/7/conflicts");
    return ok([
      { conflictId: 10, status: "DETECTED", cardA: { cardId: 41 }, cardB: { cardId: 42 }, detectedAt: "2026-11-21T17:00:00+09:00" },
      { conflictId: 11, status: "DISMISSED", cardA: { cardId: 43 }, cardB: { cardId: 41 }, detectedAt: "2026-11-23T17:00:00+09:00" },
      { conflictId: 12, status: "PROPOSED", cardA: { cardId: 44 }, cardB: { cardId: 41 }, detectedAt: "2026-11-22T17:00:00+09:00", adoptedCardId: 45 },
    ]);
  } });
  f.jar.set("accessToken", "fixture-access");
  const { getIdeaConflictIdsByCard } = f.load("@/features/mediation/server");
  assert.deepEqual({ ...await getIdeaConflictIdsByCard(7) }, { 41: 12, 42: 10, 44: 12 });
  assert.deepEqual({ ...await getIdeaConflictIdsByCard(8) }, {});
});

test("중재는 상태 필터와 목록 정렬을 적용하고 해제된 충돌의 열린 초안을 보여 준다", async () => {
  const root = "/api/v1/rooms/7/conflicts";
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    const { pathname, search } = new URL(url);
    if (pathname === root + "/9") return ok({
      status: "DISMISSED", cardA: { cardId: 41, sessionId: 3, sessionClosed: true },
      myDraft: { draftId: 12, cardType: "AGENDA", title: "절충", status: "DRAFT" },
    });
    assert.equal(pathname, root);
    if (search === "?status=PROPOSED") return ok([
      { conflictId: 7, status: "PROPOSED", detectedAt: "2026-11-22T17:00:00+09:00", adoptedCardId: 31 },
      { conflictId: 8, status: "PROPOSED", detectedAt: "2026-11-22T18:00:00+09:00" },
    ]);
    return Response.json({ success: false, error: { code: "MEDIATION_WIDGET_REQUIRED", message: "중재 위젯을 추가하세요." } }, { status: 409 });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { getMediationBoard, getMediationDetail } = f.load("@/features/mediation/server");
  const { needsMediation } = f.load("@/features/mediation/model");
  const board = await getMediationBoard(7, "PROPOSED");
  assert.deepEqual(Array.from(board.items, ({ id }) => id), [8, 7]);
  assert.deepEqual(Array.from(board.items, ({ adoptedCardId }) => adoptedCardId), [null, 31]);
  assert.equal(board.items.filter(needsMediation).length, 1);
  assert.equal((await getMediationBoard(7)).enabled, false);
  const detail = await getMediationDetail(7, 9);
  assert.equal(detail.status, "DISMISSED");
  assert.equal(detail.draft.title, "절충");
  assert.equal(detail.left.href, "/workspaces/7/boards/idea?session=3&open=41&briefingFocus=41");
});

test("실서버 중재 화면의 갱신은 충돌 변경과 카드 삭제 이벤트에 반응한다", () => {
  let listener;
  let refreshes = 0;
  const { load } = fixture({ moduleOverrides: {
    react: { useEffect: (effect) => effect() },
    "next/navigation": { useRouter: () => ({ refresh: () => { refreshes++; } }) },
    "./RoomRealtimeProvider": { useRoomRealtime: () => ({ listen: (callback) => { listener = callback; } }) },
  } });
  const { MEDIATION_EVENTS } = load("@/features/mediation/model");
  load("@/features/realtime/RoomDataRefresh.tsx").RoomDataRefresh({ eventTypes: MEDIATION_EVENTS });
  listener({ type: "MOOD_UPDATED" });
  assert.equal(refreshes, 0);
  listener({ type: "CONFLICT_CHANGED" });
  assert.equal(refreshes, 1);
  listener({ type: "CARD_DELETED" });
  assert.equal(refreshes, 2);
});

test("중재 변경은 명세의 POST 경로와 본문을 사용하고 AI 한도 오류를 전달한다", async () => {
  const root = "/api/v1/rooms/7/conflicts/9";
  const calls = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const pathname = new URL(url).pathname;
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    calls.push([init.method, pathname, init.body ? JSON.parse(init.body) : undefined]);
    if (pathname.endsWith("/compromise-drafts")) {
      return Response.json({ success: false, error: { code: "AI_QUOTA_EXCEEDED", message: "오늘 한도를 초과했어요." } }, { status: 429 });
    }
    return ok(null);
  } });
  f.jar.set("accessToken", "fixture-access");
  const actions = f.load("@/features/mediation/actions");
  assert.equal((await actions.generateCompromise(7, 9)).error, "오늘 한도를 초과했어요.");
  assert.equal((await actions.dismissConflict(7, 9)).saved, true);
  assert.equal((await actions.discardCompromise(7, 9, 12)).saved, true);
  const form = new FormData();
  form.set("title", "새 제목");
  assert.equal((await actions.adoptCompromise(7, 9, 12, {}, form)).saved, true);
  assert.deepEqual(calls, [
    ["POST", root + "/compromise-drafts", undefined],
    ["POST", root + "/dismiss", undefined],
    ["POST", root + "/compromise-drafts/12/discard", undefined],
    ["POST", root + "/compromise-drafts/12/adopt", { title: "새 제목", content: "" }],
  ]);
});

test("목 중재는 초안 폐기 후 재감지되고 해제한 충돌의 열린 초안을 채택한다", async () => {
  const f = fixture({ env: { AUTH_USE_MOCK: "true", NEXT_PUBLIC_USE_MOCK: "true" } });
  const [room] = await f.load("@/features/room/server").listMyRooms();
  const { getMediationBoard, getMediationDetail } = f.load("@/features/mediation/server");
  const { generateCompromise, discardCompromise, dismissConflict, adoptCompromise } = f.load("@/features/mediation/actions");
  const [conflict] = (await getMediationBoard(room.id)).items;
  const detail = () => getMediationDetail(room.id, conflict.id);
  assert.equal((await generateCompromise(room.id, conflict.id)).saved, true);
  assert.equal((await detail()).status, "PROPOSED");
  assert.equal((await discardCompromise(room.id, conflict.id, (await detail()).draft.id)).saved, true);
  assert.equal((await detail()).status, "REDETECTED");
  assert.equal((await generateCompromise(room.id, conflict.id)).saved, true);
  assert.equal((await dismissConflict(room.id, conflict.id)).saved, true);
  assert.ok((await generateCompromise(room.id, conflict.id)).error);
  const form = new FormData();
  form.set("title", "목 절충안");
  assert.equal((await adoptCompromise(room.id, conflict.id, (await detail()).draft.id, {}, form)).saved, true);
  assert.equal((await detail()).status, "DISMISSED");
  assert.match((await detail()).adoptedHref, /open=\d+/);
  assert.equal((await detail()).draft, null);
});

test("AI 어시스턴트 BFF는 429를 보존하고 SSE를 중계하며 클라이언트 취소를 전달한다", async () => {
  const seen = [];
  let stream;
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms/7/ai/assistant/messages");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-access");
    assert.equal(new Headers(init.headers).get("accept"), "text/event-stream");
    assert.equal(JSON.parse(init.body).question, "현재 업무는?");
    seen.push(init);
    if (seen.length === 1) {
      return Response.json({ success: false, error: { code: "AI_QUOTA_EXCEEDED", message: "한도를 초과했어요." } }, { status: 429 });
    }
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
      headers: { "Content-Type": "text/event-stream" },
    });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { POST } = f.load("@/app/api/rooms/[roomId]/assistant/route");
  const abort = new AbortController();
  const request = (signal) => new Request("http://localhost:3000/api/rooms/7/assistant", {
    method: "POST", headers: { origin: "http://localhost:3000", host: "localhost:3000" },
    body: JSON.stringify({ question: "현재 업무는?" }), signal,
  });
  const context = { params: Promise.resolve({ roomId: "7" }) };
  const failure = await POST(request(), context);
  assert.equal(failure.status, 429);
  assert.equal((await failure.json()).error.code, "AI_QUOTA_EXCEEDED");
  const response = await POST(request(abort.signal), context);
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  const fragment = 'event:delta\ndata:{"text":"첫 조각"}\n\n';
  stream.enqueue(new TextEncoder().encode(fragment));
  const reader = response.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), fragment);
  abort.abort();
  assert.equal(seen[1].signal.aborted, true);
  await reader.cancel();
});

test("AI 어시스턴트 SSE는 분할된 이벤트와 CRLF를 처리하고 이력의 근거 문자열을 변환한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, "/api/v1/rooms/7/ai/assistant/messages");
    assert.equal(searchParams.get("before"), "31");
    assert.equal(searchParams.get("size"), "20");
    return ok({ items: [{ messageId: 30, status: "PARTIAL", answer: "답변", references: '{"cards":[{"id":9,"title":"회고"}],"tasks":[],"votes":[]}' }],
      hasNext: true, nextCursor: 30 });
  } });
  const { readAssistantEvents } = f.load("@/features/ai/assistant-events");
  const bytes = new TextEncoder().encode('event:delta\r\ndata: {\r\ndata: "text":"답변\\n둘째 줄"}\r\n\r\nevent:done\ndata:{"status":"PARTIAL","messageId":30}\n\n');
  const body = new ReadableStream({ start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  } });
  const received = [];
  for await (const item of readAssistantEvents(body, () => {})) received.push(item);
  assert.equal(received[0].data.text, "답변\n둘째 줄");
  assert.equal(received[1].data.status, "PARTIAL");
  const history = await f.load("@/features/ai/server").getAiHistory(7, "31");
  assert.equal(history.nextCursor, "30");
  assert.equal(history.items[0].state, "stopped");
  assert.equal(history.items[0].references.cards[0].id, 9);
});

test("AI 어시스턴트 SSE는 미완성 프레임이 너무 크면 스트림을 취소한다", async () => {
  const { load } = fixture();
  const { readAssistantEvents } = load("@/features/ai/assistant-events");
  let canceled = false;
  const body = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode("event:delta\ndata:" + "a".repeat(32 * 1024)));
      controller.enqueue(encoder.encode("a".repeat(32 * 1024)));
    },
    cancel() { canceled = true; },
  });
  await assert.rejects(readAssistantEvents(body, () => {}).next(), /응답 프레임이 너무 커요/);
  assert.equal(canceled, true);
  assert.equal(body.locked, false);
});

test("AI 구성 추천은 위젯 ID 없이 적용하고 적용·되돌리기의 새 배치를 반환한다", async () => {
  const widgets = [{ widgetType: "MOOD", x: 0, y: 0, w: 4, h: 3 }];
  const operations = [
    ["", { purpose: "회고" }, { widgets, reason: "팀 상태 확인" }],
    ["/apply", { widgets }, { layoutVersion: 3, widgets: [{ ...widgets[0], widgetId: 43 }] }],
    ["/undo", undefined, { layoutVersion: 4, widgets: [{ ...widgets[0], widgetId: 44 }] }],
  ];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const [suffix, input, data] = operations.shift();
    assert.equal(new URL(url).pathname, "/api/v1/rooms/7/dashboard/ai-recommendations" + suffix);
    assert.equal(init.method, "POST");
    assert.deepEqual(init.body ? JSON.parse(init.body) : undefined, input);
    return ok(data);
  } });
  const actions = f.load("@/features/ai/layout-actions");
  const proposal = await actions.recommendLayout(7, "회고");
  assert.equal(proposal.ok, true);
  assert.equal((await actions.applyAiLayout(7, proposal.data.widgets)).data.widgets[0].id, 43);
  assert.equal((await actions.undoAiLayout(7)).data.widgets[0].id, 44);
  assert.equal(operations.length, 0);
});

test("회의 요약은 목록·회차 생성·수정·카드 저장을 각 API 요청 형식에 맞춰 연결한다", async () => {
  const summary = { summaryId: 9, content: "초안", requestedBy: { accountId: 4 }, sessions: [{ title: "지난 회고" }] };
  const operations = [
    ["GET", "?page=0&size=20", undefined, { content: [summary] }],
    ["POST", "", { scopeType: "SESSIONS", sessionIds: [2, 3] }, summary],
    ["PATCH", "/9", { content: "수정한 요약" }, { ...summary, content: "수정한 요약" }],
    ["POST", "/9/save-as-card", { cardType: "TRY", title: "회고 정리" }, { cardId: 51 }],
  ];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const [method, suffix, input, data] = operations.shift();
    const { pathname, search } = new URL(url);
    assert.equal(pathname + search, "/api/v1/rooms/7/ai/summaries" + suffix);
    assert.equal(init.method ?? "GET", method);
    assert.deepEqual(init.body ? JSON.parse(init.body) : undefined, input);
    return ok(data);
  } });
  const history = await f.load("@/features/ai/server").getMeetingSummaries(7);
  const actions = f.load("@/features/ai/summary-actions");
  assert.equal(history[0].requestedBy, 4);
  assert.equal((await actions.summarizeMeeting(7, [2, 3])).data.sessionTitles[0], "지난 회고");
  assert.equal((await actions.updateMeetingSummary(7, "9", "수정한 요약")).data.text, "수정한 요약");
  assert.equal((await actions.saveMeetingSummary(7, "9", "TRY", "회고 정리")).data, 51);
  assert.equal(operations.length, 0);
});

test("목 회의 요약 저장을 재시도하면 기존 카드 ID를 반환한다", async () => {
  const { load } = fixture({ env: { AUTH_USE_MOCK: "true", NEXT_PUBLIC_USE_MOCK: "true" } });
  const [room] = await load("@/features/room/server").listMyRooms();
  const { account } = await load("@/features/ai/server").getAiContext(room.id);
  const { aiMock } = load("@/features/ai/mock-state");
  const { ideaCards } = load("@/mocks/db");
  const { saveMeetingSummary } = load("@/features/ai/summary-actions");
  const summary = { id: "123", text: "회의 요약", requestedBy: account.id, savedCardId: null };
  aiMock.summaries.set(room.id, [summary]);
  const initialCount = ideaCards.length;
  const first = await saveMeetingSummary(room.id, summary.id, "TRY", "회고 정리");
  const second = await saveMeetingSummary(room.id, summary.id, "TRY", "다시 저장");
  assert.equal(first.ok, true, first.error);
  assert.equal(second.ok, true, second.error);
  assert.equal(second.data, first.data);
  assert.equal(ideaCards.length, initialCount + 1);
});

test("톤앤매너는 명세 대상 코드와 채널 ID를 사용하고 1:1에서는 점검 요청을 생략한다", async () => {
  const sent = [];
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url, init) => {
    const { pathname, search } = new URL(url);
    if (pathname.endsWith("/accounts/me")) return ok({
      accountId: 4, provider: "GOOGLE", name: "테스트", email: "", role: "USER", toneMode: "POLISH", createdAt: "2026-11-01",
    });
    assert.equal(search, "");
    if (pathname.endsWith("/sessions/2")) return ok({ status: "IN_PROGRESS" });
    if (pathname.endsWith("/channels/3")) return ok({ channelId: 3, channelType: "PUBLIC" });
    if (pathname.endsWith("/channels/4")) return ok({ channelId: 4, channelType: "DIRECT" });
    assert.equal(pathname, "/api/v1/rooms/7/ai/tone-checks");
    sent.push(JSON.parse(init.body));
    return ok({ needsChange: false });
  } });
  f.jar.set("accessToken", "fixture-access");
  const { reviewToneAction } = f.load("@/features/tone/actions");
  assert.equal((await reviewToneAction({ kind: "CARD", roomId: 7, sessionId: 2 }, "확인해줘", 100)).ok, true);
  assert.equal((await reviewToneAction({ kind: "CHAT", roomId: 7, channelId: 3 }, "확인해줘", 2000)).ok, true);
  assert.equal((await reviewToneAction({ kind: "CHAT", roomId: 7, channelId: 4 }, "확인해줘", 2000)).needsChange, false);
  assert.deepEqual(sent, [{ text: "확인해줘", target: "IDEA_CARD" }, { text: "확인해줘", target: "CHAT_MESSAGE", channelId: 3 }]);
});

test("대시보드의 배치 이벤트는 REST와 같은 형식으로 새 위젯 ID와 버전을 반영한다", () => {
  const { load } = fixture();
  const { parseRoomEvent } = load("@/features/realtime/room-event");
  const { parseDashboardSnapshot } = load("@/features/widget/snapshot");
  const wire = { type: "LAYOUT_CHANGED", actorAccountId: 7, payload: {
    layoutVersion: 14, widgets: [{ widgetId: 51, widgetType: "MOOD", x: 2, y: 0, w: 4, h: 3 }],
  } };
  const event = parseRoomEvent(JSON.stringify(wire));
  const layout = parseDashboardSnapshot(2, event.payload);
  assert.equal(event.type, "LAYOUT_CHANGED");
  assert.equal(layout.revision, 14);
  assert.equal(layout.widgets[0].id, 51);
  assert.equal(layout.widgets[0].roomId, 2);
  assert.equal(layout.widgets[0].width, 4);
  assert.equal(parseDashboardSnapshot(2, { layoutVersion: 0, widgets: null }), null);
  assert.equal(parseRoomEvent("{"), null);
});

test("위젯 편집 이벤트는 본인을 제외하고 멤버별 갱신·종료와 만료 시각을 적용한다", () => {
  const { updateWidgetEditors } = fixture().load("@/features/widget/live-editing");
  const own = [];
  assert.equal(updateWidgetEditors(own, { widgetId: 51, accountId: 1, editing: true }, 1, 0), own);
  const start = updateWidgetEditors(own, { widgetId: 51, accountId: 2, editing: true }, 1, 0);
  const renewed = updateWidgetEditors(start, { widgetId: 51, accountId: 2, editing: true }, 1, 3000);
  assert.equal(renewed.length, 1);
  assert.equal(renewed[0].expiresAt, 13000);
  const together = updateWidgetEditors(renewed, { widgetId: 51, accountId: 3, editing: true }, 1, 3200);
  const switched = updateWidgetEditors(together, { widgetId: 52, accountId: 2, editing: true }, 1, 3300);
  assert.equal(updateWidgetEditors(switched, { widgetId: 51, accountId: 2, editing: false }, 1, 3400).length, 2);
  const stopped = updateWidgetEditors(switched, { widgetId: 52, accountId: 2, editing: false }, 1, 3500);
  assert.deepEqual(Array.from(stopped, ({ accountId }) => accountId), [3]);
});

test("아이디어 보드 실시간 이벤트는 열린 카드·회차를 구분하고 편집 잠금 만료를 갱신한다", () => {
  const { shouldReloadIdeaCard, updateIdeaCardLocks } = fixture().load("@/features/idea/realtime-events");
  assert.equal(shouldReloadIdeaCard({ type: "COMMENT_CHANGED", payload: { cardId: 12 } }, 12, 5), true);
  assert.equal(shouldReloadIdeaCard({ type: "REACTION_CHANGED", payload: { cardId: 11 } }, 12, 5), false);
  assert.equal(shouldReloadIdeaCard({ type: "CARD_MOVED", payload: [{ cardId: 11 }, { cardId: 12 }] }, 12, 5), true);
  assert.equal(shouldReloadIdeaCard({ type: "SESSION_CLOSED", payload: { sessionId: 4 } }, 12, 5), false);
  assert.equal(shouldReloadIdeaCard({ type: "SESSION_CLOSED", payload: { sessionId: 5 } }, 12, 5), true);
  const event = { type: "CARD_LOCKED", payload: { cardId: 12, lockedBy: 7 } };
  const locked = updateIdeaCardLocks(new Map(), event, 1000);
  assert.equal(locked.get(12).accountId, 7);
  const renewed = updateIdeaCardLocks(locked, event, 21000);
  assert.equal(renewed.get(12).expiresAt, 51000);
  assert.equal(updateIdeaCardLocks(renewed, { type: "CARD_UNLOCKED", payload: { cardId: 12 } }, 25000).size, 0);
});

test("방 멤버 목록의 REST 초기값과 presence 이벤트는 오프라인 값을 유지한다", async () => {
  const f = fixture({ env: { NEXT_PUBLIC_USE_MOCK: "false" }, fetch: async (url) => {
    assert.equal(new URL(url).pathname, "/api/v1/rooms/7/members");
    return ok([{ accountId: 12, displayName: "방 닉네임", online: false }, { accountId: 15, online: true }]);
  } });
  const members = await f.load("@/features/room/server").listRoomMembers(7);
  assert.equal(members[0].displayName, "방 닉네임");
  assert.equal(members[0].online, false);
  assert.equal(members[1].online, true);
  const { parsePresenceEvent } = f.load("@/features/realtime/room-event");
  assert.equal(parsePresenceEvent('{"accountId":12,"online":false}').online, false);
  assert.equal(parsePresenceEvent('{"accountId":12,"online":"false"}'), null);
  assert.equal(parsePresenceEvent('{"accountId":0,"online":true}'), null);
});
