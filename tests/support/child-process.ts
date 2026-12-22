import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { vi } from "vitest";

export interface ExecCall {
  command: string;
  args: string[];
  options: Record<string, unknown>;
}

/** Records every execFile call and answers with whatever `respond` returns. */
export function createExecFileMock() {
  const calls: ExecCall[] = [];
  let respond: (call: ExecCall) => string | Promise<string> = () => "{}";
  const execFile = vi.fn(() => {
    throw new Error("execFile was called without promisify; the add-on always promisifies it");
  });
  (execFile as unknown as Record<symbol, unknown>)[promisify.custom] = async (
    command: string,
    args: string[],
    options: Record<string, unknown>,
  ) => {
    const call = { command, args, options };
    calls.push(call);
    return { stdout: await respond(call), stderr: "" };
  };
  return {
    execFile,
    calls,
    respondWith(fn: (call: ExecCall) => string | Promise<string>) {
      respond = fn;
    },
    reset() {
      calls.length = 0;
      respond = () => "{}";
    },
  };
}

export class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  written: string[] = [];
  constructor() {
    super();
    this.stdin.on("data", (chunk: Buffer) => this.written.push(chunk.toString("utf8")));
  }
  kill() {
    this.killed = true;
    this.emit("exit", null, "SIGTERM");
    return true;
  }
  /** One JSON object per line, as the panel binary prints frames. */
  emitLine(line: string) {
    this.stdout.write(`${line}\n`);
  }
  get lines(): unknown[] {
    return this.written
      .join("")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
}
