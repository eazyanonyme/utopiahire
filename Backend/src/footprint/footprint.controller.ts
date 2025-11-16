import { Controller, Post, Get, Param, Query, UseGuards, Req } from '@nestjs/common';
import { FootprintService } from './footprint.service';
import { JwtAuthGuard } from '../auth/jwt.guard';

@Controller('footprint_scanner')
export class FootprintController {
  constructor(private readonly service: FootprintService) {}

  @Post('analyze_github')
  @UseGuards(JwtAuthGuard)
  async analyzeGithub(
    @Query('username') username: string,
    @Query('target_role') target_role = 'Software Developer',
    @Query('region') region = 'Global',
    @Req() req: any,
  ) {
    console.log('🔍 Footprint analyze_github called:', { username, target_role, region, userId: req.user?.sub });
    
    if (!username) {
      console.error('❌ Missing username parameter');
      return { success: false, error: 'Username is required' };
    }
    
    const userId = req.user?.sub;
    return this.service.proxyAnalyzeGithub({ username, target_role, region }, userId);
  }

  @Post('analyze_stackoverflow')
  @UseGuards(JwtAuthGuard)
  async analyzeStackOverflow(@Query('user_id') user_id: string, @Req() req: any) {
    console.log('🔍 Footprint analyze_stackoverflow called:', { user_id, userId: req.user?.sub });
    
    if (!user_id) {
      console.error('❌ Missing user_id parameter');
      return { success: false, error: 'user_id is required' };
    }
    
    const userId = req.user?.sub;
    return this.service.proxyAnalyzeStackOverflow({ user_id }, userId);
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  async getHistory(@Req() req: any) {
    const userId = req.user?.sub;
    const history = await this.service.getHistory(userId);
    return { success: true, history };
  }

  @Get('platform/:platform')
  @UseGuards(JwtAuthGuard)
  async getByPlatform(@Param('platform') platform: string, @Req() req: any) {
    const userId = req.user?.sub;
    const analyses = await this.service.getByPlatform(userId, platform);
    return { success: true, analyses };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async getById(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub;
    const analysis = await this.service.getById(id, userId);
    return { success: true, analysis };
  }
}
