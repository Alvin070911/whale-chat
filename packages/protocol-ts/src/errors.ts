/** 协议层错误：字段缺失、类型不符、解密失败等。 */
export class ProtocolError extends Error {
  constructor(message: string, readonly field?: string) {
    super(field ? `${field}: ${message}` : message);
    this.name = "ProtocolError";
  }
}
