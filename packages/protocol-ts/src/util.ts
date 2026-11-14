import { ProtocolError } from "./errors.js";

export type Json = Record<string, unknown>;

export function asObject(value: unknown, field: string): Json {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Json;
  }
  throw new ProtocolError("应为 JSON 对象", field);
}

export function parseJsonObject(raw: string, field = "json"): Json {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ProtocolError("JSON 解析失败", field);
  }
  return asObject(parsed, field);
}

export function reqString(json: Json, key: string): string {
  const value = json[key];
  if (typeof value === "string") return value;
  throw new ProtocolError("缺少字符串字段", key);
}

export function reqNonEmptyString(json: Json, key: string): string {
  const value = reqString(json, key);
  if (!value.trim()) throw new ProtocolError("字段不能为空", key);
  return value;
}

export function optString(json: Json, key: string): string | undefined {
  const value = json[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  throw new ProtocolError("字段应为字符串", key);
}

export function reqInt(json: Json, key: string): number {
  const value = json[key];
  if (typeof value === "number" && Number.isInteger(value)) return value;
  throw new ProtocolError("缺少整数字段", key);
}

export function optInt(json: Json, key: string): number | undefined {
  const value = json[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number" && Number.isInteger(value)) return value;
  throw new ProtocolError("字段应为整数", key);
}

export function reqBool(json: Json, key: string): boolean {
  const value = json[key];
  if (typeof value === "boolean") return value;
  throw new ProtocolError("缺少布尔字段", key);
}

export function optBool(json: Json, key: string): boolean | undefined {
  const value = json[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  throw new ProtocolError("字段应为布尔值", key);
}

export function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export function fromB64(value: string): Buffer {
  return Buffer.from(value, "base64");
}
