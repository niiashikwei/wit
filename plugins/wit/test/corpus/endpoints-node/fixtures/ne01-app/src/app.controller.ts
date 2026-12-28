import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  root() {
    return { name: 'shop' };
  }

  @Get('version')
  version() {
    return { version: '1.4.0' };
  }
}
