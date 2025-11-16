import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { InterviewerController } from './interviewer.controller';
import { InterviewerService } from './interviewer.service';
import { QuestionGenLog, QuestionGenLogSchema } from './schemas/question-gen-log.schema';
import { ResponseAnalysisLog, ResponseAnalysisLogSchema } from './schemas/response-analysis-log.schema';
import { ProfileGenLog, ProfileGenLogSchema } from './schemas/profile-gen-log.schema';
import { InterviewSession, InterviewSessionSchema } from '../schema/interview-session.schema';

@Module({
  imports: [
    HttpModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: QuestionGenLog.name, schema: QuestionGenLogSchema },
      { name: ResponseAnalysisLog.name, schema: ResponseAnalysisLogSchema },
      { name: ProfileGenLog.name, schema: ProfileGenLogSchema },
      { name: InterviewSession.name, schema: InterviewSessionSchema },
    ])
  ],
  controllers: [InterviewerController],
  providers: [InterviewerService],
  exports: [InterviewerService]
})
export class InterviewerModule {}
