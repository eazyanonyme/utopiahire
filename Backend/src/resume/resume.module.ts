import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ResumeController } from './resume.controller';
import { ResumeService } from './resume.service';
import { ResumeAnalysis, ResumeAnalysisSchema } from '../schema/resume-analysis.schema';

@Module({
  imports: [
    HttpModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: ResumeAnalysis.name, schema: ResumeAnalysisSchema }
    ])
  ],
  controllers: [ResumeController],
  providers: [ResumeService],
  exports: [ResumeService]
})
export class ResumeModule {}
