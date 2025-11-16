import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type CareerReportDocument = CareerReport & Document;

@Schema({ timestamps: true })
export class CareerReport {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ResumeAnalysis' })
  resumeAnalysisId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'InterviewSession' })
  interviewSessionId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'JobSearch' })
  jobSearchId?: Types.ObjectId;

  @Prop({ type: [Types.ObjectId], ref: 'FootprintAnalysis', default: [] })
  footprintAnalysisIds: Types.ObjectId[];

  @Prop({ type: String, required: true })
  reportText: string; // Full AI-generated strategic career report (markdown format)

  @Prop({ type: Object })
  metadata?: {
    // Optional metadata for reference (not displayed to user)
    totalSkills?: number;
    keySkills?: string[];
    experienceYears?: number;
    interviewScore?: number;
    totalJobsFound?: number;
    overallCareerScore?: number;
    careerReadinessLevel?: string;
  };

  @Prop({ default: Date.now })
  generatedAt: Date;

  @Prop()
  expiresAt?: Date; // Reports can expire after 30 days
}

export const CareerReportSchema = SchemaFactory.createForClass(CareerReport);

// Indexes
CareerReportSchema.index({ userId: 1, generatedAt: -1 });
CareerReportSchema.index({ userId: 1, expiresAt: 1 });

// Set default expiration to 30 days
CareerReportSchema.pre('save', function (next) {
  if (!this.expiresAt) {
    const expirationDate = new Date();
    expirationDate.setDate(expirationDate.getDate() + 30);
    this.expiresAt = expirationDate;
  }
  next();
});
