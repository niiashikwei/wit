import { DebugSession, InitializedEvent, TerminatedEvent } from "@vscode/debugadapter";
import type { DebugProtocol } from "@vscode/debugprotocol";

export class RuntimeDebugSession extends DebugSession {
  protected initializeRequest(response: DebugProtocol.InitializeResponse): void {
    response.body = { supportsConfigurationDoneRequest: true };
    this.sendResponse(response);
    this.sendEvent(new InitializedEvent());
  }

  protected launchRequest(response: DebugProtocol.LaunchResponse): void {
    this.sendResponse(response);
  }

  protected restartRequest(): void {
    throw new Error("Method not implemented.");
  }

  protected disconnectRequest(response: DebugProtocol.DisconnectResponse): void {
    this.sendEvent(new TerminatedEvent());
    this.sendResponse(response);
  }
}
