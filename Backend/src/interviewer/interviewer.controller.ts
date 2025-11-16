import { Body, Controller, Post, Get, Param, UsePipes, ValidationPipe, UseGuards, Req } from '@nestjs/common';
import { InterviewerService } from './interviewer.service';
import { JwtAuthGuard } from '../auth/jwt.guard';

class GenerateQuestionsDto {
  job_description!: string;
  interview_type?: string;
  num_questions?: number;
}

class AnalyzeResponseDto {
  question!: string;
  response!: string;
  question_type?: string;
}

class GenerateProfileDto {
  responses!: any[];
}

class VoiceInterviewStartDto {
  job_description!: string;
  interview_type?: string;
  num_questions?: number;
}

class VoiceResponseDto {
  session_id!: string;
  audio_data!: string;
  question_index!: number;
}

class AnalyzeAndNextDto {
  session_id!: string;
  question_index!: number;
  transcription!: string;
}

class ProcessVideoFrameDto {
  session_id!: string;
  frame_data!: string;
  question_index!: number;
}

class TTSDto {
  text!: string;
  voice?: string;
}

@Controller('ai_interviewer')
export class InterviewerController {
  constructor(private readonly service: InterviewerService) {}

  @Post('generate_questions')
  @UsePipes(new ValidationPipe({ transform: true }))
  async generateQuestions(@Body() body: GenerateQuestionsDto) {
    return this.service.proxyGenerateQuestions(body);
  }

  @Post('analyze_response')
  @UsePipes(new ValidationPipe({ transform: true }))
  async analyzeResponse(@Body() body: AnalyzeResponseDto) {
    return this.service.proxyAnalyzeResponse(body);
  }

  @Post('generate_profile')
  @UsePipes(new ValidationPipe({ transform: true }))
  async generateProfile(@Body() body: GenerateProfileDto) {
    return this.service.proxyGenerateProfile(body);
  }

  // Voice Interview Endpoints
  @Post('voice/start_session')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true }))
  async startVoiceSession(@Body() body: VoiceInterviewStartDto, @Req() req: any) {
    const userId = req.user?.sub;
    return this.service.proxyVoiceStartSession(body, userId);
  }

  @Post('voice/finalize_session')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true }))
  async finalizeSession(@Body() body: { session_id: string }, @Req() req: any) {
    const userId = req.user?.sub;
    return this.service.finalizeSession(body.session_id, userId);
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
    const session = await this.service.getSessionById(id, userId);
    return { success: true, session };
  }

  @Post('voice/process_response')
  @UsePipes(new ValidationPipe({ transform: true }))
  async processVoiceResponse(@Body() body: VoiceResponseDto) {
    return this.service.proxyVoiceProcessResponse(body);
  }

  @Post('voice/analyze_and_next')
  @UsePipes(new ValidationPipe({ transform: true }))
  async analyzeAndNext(@Body() body: AnalyzeAndNextDto) {
    return this.service.proxyVoiceAnalyzeAndNext(body);
  }

  @Post('voice/text_to_speech')
  @UsePipes(new ValidationPipe({ transform: true }))
  async textToSpeech(@Body() body: TTSDto) {
    return this.service.proxyTextToSpeech(body);
  }

  @Post('voice/process_frame')
  @UsePipes(new ValidationPipe({ transform: true }))
  async processVideoFrame(@Body() body: ProcessVideoFrameDto) {
    return this.service.proxyProcessVideoFrame(body);
  }
}
