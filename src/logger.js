const config = require("./config.js");

const logging = config.logging ?? {
  source: "jwt-pizza-service-dev",
  endpointUrl: process.env.LOGGING_ENDPOINT_URL,
  accountId: process.env.LOGGING_ACCOUNT_ID,
  apiKey: process.env.LOGGING_API_KEY,
};

const enabled =
  process.env.NODE_ENV !== "test" &&
  Boolean(logging.endpointUrl && logging.accountId && logging.apiKey);

console.log("LOKI DEBUG", {
  enabled: Boolean(enabled),
  source: logging.source,
  endpoint: logging.endpointUrl,
  accountConfigured: Boolean(logging.accountId),
  keyConfigured: Boolean(logging.apiKey),
});

const redacted = "[REDACTED]";

const numericFields = new Set([
  "id",
  "userId",
  "dinerId",
  "franchiseId",
  "storeId",
  "menuId",
  "orderId",
  "objectId",
  "price",
  "totalRevenue",
  "quantity",
]);

const objectFields = new Set([
  "user",
  "users",
  "roles",
  "diner",
  "order",
  "orders",
  "items",
  "menu",
  "franchise",
  "franchises",
  "stores",
  "admins",
  "pizzas",
]);

const privateFields = new Set([
  "name",
  "email",
  "password",
  "token",
  "jwt",
  "reportUrl",
  "followLinkToEndChaos",
  "stack",
  "message",
  "description",
  "title",
  "image",
]);

const roles = new Set(["admin", "franchisee", "diner"]);

const publicSegments = new Set([
  "api",
  "auth",
  "user",
  "order",
  "menu",
  "franchise",
  "store",
  "docs",
]);

function sanitizeBody(body, depth = 0) {
  if (body == null) return body ?? null;
  if (depth >= 8) return redacted;

  if (Array.isArray(body)) {
    const items = body
      .slice(0, 100)
      .map((item) => sanitizeBody(item, depth + 1));

    if (body.length > 100) items.push("[TRUNCATED]");

    return items;
  }

  if (typeof body !== "object") return redacted;

  const result = {};

  for (const [key, value] of Object.entries(body)) {
    if (objectFields.has(key)) result[key] = sanitizeBody(value, depth + 1);
    else if (numericFields.has(key) && Number.isFinite(value))
      result[key] = value;
    else if (key === "role" && roles.has(value)) result.role = value;
    else if (key === "more" && typeof value === "boolean") result.more = value;
    else if (privateFields.has(key)) result[key] = redacted;
    else result.redactedFields = true;
  }

  return result;
}

async function log(event, fields) {
  if (!enabled) return;

  try {
    const credentials = Buffer.from(
      `${logging.accountId}:${logging.apiKey}`,
    ).toString("base64");

    const response = await fetch(logging.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${credentials}`,
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        streams: [
          {
            stream: {
              component: logging.source,
              type: event,
            },
            values: [
              [
                (BigInt(Date.now()) * 1000000n).toString(),
                JSON.stringify({ event, ...fields }),
              ],
            ],
          },
        ],
      }),
    });

    if (!response.ok)
      console.warn("Loki rejected a log event", response.status);

    await response.body?.cancel();
  } catch {
    console.warn("Unable to send log event to Loki");
  }
}

function requestPath(req) {
  return req.originalUrl
    .split("?")[0]
    .split("/")
    .map((segment) =>
      segment === "" || publicSegments.has(segment) ? segment : ":id",
    )
    .join("/");
}

function httpLogger(req, res, next) {
  if (!enabled) return next();

  let responseBody = null;
  const send = res.send;

  res.send = function (body) {
    if (
      typeof body === "string" &&
      res.getHeader("Content-Type")?.includes("application/json")
    ) {
      try {
        responseBody = sanitizeBody(JSON.parse(body));
      } catch {
        responseBody = redacted;
      }
    } else {
      responseBody = sanitizeBody(body);
    }

    return send.call(this, body);
  };

  res.once("finish", () => {
    void log("http", {
      method: req.method,
      path: requestPath(req),
      statusCode: res.statusCode,
      hasAuthorization: Object.hasOwn(req.headers, "authorization"),
      userId: Number.isSafeInteger(req.user?.id) ? req.user.id : null,
      requestBody: sanitizeBody(req.body),
      responseBody,
    });
  });

  next();
}

function logError(error, req) {
  const statusCode = error?.statusCode ?? error?.status;

  const fields = {
    type:
      error instanceof TypeError
        ? "TypeError"
        : error instanceof SyntaxError
          ? "SyntaxError"
          : "Error",
    statusCode: Number.isInteger(statusCode) ? statusCode : 500,
  };

  if (req) fields.path = requestPath(req);
  else console.error(JSON.stringify({ event: "exception", ...fields }));

  void log("exception", fields);
}

function logSql(sql) {
  void log("sql", { sql });
}

function logFactory(requestBody, response, responseBody) {
  void log("factory", {
    requestBody: sanitizeBody(requestBody),
    statusCode: response?.status ?? null,
    responseBody: sanitizeBody(responseBody),
  });
}

module.exports = {
  httpLogger,
  logError,
  logSql,
  logFactory,
};
