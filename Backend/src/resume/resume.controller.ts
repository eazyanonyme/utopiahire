import { Controller, Post, UploadedFile, UseInterceptors, Body, Res, UseGuards, Req, Get, Param } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ResumeService } from './resume.service';
import { JwtAuthGuard } from '../auth/jwt.guard';
import type { Response } from 'express';

@Controller()
export class ResumeController {
  constructor(private readonly service: ResumeService) {}

  @Post('resume_writer')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async rewrite(@UploadedFile() file: any, @Req() req: any) {
    const userId = req.user?.sub;
    return this.service.proxyRewrite(file, userId);
  }

  @Get('resume/history')
  @UseGuards(JwtAuthGuard)
  async getHistory(@Req() req: any) {
    const userId = req.user?.sub;
    const history = await this.service.getHistory(userId);
    return { success: true, history };
  }

  @Get('resume/:id')
  @UseGuards(JwtAuthGuard)
  async getById(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub;
    const analysis = await this.service.getById(id, userId);
    return { success: true, analysis };
  }

  @Post('resume_writer/text-download')
  @UseGuards(JwtAuthGuard)
  async downloadAsText(@Body() body: { rewritten_resume: string }, @Res() res: Response) {
    // Download the rewritten resume as a text file
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=enhanced_resume.txt');
    res.send(body.rewritten_resume);
  }

  @Post('resume_writer/pdf-download')
  @UseGuards(JwtAuthGuard)
  async downloadAsPdf(@Body() body: { rewritten_resume: string, templateId?: string }, @Res() res: Response) {
    // Proxy to Python backend to generate PDF
    const pdfBlob = await this.service.generatePdf(body.rewritten_resume, body.templateId || 'ats');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=enhanced_resume.pdf');
    res.send(pdfBlob);
  }
}
