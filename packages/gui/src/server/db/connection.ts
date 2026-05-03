import { Sequelize } from "sequelize";
import { mkdirSync } from "fs";
import { dirname, resolve } from "path";

const DB_PATH = resolve(process.env["DB_PATH"] ?? "./data/app.db");

// Ensure the configured database directory exists before Sequelize opens the file.
mkdirSync(dirname(DB_PATH), { recursive: true });

export const sequelize = new Sequelize({
  dialect: "sqlite",
  storage: DB_PATH,
  logging: false,
});

export async function connectDB(): Promise<void> {
  // Models must be imported after sequelize is created so they can call init()
  // The import is deferred here to avoid circular dependency issues.
  await import("./models/User.js");
  await import("./models/Settings.js");

  await sequelize.authenticate();
  await sequelize.sync();
}
