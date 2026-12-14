import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { privateIp, readPage } from "@/core/web";

let server: http.Server;
let port = 0;
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/go") return res.writeHead(302, { location: "/page" }).end();
    const html = "<html><head><title>Тестовая страница</title></head><body><p>Привет</p></body></html>";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip" });
    res.end(zlib.gzipSync(html));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.close();
  delete process.env.WEB_FETCH_ALLOW_PRIVATE;
});

describe("чтение страниц по ссылке: без доступа к внутренней сети", () => {
  it("внутренние и служебные адреса", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "198.18.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::"])
      expect(privateIp(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700::1111", "::ffff:8.8.8.8"]) expect(privateIp(ip), ip).toBe(false);
  });
  it("IP сервера и имя, которое указывает на него, не открываются", async () => {
    await expect(readPage(`http://127.0.0.1:${port}/page`)).rejects.toThrow(/локальную сеть/);
    // имя проверяется в момент соединения - тем же поиском адреса, которым соединяемся
    await expect(readPage(`http://localhost:${port}/page`)).rejects.toThrow(/локальную сеть/);
  });
  it("разрешённая локальная сеть: переадресация и сжатие работают", async () => {
    process.env.WEB_FETCH_ALLOW_PRIVATE = "1";
    const p = await readPage(`http://localhost:${port}/go`);
    expect(p.title).toBe("Тестовая страница");
    expect(p.url).toBe(`http://localhost:${port}/page`);
    delete process.env.WEB_FETCH_ALLOW_PRIVATE;
  });
});
