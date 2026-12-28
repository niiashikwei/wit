import { Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';

@Controller('admin/reports')
@UseGuards(AdminGuard)
export class ReportsController {
  @Get('daily')
  daily() {
    return [];
  }

  @Get('monthly/:month')
  monthly(@Param('month') month: string) {
    return { month };
  }

  @Patch('settings')
  settings() {
    return {};
  }
}
