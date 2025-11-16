import { Body, Controller, Post, Get, Param, Patch, Query, UsePipes, ValidationPipe, UseGuards, Req } from '@nestjs/common';
import { JobMatcherService } from './job-matcher.service';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { AnalyzeCvDto } from './dto/analyze-cv.dto';
import { SearchJobsDto } from './dto/search-jobs.dto';

@Controller('job_matcher')
export class JobMatcherController {
  constructor(private readonly service: JobMatcherService) {}

  @Post('analyze_cv')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: false }))
  async analyzeCv(@Body() body: AnalyzeCvDto, @Req() req: any) {
    const userId = req.user?.sub;
    return this.service.proxyAnalyzeCv(body, userId);
  }

  @Post('search_jobs')
  @UseGuards(JwtAuthGuard)
  async searchJobs(@Query() query: any, @Req() req: any) {
    try {
      console.log('🔍 Job search request received:', query);
      const userId = req.user?.sub;
      console.log('👤 User ID:', userId);
      
      const params = {
        keywords: String(query.keywords || ''),
        location: query.location ? String(query.location) : undefined,
        region: query.region ? String(query.region) : undefined,
        remote_ok: query.remote_ok ?? undefined,
        max_jobs: query.max_jobs ?? undefined,
        currency: undefined,
      } as any;
      
      console.log('📦 Sending params to Python backend:', params);
      
      // Get CV analysis from session or recent history if available
      const cvAnalysis = query.cvAnalysis ? JSON.parse(query.cvAnalysis) : undefined;
      
      const result = await this.service.proxySearchJobs(params, userId, cvAnalysis);
      console.log('✅ Job search successful, found:', result?.jobs?.length || 0, 'jobs');
      return result;
    } catch (error) {
      console.error('❌ Job search error:', error.message);
      console.error('Error details:', error);
      throw error;
    }
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  async getHistory(@Req() req: any) {
    const userId = req.user?.sub;
    const history = await this.service.getHistory(userId);
    return { success: true, history };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async getById(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub;
    const search = await this.service.getSearchById(id, userId);
    return { success: true, search };
  }

  @Patch(':searchId/job/:jobIndex/status')
  @UseGuards(JwtAuthGuard)
  async updateJobStatus(
    @Param('searchId') searchId: string,
    @Param('jobIndex') jobIndex: string,
    @Body() body: { status: string },
    @Req() req: any
  ) {
    const userId = req.user?.sub;
    const search = await this.service.updateApplicationStatus(
      userId,
      searchId,
      parseInt(jobIndex),
      body.status
    );
    return { success: true, search };
  }
}
