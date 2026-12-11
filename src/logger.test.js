const { EventEmitter } = require("node:events");

jest.mock("./config.js", () => ({
  logging: {
    source: "jwt-pizza-service-test",
    endpointUrl: "https://example.test/loki/api/v1/push",
    accountId: "123",
    apiKey: "test-write-token",
  },
}));

const { httpLogger, logError, logFactory, logSql } = require("./logger.js");

test("Loki events keep diagnostic fields and redact confidential values", () => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true });
  try {
    const req = {
      path: "/api/user/private-path",
      method: "PUT",
      headers: { authorization: "Bearer private-header" },
      user: { id: 7 },
      body: { email: "private-email", password: "private-password" },
    };
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      getHeader: () => "application/json",
      send: jest.fn(),
    });

    httpLogger(req, res, jest.fn());
    res.send(JSON.stringify({ user: { id: 7, name: "private-name" }, token: "private-jwt" }));
    res.emit("finish");
    logFactory({ diner: { id: 7, email: "private-email" } }, { status: 200 }, {
      jwt: "private-factory-token",
      reportUrl: "private-report-url",
    });
    logSql("UPDATE user SET password=? WHERE id=?");
    logError(new TypeError("private-error-details"), req);

    const payloads = fetch.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(JSON.stringify(payloads)).not.toContain("private-");
    expect(payloads.map(({ streams: [stream] }) => stream.stream.event)).toEqual([
      "http", "factory", "sql", "exception",
    ]);
    const [http, factory, sql, exception] = payloads.map(({ streams: [stream] }) =>
      JSON.parse(stream.values[0][1]),
    );
    expect(http).toMatchObject({
      path: "/api/user/:id",
      method: "PUT",
      statusCode: 200,
      hasAuthorization: true,
      userId: 7,
      requestBody: { email: "[REDACTED]", password: "[REDACTED]" },
      responseBody: { user: { id: 7 }, token: "[REDACTED]" },
    });
    expect(factory).toMatchObject({
      statusCode: 200,
      requestBody: { diner: { id: 7, email: "[REDACTED]" } },
      responseBody: { jwt: "[REDACTED]", reportUrl: "[REDACTED]" },
    });
    expect(sql.sql).toBe("UPDATE user SET password=? WHERE id=?");
    expect(exception.type).toBe("TypeError");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${Buffer.from("123:test-write-token").toString("base64")}`,
    );
  } finally {
    fetch.mockRestore();
  }
});
