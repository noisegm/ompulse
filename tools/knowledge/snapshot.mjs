// Shared identifiers for the native reader test fixtures.
import { createHash } from "node:crypto";
export const digest = (data) => createHash("sha256").update(data).digest("hex");
export const scope = (key, root) => digest(key + "\0" + root);
