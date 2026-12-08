import { serveRequests } from "../shared/messaging.js";
import type { HostRequest } from "../shared/protocol.js";
import { AntHost } from "./host.js";

const host = new AntHost();

// Registered synchronously: the background relays its first request as soon as
// this document has loaded.
serveRequests<HostRequest>("offscreen", async (request) => {
  switch (request.type) {
    case "status":
      return host.status();
    case "connect":
      return host.connect();
    case "configure":
      return host.configure(request.config);
    case "describe":
      return host.describe(request.link);
    case "open":
      return host.open(request.source, {
        detectType: request.detectType ?? true,
        ...(request.page ? { page: request.page } : {}),
      });
    case "read":
      return host.read(request.source, request.start, request.length, { background: request.background ?? false });
  }
});
