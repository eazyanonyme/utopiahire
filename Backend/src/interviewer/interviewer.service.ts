import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QuestionGenLog, QuestionGenLogDocument } from './schemas/question-gen-log.schema';
import { ResponseAnalysisLog, ResponseAnalysisLogDocument } from './schemas/response-analysis-log.schema';
import { ProfileGenLog, ProfileGenLogDocument } from './schemas/profile-gen-log.schema';
import { InterviewSession, InterviewSessionDocument } from '../schema/interview-session.schema';

const PY_BASE = process.env.PY_BACKEND_BASE_URL || 'http://127.0.0.1:8000';

@Injectable()
export class InterviewerService {
  constructor(
    private readonly http: HttpService,
    @InjectModel(QuestionGenLog.name) private qLog: Model<QuestionGenLogDocument>,
    @InjectModel(ResponseAnalysisLog.name) private rLog: Model<ResponseAnalysisLogDocument>,
    @InjectModel(ProfileGenLog.name) private pLog: Model<ProfileGenLogDocument>,
    @InjectModel(InterviewSession.name) private sessionModel: Model<InterviewSessionDocument>,
  ) {}

  async proxyGenerateQuestions(body: { job_description: string; interview_type?: string; num_questions?: number }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/generate_questions`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;
    await this.qLog.create({
      job_description: body.job_description,
      interview_type: body.interview_type,
      num_questions: body.num_questions,
      total_questions: data?.total_questions,
    });
    return data;
  }

  async proxyAnalyzeResponse(body: { question: string; response: string; question_type?: string }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/analyze_response`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;
    await this.rLog.create({
      question: body.question,
      response: body.response,
      question_type: body.question_type,
    });
    return data;
  }

  async proxyGenerateProfile(body: { responses: any[] }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/generate_profile`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;
    await this.pLog.create({
      responses_count: Array.isArray(body.responses) ? body.responses.length : 0,
      summary: data?.profile,
    });
    return data;
  }

  // Voice Interview Methods
  async proxyVoiceStartSession(
    body: { job_description: string; interview_type?: string; num_questions?: number },
    userId?: string
  ): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/start_session`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;
    
    // Save session to MongoDB
    if (userId && data.session_id && data.questions) {
      const session = new this.sessionModel({
        userId,
        sessionId: data.session_id,
        interviewType: body.interview_type === 'voice' ? 'voice' : 'video',
        jobDescription: body.job_description,
        interviewCategory: body.interview_type || 'mixed',
        responses: [],
        status: 'in_progress',
        startedAt: new Date(),
      });
      await session.save();
      data.dbSessionId = session._id;
    }
    
    return data;
  }

  async proxyVoiceProcessResponse(body: { session_id: string; audio_data: string; question_index: number }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/process_response`;
    const resp = await firstValueFrom(this.http.post(url, body));
    return resp.data;
  }

  async proxyVoiceAnalyzeAndNext(body: { 
    session_id: string; 
    question_index: number;
    transcription: string; 
  }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/analyze_and_next`;
    const resp = await firstValueFrom(this.http.post(url, body));
    const data = resp.data;
    
    // Update session in MongoDB with response and analysis
    if (data.success && data.analysis) {
      const session = await this.sessionModel.findOne({ sessionId: body.session_id });
      if (session) {
        session.responses.push({
          question: data.analysis.question || 'Question text',
          questionType: data.analysis.question_type || 'general',
          response: body.transcription,
          analysis: data.analysis,
          questionIndex: body.question_index,
          transcribedText: body.transcription,
        });
        await session.save();
      }
    }
    
    return data;
  }

  async finalizeSession(sessionId: string, userId?: string): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/generate_profile`;
    
    // Get session from DB
    const session = await this.sessionModel.findOne({ sessionId });
    if (!session) {
      throw new HttpException('Session not found', HttpStatus.NOT_FOUND);
    }
    
    // Generate profile from AI
    const resp = await firstValueFrom(
      this.http.post(url, { 
        session_id: sessionId,
        responses: session.responses 
      })
    );
    const data = resp.data;
    
    // Update session with profile and completion
    session.profile = data.profile;
    session.cameraFlags = data.cheating_detection;
    session.status = 'completed';
    session.completedAt = new Date();
    session.totalDuration = Math.floor((session.completedAt.getTime() - session.startedAt.getTime()) / 1000);
    await session.save();
    
    return {
      ...data,
      dbSessionId: session._id,
    };
  }

  async getHistory(userId: string, limit: number = 10): Promise<InterviewSessionDocument[]> {
    return this.sessionModel
      .find({ userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
  }

  async getSessionById(id: string, userId: string): Promise<InterviewSessionDocument> {
    const session = await this.sessionModel.findOne({ _id: id, userId }).exec();
    if (!session) {
      throw new HttpException('Interview session not found', HttpStatus.NOT_FOUND);
    }
    return session;
  }

  async proxyTextToSpeech(body: { text: string; voice?: string }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/text_to_speech`;
    const resp = await firstValueFrom(this.http.post(url, body));
    return resp.data;
  }

  async proxyProcessVideoFrame(body: { session_id: string; frame_data: string; question_index: number }): Promise<any> {
    const url = `${PY_BASE}/ai_interviewer/video/process_frame`;
    const resp = await firstValueFrom(this.http.post(url, body));
    return resp.data;
  }
}
