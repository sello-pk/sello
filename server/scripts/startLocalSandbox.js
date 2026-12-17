import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import net from "node:net";
import { localSandboxEnvironment, LOCAL_SANDBOX_URI } from "../services/localSandboxEnvironment.js";

try {
  const { parsed, error } = dotenv.config({ path: fileURLToPath(new URL("../.env.sandbox", import.meta.url)), processEnv: {}, quiet: true });
  if (error) throw new Error("server/.env.sandbox is required.");
  // Preserve the app's existing authentication settings without inheriting its
  // database, live payment keys or external upload/email/SMS credentials.
  const auth = dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), processEnv: {}, quiet: true }).parsed || {};
  const env = localSandboxEnvironment({ ...process.env,
    JWT_SECRET: process.env.JWT_SECRET || auth.JWT_SECRET,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || auth.GOOGLE_CLIENT_ID,
  }, parsed, randomBytes(32).toString("hex"));
  const occupied = host => new Promise(resolve => {
    const socket = net.connect({ host, port: 4000 });
    const finish = busy => { socket.destroy(); resolve(busy); };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(1000, () => finish(true));
  });
  if ((await Promise.all([occupied("127.0.0.1"), occupied("::1")])).some(Boolean)) {
    throw new Error("Local sandbox port 4000 is already in use. Stop the existing API and its nodemon supervisor first.");
  }
  const client = new mongoose.mongo.MongoClient(LOCAL_SANDBOX_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const db = client.db(), hello = await db.command({ hello: 1 });
    if (db.databaseName !== "sello_test" || hello.setName !== "partner-qa" || !hello.isWritablePrimary) throw new Error("Local sello_test / partner-qa writable primary is required.");
  } finally { await client.close(); }
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  console.info("Local sandbox ready: database=sello_test replicaSet=partner-qa gateway=sandbox port=4000");
  await import("../server.js");
} catch (error) {
  // Connection/library errors may contain credentials. Our validation errors only name settings.
  const safe = /^(server\/\.env\.sandbox is required|Local sandbox (cannot|port)|Missing sandbox variables:|SAFEPAY_SANDBOX_INTENT must|Local sello_test \/ partner-qa)/.test(error.message);
  console.error(safe ? error.message : `Local sandbox failed (${error.name}). Check the local database and sandbox variable configuration.`);
  process.exitCode = 1;
}
