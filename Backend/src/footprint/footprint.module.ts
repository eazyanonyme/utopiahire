import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { FootprintController } from './footprint.controller';
import { FootprintService } from './footprint.service';
import { FootprintLog, FootprintLogSchema } from './schemas/footprint-log.schema';
import { FootprintAnalysis, FootprintAnalysisSchema } from '../schema/footprint-analysis.schema';

@Module({
  imports: [
    HttpModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: FootprintLog.name, schema: FootprintLogSchema },
      { name: FootprintAnalysis.name, schema: FootprintAnalysisSchema },
    ])
  ],
  controllers: [FootprintController],
  providers: [FootprintService],
  exports: [FootprintService],
})
export class FootprintModule {}
