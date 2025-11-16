import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { JobMatcherController } from './job-matcher.controller';
import { JobMatcherService } from './job-matcher.service';
import { JobSearchLog, JobSearchLogSchema } from './schemas/job-search-log.schema';
import { CVAnalysisLog, CVAnalysisLogSchema } from './schemas/cv-analysis-log.schema';
import { JobSearch, JobSearchSchema } from '../schema/job-search.schema';

@Module({
  imports: [
    HttpModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: JobSearchLog.name, schema: JobSearchLogSchema },
      { name: CVAnalysisLog.name, schema: CVAnalysisLogSchema },
      { name: JobSearch.name, schema: JobSearchSchema },
    ]),
  ],
  controllers: [JobMatcherController],
  providers: [JobMatcherService],
  exports: [JobMatcherService],
})
export class JobMatcherModule {}
