import { Controller, Post, Get, Param, UploadedFile, UseInterceptors, UseGuards, Body, Req } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ReportService } from './report.service';
import { JwtAuthGuard } from '../auth/jwt.guard';

@Controller()
export class ReportController {
  constructor(private readonly service: ReportService) {}

  @Post('create_report')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async createReport(@UploadedFile() file: Express.Multer.File) {
    return this.service.proxyCreateReport(file);
  }

  @Post('create_report/aggregate')
  @UseGuards(JwtAuthGuard)
  async aggregate(@Body() payload: any, @Req() req: any) {
    const userId = req.user?.sub;
    return this.service.proxyAggregate(payload, userId);
  }

  @Get('report/history')
  @UseGuards(JwtAuthGuard)
  async getHistory(@Req() req: any) {
    const userId = req.user?.sub;
    const history = await this.service.getHistory(userId);
    return { success: true, history };
  }

  @Get('report/latest')
  @UseGuards(JwtAuthGuard)
  async getLatest(@Req() req: any) {
    const userId = req.user?.sub;
    const report = await this.service.getLatest(userId);
    return { success: true, report: report || null };
  }

  @Get('report/:id')
  @UseGuards(JwtAuthGuard)
  async getById(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub;
    const report = await this.service.getById(id, userId);
    return { success: true, report };
  }
}


