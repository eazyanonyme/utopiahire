import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type JobSearchDocument = JobSearch & Document;

@Schema({ timestamps: true })
export class JobResult {
  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  company: string;

  @Prop({ required: true })
  location: string;

  @Prop()
  jobLink?: string;

  @Prop()
  postedDate?: string;

  @Prop()
  salary?: string;

  @Prop({ type: [String], default: [] })
  requiredSkills?: string[];

  @Prop({ default: false })
  remoteFlag: boolean;

  @Prop({ default: false })
  regionMatch: boolean;

  @Prop()
  marketAlignment?: number;

  @Prop()
  description?: string;

  @Prop({ enum: ['saved', 'applied', 'interviewing', 'rejected', 'offered', 'none'], default: 'none' })
  applicationStatus?: string;
}

export const JobResultSchema = SchemaFactory.createForClass(JobResult);

@Schema({ timestamps: true })
export class JobSearch {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  keywords: string;

  @Prop()
  location?: string;

  @Prop()
  region?: string;

  @Prop({ default: false })
  remoteOnly: boolean;

  @Prop()
  currency?: string;

  @Prop({ type: [JobResultSchema], default: [] })
  results: JobResult[];

  @Prop()
  totalFound: number;

  @Prop({ type: Object })
  cvAnalysis?: {
    skills?: string[];
    experience_years?: number;
    job_categories?: string[];
    keywords?: string[];
  };

  @Prop({ type: [String], default: [] })
  matchedSkills: string[];

  @Prop({ type: [String], default: [] })
  missingSkills: string[];

  @Prop()
  searchedAt: Date;
}

export const JobSearchSchema = SchemaFactory.createForClass(JobSearch);

// Indexes
JobSearchSchema.index({ userId: 1, searchedAt: -1 });
JobSearchSchema.index({ userId: 1, region: 1 });
JobSearchSchema.index({ 'results.applicationStatus': 1 });
