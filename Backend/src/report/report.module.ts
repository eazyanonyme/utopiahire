import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ReportController } from './report.controller';
import { ReportService } from './report.service';
import { CareerReport, CareerReportSchema } from '../schema/career-report.schema';
import { ResumeAnalysis, ResumeAnalysisSchema } from '../schema/resume-analysis.schema';
import { InterviewSession, InterviewSessionSchema } from '../schema/interview-session.schema';
import { JobSearch, JobSearchSchema } from '../schema/job-search.schema';
import { FootprintAnalysis, FootprintAnalysisSchema } from '../schema/footprint-analysis.schema';

@Module({
  imports: [
    HttpModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: CareerReport.name, schema: CareerReportSchema },
      { name: ResumeAnalysis.name, schema: ResumeAnalysisSchema },
      { name: InterviewSession.name, schema: InterviewSessionSchema },
      { name: JobSearch.name, schema: JobSearchSchema },
      { name: FootprintAnalysis.name, schema: FootprintAnalysisSchema },
    ]),
  ],
  controllers: [ReportController],
  providers: [ReportService],
  exports: [ReportService],
})
export class ReportModule {}


