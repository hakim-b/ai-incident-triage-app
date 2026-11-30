import { createHash, randomBytes } from "node:crypto";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isAckToken(value: string) {
  return TOKEN_PATTERN.test(value);
}

export function hashAckToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createAckToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashAckToken(token) };
}
