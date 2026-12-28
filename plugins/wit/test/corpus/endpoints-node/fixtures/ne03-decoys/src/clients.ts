import { Controller, Get, Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Process, Processor } from '@nestjs/bull';
import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';

@Injectable()
export class GithubClient {
  constructor(private readonly http: HttpService) {}

  repos() {
    return this.http.get('https://api.github.com/repos');
  }

  createIssue() {
    return this.http.post('https://api.github.com/issues', {});
  }
}

export class NotAController {
  @Get('orphan')
  orphan() {
    return 'never routed';
  }
}

// @Controller('disabled')
export class DisabledController {
  // @Get('x')
  x() {}
}

export const docs = "@Get('in-a-string')";
export const tmpl = `@Post('in-a-template')`;

@WebSocketGateway()
export class EventsGateway {
  @SubscribeMessage('events')
  handle() {
    return 'ack';
  }
}

@Processor('audio')
export class AudioProcessor {
  @Process('transcode')
  transcode() {}
}
