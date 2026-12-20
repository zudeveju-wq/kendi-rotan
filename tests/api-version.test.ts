import { afterEach, describe, expect, it } from "vitest";
import { GET, POST, dynamic } from "@/app/api/version/route";

describe("GET /api/version (T-API)", () => {
  const originalBuildId = process.env.NEXT_PUBLIC_BUILD_ID;

  afterEach(() => {
    if (originalBuildId === undefined) {
      delete process.env.NEXT_PUBLIC_BUILD_ID;
    } else {
      process.env.NEXT_PUBLIC_BUILD_ID = originalBuildId;
    }
  });

  it("T-API: GET 200 doner, govde birebir temizlenmis buildId icerir ve Cache-Control no-store tasir", async () => {
    expect(dynamic).toBe("force-dynamic");
    process.env.NEXT_PUBLIC_BUILD_ID = "  ab12_cd.34-XY!@#999999  ";

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");

    const rawText = await response.text();
    expect(rawText).toBe('{"buildId":"ab12_cd.34-X"}');
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(["buildId"]);
  });

  it("T-API: NEXT_PUBLIC_BUILD_ID bos veya tanimsizsa varsayilan 'dev' doner", async () => {
    delete process.env.NEXT_PUBLIC_BUILD_ID;
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"buildId":"dev"}');
  });

  it("T-API: POST 405 Method Not Allowed doner", async () => {
    const response = await POST();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
