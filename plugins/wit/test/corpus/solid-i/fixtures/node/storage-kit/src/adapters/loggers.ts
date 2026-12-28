import { appendFileSync } from "node:fs";
import type { Logger } from "../ports";

export class ConsoleLogger implements Logger {
  constructor(private readonly scope: string) {}
  debug(message: string): void {
    console.debug(`[${this.scope}] ${message}`);
  }
  info(message: string): void {
    console.info(`[${this.scope}] ${message}`);
  }
  warn(message: string): void {
    console.warn(`[${this.scope}] ${message}`);
  }
  error(message: string, cause?: unknown): void {
    console.error(`[${this.scope}] ${message}`, cause);
  }
}

export class SilentLogger implements Logger {
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

export class FileLogger implements Logger {
  constructor(private readonly path: string) {}

  debug(message: string): void {}

  info(message: string): void {
    this.write("INFO", message);
  }

  warn(message: string): void {
    this.write("WARN", message);
  }

  error(message: string, cause?: unknown): void {
    this.write("ERROR", `${message} ${cause instanceof Error ? cause.stack : String(cause ?? "")}`);
  }

  private write(level: string, message: string): void {
    appendFileSync(this.path, `${new Date().toISOString()} ${level} ${message}\n`);
  }
}
