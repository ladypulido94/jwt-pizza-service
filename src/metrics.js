const os = require("os");
const config = require("./config");

const counters = new Map();
const sessions = new Map();
const started = String(Date.now()) + "000000";

let previousCpu = process.cpuUsage();
let previousTime = process.hrtime.bigint();
let sending = false;

function add(name, value = 1, labels = {}) {
  const key = JSON.stringify([name, labels]);
  const metric = counters.get(key) || {
    name,
    labels,
    value: 0,
  };

  metric.value += value;
  counters.set(key, metric);
}

function requestTracker(req, res, next) {
  const start = process.hrtime.bigint();
  const path = req.path;

  res.once("finish", () => {
    const endpoint = req.route ? `${req.baseUrl}${req.route.path}` : path;

    const labels = {
      method: req.method,
      endpoint: `${req.method} ${endpoint}`,
    };

    add("pizza_http_requests", 1, {
      method: req.method,
    });

    add(
      "pizza_endpoint_latency_ms",
      Number(process.hrtime.bigint() - start) / 1e6,
      labels,
    );

    add("pizza_endpoint_count", 1, labels);

    if (req.method === "PUT" && path === "/api/auth") {
      add("pizza_auth_attempts", 1, {
        result: res.statusCode < 300 ? "success" : "failure",
      });
    }
  });

  next();
}

function login(userId, token) {
  sessions.set(token, userId);
}

function logout(token) {
  sessions.delete(token);
}

function pizzaPurchase(success, latency, items) {
  add("pizza_creation_latency_ms", latency);
  add("pizza_creation_count");

  if (success) {
    add("pizza_sold", items.length);

    add(
      "pizza_revenue",
      items.reduce((sum, item) => sum + Number(item.price), 0),
    );
  } else {
    add("pizza_creation_failures");
  }
}

function start() {
  const cfg = config.metrics;

  if (!cfg?.apiKey || !cfg.endpointUrl || process.env.NODE_ENV === "test") {
    return;
  }

  for (const method of ["GET", "PUT", "POST", "DELETE"]) {
    add("pizza_http_requests", 0, { method });
  }

  for (const result of ["success", "failure"]) {
    add("pizza_auth_attempts", 0, { result });
  }

  for (const name of [
    "pizza_sold",
    "pizza_revenue",
    "pizza_creation_failures",
    "pizza_creation_latency_ms",
    "pizza_creation_count",
  ]) {
    add(name, 0);
  }

  async function report() {
    if (sending) return;
    sending = true;

    try {
      const now = String(Date.now()) + "000000";

      const cpu = process.cpuUsage();
      const time = process.hrtime.bigint();

      const cpuPercent = Math.min(
        100,
        (100 *
          (cpu.user + cpu.system - (previousCpu.user + previousCpu.system))) /
          (Number(time - previousTime) / 1000) /
          (os.availableParallelism?.() || os.cpus().length),
      );

      previousCpu = cpu;
      previousTime = time;

      const point = (value, labels) => ({
        asDouble: value,
        timeUnixNano: now,
        attributes: Object.entries({
          source: cfg.source,
          ...labels,
        }).map(([key, value]) => ({
          key,
          value: { stringValue: String(value) },
        })),
      });

      const groups = new Map();

      for (const { name, labels, value } of counters.values()) {
        if (!groups.has(name)) {
          groups.set(name, {
            name,
            sum: {
              aggregationTemporality: 2,
              isMonotonic: true,
              dataPoints: [],
            },
          });
        }

        groups.get(name).sum.dataPoints.push({
          ...point(value, labels),
          startTimeUnixNano: started,
        });
      }

      const gauges = {
        pizza_cpu_usage: cpuPercent,
        pizza_memory_usage:
          (100 * (os.totalmem() - os.freemem())) / os.totalmem(),
        pizza_active_users: new Set(sessions.values()).size,
      };

      for (const [name, value] of Object.entries(gauges)) {
        groups.set(name, {
          name,
          gauge: {
            dataPoints: [point(value, {})],
          },
        });
      }

      const response = await fetch(cfg.endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${Buffer.from(
            `${cfg.accountId}:${cfg.apiKey}`,
          ).toString("base64")}`,
        },
        body: JSON.stringify({
          resourceMetrics: [
            {
              scopeMetrics: [
                {
                  metrics: [...groups.values()],
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        console.error(
          "Metrics HTTP error:",
          response.status,
          await response.text(),
        );
      }
    } catch (error) {
      console.error("Metrics error:", error.message);
    } finally {
      sending = false;
    }
  }

  setInterval(report, 10000).unref();
}

module.exports = {
  requestTracker,
  login,
  logout,
  pizzaPurchase,
  start,
};
