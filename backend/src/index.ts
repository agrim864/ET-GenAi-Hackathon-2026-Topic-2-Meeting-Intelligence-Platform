import cors from "cors";
import express from "express";
import { mkdirSync } from "node:fs";

import { config } from "./config.js";
import { ensureDepartmentBackfill, ensureSchema, ensureSeedAdmin } from "./db/index.js";
import { adminPortalRouter } from "./routes/adminPortal.js";
import { adminChatRouter } from "./routes/adminChat.js";
import { actionItemsRouter } from "./routes/actionItems.js";
import { employeeChatRouter } from "./routes/employeeChat.js";
import { employeePortalRouter } from "./routes/employeePortal.js";
import { employeeRouter } from "./routes/employees.js";
import { meetingRouter } from "./routes/meetings.js";
import { startNotificationScheduler } from "./services/notifications.js";

async function bootstrap() {
  await ensureSchema();
  await ensureSeedAdmin();
  await ensureDepartmentBackfill();
  mkdirSync(config.uploadsDir, { recursive: true });

  const app = express();

  app.use(
    cors({
      origin: config.frontendOrigin
    })
  );
  app.use(express.json());

  app.get("/api/health", (_request, response) => {
    response.json({
      status: "ok"
    });
  });

  app.use("/api", employeeRouter);
  app.use("/api", adminPortalRouter);
  app.use("/api", employeePortalRouter);
  app.use("/api", employeeChatRouter);
  app.use("/api", actionItemsRouter);
  app.use("/api", adminChatRouter);
  app.use("/api", meetingRouter);

  app.use((error: Error, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    console.error(error);
    response.status(500).json({
      error: "Something went wrong."
    });
  });

  app.listen(config.port, () => {
    console.log(`Backend running on http://localhost:${config.port}`);
  });

  startNotificationScheduler();
}

bootstrap().catch((error) => {
  console.error("Failed to start backend", error);
  process.exit(1);
});
